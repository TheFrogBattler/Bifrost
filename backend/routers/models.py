import asyncio
import os
import tempfile

import httpx
from fastapi import APIRouter, HTTPException

from schemas import FetchModelsRequest, ImportModelRequest

router = APIRouter()


@router.post("/api/fetch-models")
async def fetch_available_models(req: FetchModelsRequest):
    async with httpx.AsyncClient() as client:
        try:
            if req.provider == "nexus-mock":
                return {"models": ["gpt-4", "claude-3", "llama-3", "gemini-pro"]}

            if req.provider == "ollama":
                host = req.local_host.rstrip("/") if req.local_host else "http://localhost:11434"
                if not host.startswith("http"):
                    host = f"http://{host}"
                if "localhost" in host:
                    host = host.replace("localhost", "127.0.0.1")
                res = await client.get(f"{host}/api/tags", timeout=4.0)
                if res.status_code == 200:
                    return {"models": [m["name"] for m in res.json().get("models", [])]}
                print(f"[WARNING] Ollama server returned status code {res.status_code}")

            elif req.provider == "openai":
                url = req.custom_url.rstrip("/") if req.custom_url else "https://api.openai.com/v1"
                if url and not url.startswith("http"):
                    url = f"http://{url}"
                headers = {"Authorization": f"Bearer {req.api_key}"} if req.api_key else {}
                res = await client.get(f"{url}/models", headers=headers, timeout=4.0)
                if res.status_code == 200:
                    model_list = [
                        m["id"]
                        for m in res.json().get("data", [])
                        if any(k in m["id"] for k in ("gpt", "o1", "o3", "claude", "llama"))
                    ]
                    return {"models": sorted(model_list)}
                print(f"[WARNING] OpenAI-compatible endpoint returned status code {res.status_code}")

            elif req.provider == "gemini":
                if not req.api_key:
                    return {"models": []}
                headers = {"Authorization": f"Bearer {req.api_key}"}
                res = await client.get(
                    "https://generativelanguage.googleapis.com/v1beta/openai/models",
                    headers=headers,
                    timeout=4.0,
                )
                if res.status_code == 200:
                    return {"models": sorted([m["id"] for m in res.json().get("data", [])])}
                print(f"[WARNING] Gemini server returned status code {res.status_code}")

            elif req.provider == "custom":
                custom_url = req.custom_url.rstrip("/") if req.custom_url else ""
                if custom_url and not custom_url.startswith("http"):
                    custom_url = f"http://{custom_url}"
                if not custom_url:
                    return {"models": []}
                headers = {"Authorization": f"Bearer {req.api_key}"} if req.api_key else {}
                for suffix in ("/models", "/v1/models"):
                    try:
                        res = await client.get(f"{custom_url}{suffix}", headers=headers, timeout=4.0)
                        if res.status_code == 200:
                            return {"models": sorted([m["id"] for m in res.json().get("data", [])])}
                    except Exception as e:
                        print(f"[INFO] Custom GET {suffix} failed: {e}")

        except Exception as e:
            print(f"[ERROR] Exception occurred in fetch_available_models: {str(e)}")
        return {"models": []}


@router.get("/api/models/autodetect")
async def autodetect_local_models():
    engines = {
        "Ollama": {"url": "http://127.0.0.1:11434/api/tags", "status": "Not Running", "models": [], "provider": "ollama"},
        "LM Studio": {"url": "http://127.0.0.1:1234/v1/models", "status": "Not Running", "models": [], "provider": "openai"},
        "GPT4All": {"url": "http://127.0.0.1:4891/v1/models", "status": "Not Running", "models": [], "provider": "openai"},
    }

    async def scan(name: str, key_field: str, client: httpx.AsyncClient):
        try:
            res = await client.get(engines[name]["url"], timeout=1.5)
            if res.status_code == 200:
                engines[name]["status"] = "Connected"
                data = res.json()
                items = data.get("models" if name == "Ollama" else "data", [])
                for m in items:
                    val = m.get(key_field)
                    if val:
                        engines[name]["models"].append(val)
        except Exception:
            pass

    async with httpx.AsyncClient() as client:
        await asyncio.gather(
            scan("Ollama", "name", client),
            scan("LM Studio", "id", client),
            scan("GPT4All", "id", client),
        )

    return {
        "status": "SUCCESS",
        "engines": [
            {
                "name": name,
                "status": info["status"],
                "models": info["models"],
                "provider": info["provider"],
                "url": info["url"],
            }
            for name, info in engines.items()
        ],
    }


@router.post("/api/models/import")
async def import_gguf_model(req: ImportModelRequest):
    file_path = os.path.abspath(req.file_path)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=400, detail=f"Standalone weight file (.gguf) not found at: {file_path}")

    sanitized_path = file_path.replace("\\", "/")
    modelfile_content = f'FROM "{sanitized_path}"\n'
    if req.system_prompt:
        escaped_prompt = req.system_prompt.replace('"""', '\\"\\"\\"')
        modelfile_content += f'SYSTEM """{escaped_prompt}"""\n'

    temp_fd, temp_path = tempfile.mkstemp(suffix=".modelfile")
    try:
        with os.fdopen(temp_fd, "w", encoding="utf-8") as f:
            f.write(modelfile_content)

        proc = await asyncio.create_subprocess_exec(
            "ollama",
            "create",
            req.model_name,
            "-f",
            temp_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()

        if proc.returncode != 0:
            error_detail = stderr.decode(errors="ignore").strip() or stdout.decode(errors="ignore").strip()
            raise HTTPException(status_code=500, detail=f"Ollama creation failed: {error_detail}")

        return {"status": "SUCCESS", "message": f"Model '{req.model_name}' registered successfully."}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")
    finally:
        try:
            if os.path.exists(temp_path):
                os.remove(temp_path)
        except Exception:
            pass
