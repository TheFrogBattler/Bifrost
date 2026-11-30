import asyncio
import json
import os
import sqlite3
from typing import Optional

import httpx

import db
from errors import map_error_to_friendly
from schemas import ChatRequest
from services import rag as rag_service

CURRENT_WORKDIR = ""


def resolve_workdir(chat_id: Optional[str] = None, db_file: Optional[str] = None) -> str:
    target_db = db_file or db.DATABASE_FILE
    if chat_id and os.path.exists(target_db):
        try:
            conn = sqlite3.connect(target_db)
            cur = conn.cursor()
            cur.execute("SELECT workingDirectory FROM chats WHERE id = ?", (chat_id,))
            row = cur.fetchone()
            conn.close()
            if row and row[0]:
                return row[0]
        except Exception:
            pass
    return CURRENT_WORKDIR


def generate_file_tree(startpath: str, max_depth: int = 2, max_items: int = 50) -> str:
    if not startpath or not os.path.exists(startpath) or not os.path.isdir(startpath):
        return ""

    tree_str = f"Directory Tree for {startpath}:\n"
    item_count = 0

    for root, _dirs, files in os.walk(startpath):
        level = root.replace(startpath, "").count(os.sep)
        if level > max_depth:
            continue
        indent = " " * 4 * level
        tree_str += f"{indent}{os.path.basename(root)}/\n"
        subindent = " " * 4 * (level + 1)
        for f in files:
            if item_count >= max_items:
                tree_str += f"{subindent}... (truncated due to size)\n"
                return tree_str
            tree_str += f"{subindent}{f}\n"
            item_count += 1

    return tree_str


def extract_last_message_text(messages) -> str:
    """Safely extract lowercased text from the most recent chat message, including multimodal lists."""
    if not isinstance(messages, list) or not messages:
        return ""
    last_m = messages[-1]
    raw_content = last_m.get("content", "") if isinstance(last_m, dict) else getattr(last_m, "content", "")
    if isinstance(raw_content, list):
        texts = [
            str(part.get("text", ""))
            for part in raw_content
            if isinstance(part, dict) and part.get("type") == "text"
        ]
        return " ".join(texts).lower()
    return str(raw_content or "").lower()


def build_system_prompt(req: ChatRequest, rag_context: str = "") -> str:
    """Combine the request system prompt with workspace file tree and retrieved RAG context."""
    sys_prompt = req.system_prompt or ""
    include_context = req.capabilities.context if req.capabilities is not None else True
    workdir = resolve_workdir(req.chat_id)
    if include_context and workdir:
        tree = generate_file_tree(workdir)
        if tree:
            sys_prompt += f"\n\n[FILE SYSTEM AWARENESS]\nThe user is working in the following directory. You have read access to its structural layout:\n{tree}"
    if rag_context:
        sys_prompt += f"\n\n[RAG KNOWLEDGE CONTEXT]\nUse the following retrieved snippets from attached datasets when relevant:\n{rag_context}"
    return sys_prompt.strip()


async def build_system_prompt_with_rag(req: ChatRequest) -> str:
    rag_context = ""
    if req.dataset_ids:
        query = extract_last_message_text(req.messages)
        if query:
            hits = await rag_service.retrieve_relevant_chunks(
                db.DATABASE_FILE,
                req.dataset_ids,
                query,
                top_k=4,
                ollama_host=req.local_host or "http://127.0.0.1:11434",
            )
            if hits:
                rag_context = "\n\n".join(
                    f"[{h['datasetName']} #chunk_{h['chunkIndex']} (score={h['score']})]\n{h['content']}"
                    for h in hits
                )
    return build_system_prompt(req, rag_context=rag_context)


async def stream_cloud_api(req: ChatRequest, base_url: str):
    base_url = base_url.rstrip("/")
    last_msg = extract_last_message_text(req.messages)

    if "trigger_panic" in last_msg or "rate_limit" in last_msg or req.api_key == "sim_429":
        err_payload = map_error_to_friendly(429, "rate_limit", provider=req.provider, base_url=base_url)
        yield f"data: {json.dumps({'error': err_payload})}\n\n"
        return

    headers = {"Content-Type": "application/json"}
    if req.api_key:
        headers["Authorization"] = f"Bearer {req.api_key}"

    formatted_messages = []
    sys_prompt = await build_system_prompt_with_rag(req)
    if sys_prompt:
        formatted_messages.append({"role": "system", "content": sys_prompt})

    for m in req.messages:
        if isinstance(m, dict):
            formatted_messages.append({"role": m.get("role", "user"), "content": m.get("content", "")})
        else:
            formatted_messages.append({"role": getattr(m, "role", "user"), "content": getattr(m, "content", "")})

    payload = {
        "model": req.model,
        "messages": formatted_messages,
        "temperature": req.temperature,
        "max_tokens": req.max_tokens,
        "stream": True,
    }

    async with httpx.AsyncClient() as client:
        try:
            async with client.stream("POST", f"{base_url}/chat/completions", headers=headers, json=payload, timeout=60.0) as response:
                if response.status_code != 200:
                    error_text = await response.aread()
                    error_msg = error_text.decode(errors="ignore")
                    print(f"[ERROR] Cloud API returned {response.status_code}: {error_msg}")
                    try:
                        err_json = json.loads(error_msg)
                        if isinstance(err_json, list) and err_json:
                            message = str(err_json[0])
                        else:
                            message = err_json.get("error", {}).get("message", error_msg)
                    except Exception:
                        message = error_msg

                    friendly_err = map_error_to_friendly(response.status_code, message, provider=req.provider, base_url=base_url)
                    yield f"data: {json.dumps({'error': friendly_err})}\n\n"
                    return

                async for chunk in response.aiter_lines():
                    if chunk.startswith("data: "):
                        data_str = chunk[6:]
                        if data_str.strip() == "[DONE]":
                            break
                        try:
                            data_json = json.loads(data_str)
                            content = ""
                            if isinstance(data_json, list) and data_json:
                                first_item = data_json[0]
                                if "candidates" in first_item:
                                    candidates = first_item.get("candidates", [])
                                    if candidates:
                                        parts = candidates[0].get("content", {}).get("parts", [])
                                        if parts:
                                            content = parts[0].get("text", "")
                                elif "choices" in first_item:
                                    choices = first_item.get("choices", [])
                                    if choices:
                                        content = choices[0].get("delta", {}).get("content", "")
                            elif isinstance(data_json, dict):
                                if "candidates" in data_json:
                                    candidates = data_json.get("candidates", [])
                                    if candidates:
                                        parts = candidates[0].get("content", {}).get("parts", [])
                                        if parts:
                                            content = parts[0].get("text", "")
                                elif "choices" in data_json:
                                    choices = data_json.get("choices", [])
                                    if choices:
                                        content = choices[0].get("delta", {}).get("content", "")

                            if content:
                                yield f"data: {json.dumps({'content': content, 'usage_increment': len(content)})}\n\n"
                        except Exception as e:
                            print(f"[ERROR] Failed to parse JSON chunk: {str(e)}")
        except Exception as e:
            print(f"[ERROR] Exception occurred in stream_cloud_api: {str(e)}")
            friendly_err = map_error_to_friendly(503, str(e), provider=req.provider, base_url=base_url)
            yield f"data: {json.dumps({'error': friendly_err})}\n\n"


async def stream_local_ollama(req: ChatRequest):
    host = req.local_host.rstrip("/") if req.local_host else "http://localhost:11434"
    if not host.startswith("http"):
        host = f"http://{host}"
    if "localhost" in host:
        host = host.replace("localhost", "127.0.0.1")

    last_msg = extract_last_message_text(req.messages)
    if "trigger_panic" in last_msg or "rate_limit" in last_msg:
        err_payload = map_error_to_friendly(429, "rate_limit", provider="ollama", base_url=host)
        yield f"data: {json.dumps({'error': err_payload})}\n\n"
        return

    formatted_messages = []
    for m in req.messages:
        role = m.get("role", "user") if isinstance(m, dict) else getattr(m, "role", "user")
        content = m.get("content", "") if isinstance(m, dict) else getattr(m, "content", "")

        if isinstance(content, list):
            text_parts = []
            images = []
            for part in content:
                if part.get("type") == "text":
                    text_parts.append(part.get("text", ""))
                elif part.get("type") == "image_url":
                    url = part.get("image_url", {}).get("url", "")
                    if url.startswith("data:image"):
                        b64_str = url.split(",")[1] if "," in url else url
                        images.append(b64_str)

            msg_obj = {"role": role, "content": "\n".join(text_parts)}
            if images:
                msg_obj["images"] = images
            formatted_messages.append(msg_obj)
        else:
            formatted_messages.append({"role": role, "content": content})

    sys_prompt = await build_system_prompt_with_rag(req)
    payload = {
        "model": req.model,
        "messages": formatted_messages,
        "options": {"temperature": req.temperature, "num_predict": req.max_tokens},
    }
    if sys_prompt:
        payload["messages"].insert(0, {"role": "system", "content": sys_prompt})

    async with httpx.AsyncClient() as client:
        try:
            async with client.stream("POST", f"{host}/api/chat", json=payload, timeout=120.0) as response:
                if response.status_code != 200:
                    error_text = await response.aread()
                    error_msg = error_text.decode(errors="ignore")
                    print(f"[ERROR] Ollama returned status code {response.status_code}: {error_msg}")
                    friendly_err = map_error_to_friendly(response.status_code, error_msg, provider="ollama", base_url=host)
                    yield f"data: {json.dumps({'error': friendly_err})}\n\n"
                    return
                async for chunk in response.aiter_lines():
                    if chunk:
                        try:
                            data_json = json.loads(chunk)
                            content = data_json.get("message", {}).get("content", "")
                            if content:
                                yield f"data: {json.dumps({'content': content, 'usage_increment': len(content)})}\n\n"
                        except Exception as e:
                            print(f"[ERROR] Failed to parse Ollama JSON chunk: {str(e)}")
        except Exception as e:
            print(f"[ERROR] Ollama connection failure: {str(e)}")
            friendly_err = map_error_to_friendly(500, str(e), provider="ollama", base_url=host)
            yield f"data: {json.dumps({'error': friendly_err})}\n\n"


async def stream_bifrost_simulator(req: ChatRequest):
    last_msg = extract_last_message_text(req.messages)
    if "trigger_panic" in last_msg or "rate_limit" in last_msg:
        err_payload = map_error_to_friendly(429, "rate_limit", provider="nexus-mock")
        yield f"data: {json.dumps({'error': err_payload})}\n\n"
        return

    query = last_msg.lower()
    if "docker" in query or "service" in query or "container" in query:
        response_text = (
            "**[SERVICES REPORT]**\n\n"
            "Checking status of local services...\n"
            "- **ollama-service**: RUNNING on port `11434`\n"
            "- **bifrost-backend**: RUNNING\n\n"
            "Active configurations verified. System status: nominal."
        )
    elif "train" in query or "lora" in query:
        response_text = (
            "**[TRAINING STATUS]**\n\n"
            "Target fine-tune base model: `Llama-3-8B`\n"
            "Status: Ready\n\n"
            "Upload datasets under Datasets and launch builds under Train."
        )
    elif "dataset" in query or "vector" in query or "file" in query:
        response_text = (
            "**[DATASETS & RECORDS]**\n\n"
            "Dataset indexing and local RAG retrieval are active.\n"
            "Verify dataset indexing states under the Datasets tab."
        )
    else:
        response_text = (
            f"**[SYSTEM STATUS]**\n\n"
            f"Query: *\"{last_msg}\"*\n\n"
            f"Active Model ID: `{req.model}`\n"
            f"Config: Temp={req.temperature}, MaxTokens={req.max_tokens}\n"
            f"Context length: {len(req.messages)} messages\n\n"
            f"Everything is operating normally. System status: nominal."
        )

    words = response_text.split(" ")
    for i, word in enumerate(words):
        chunk = word + (" " if i < len(words) - 1 else "")
        yield f"data: {json.dumps({'content': chunk, 'usage_increment': len(chunk)})}\n\n"
        await asyncio.sleep(0.04)
