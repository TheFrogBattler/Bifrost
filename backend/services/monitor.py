import asyncio
import json
import os
import platform
import shutil
from typing import Any, Dict, List, Optional

import httpx


async def _run_cmd(args: List[str], timeout: float = 3.0) -> Optional[str]:
    try:
        proc = await asyncio.create_subprocess_exec(
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        if proc.returncode == 0:
            return stdout.decode(errors="ignore")
    except Exception:
        return None
    return None


def _get_current_process_metrics() -> Dict[str, str]:
    pid = os.getpid()
    try:
        import psutil  # type: ignore

        proc = psutil.Process(pid)
        mem_mb = proc.memory_info().rss / (1024 * 1024)
        cpu = proc.cpu_percent(interval=0.0)
        return {"pid": str(pid), "cpu": f"{cpu:.1f}%", "memory": f"{mem_mb:.0f} MB"}
    except Exception:
        return {"pid": str(pid), "cpu": "Active", "memory": "-"}


async def _probe_http(url: str, timeout: float = 1.2) -> Optional[Dict[str, Any]]:
    try:
        async with httpx.AsyncClient() as client:
            res = await client.get(url, timeout=timeout)
            if res.status_code == 200:
                return res.json()
    except Exception:
        return None
    return None


async def _find_process_by_name(name_substr: str) -> Optional[Dict[str, str]]:
    """Find PID and memory usage for a local process without requiring psutil."""
    try:
        import psutil  # type: ignore

        for proc in psutil.process_iter(["pid", "name", "memory_info", "cpu_percent"]):
            pname = (proc.info.get("name") or "").lower()
            if name_substr in pname:
                mem_info = proc.info.get("memory_info")
                mem_mb = f"{(mem_info.rss / (1024 * 1024)):.0f} MB" if mem_info else "-"
                cpu = proc.info.get("cpu_percent") or 0.0
                return {"pid": str(proc.info["pid"]), "memory": mem_mb, "cpu": f"{cpu:.1f}%"}
    except ImportError:
        pass
    except Exception:
        pass

    if platform.system() == "Windows":
        out = await _run_cmd(["tasklist", "/FO", "CSV", "/NH"])
        if out:
            for line in out.splitlines():
                parts = [p.strip('"') for p in line.split('","')]
                if len(parts) >= 5 and name_substr in parts[0].lower():
                    return {"pid": parts[1], "memory": parts[4], "cpu": "Running"}
    else:
        out = await _run_cmd(["ps", "-eo", "pid,pcpu,rss,comm"])
        if out:
            for line in out.splitlines()[1:]:
                cols = line.strip().split(None, 3)
                if len(cols) == 4 and name_substr in cols[3].lower():
                    try:
                        mem_mb = f"{int(cols[2]) / 1024:.0f} MB"
                    except Exception:
                        mem_mb = "-"
                    return {"pid": cols[0], "cpu": f"{cols[1]}%", "memory": mem_mb}
    return None


async def _list_docker_containers() -> Dict[str, Any]:
    docker_bin = shutil.which("docker")
    if not docker_bin:
        return {"available": False, "containers": [], "error": "Docker CLI not installed"}

    ps_out = await _run_cmd(["docker", "ps", "-a", "--format", "{{json .}}"], timeout=4.0)
    if ps_out is None:
        return {
            "available": False,
            "containers": [],
            "error": "Docker daemon is not running or unreachable",
        }

    stats_map: Dict[str, Dict[str, str]] = {}
    stats_out = await _run_cmd(
        ["docker", "stats", "--no-stream", "--format", "{{json .}}"],
        timeout=4.0,
    )
    if stats_out:
        for line in stats_out.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                st = json.loads(line)
                cid = st.get("ID") or st.get("Container") or ""
                if cid:
                    stats_map[cid[:12]] = {
                        "cpu": st.get("CPUPerc", "0.0%"),
                        "memory": st.get("MemUsage", "-"),
                    }
            except Exception:
                continue

    containers: List[Dict[str, Any]] = []
    for line in ps_out.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            c = json.loads(line)
        except Exception:
            continue
        cid = c.get("ID", "")
        state = (c.get("State") or "").upper()
        if not state:
            status_txt = (c.get("Status") or "").lower()
            state = "RUNNING" if status_txt.startswith("up") else "EXITED"
        st_info = stats_map.get(cid[:12], {})
        containers.append(
            {
                "id": c.get("Names") or cid[:12],
                "containerId": cid,
                "kind": "docker",
                "image": c.get("Image", "-"),
                "ports": c.get("Ports") or "-",
                "cpu": st_info.get("cpu", "0.0%" if state != "RUNNING" else "Active"),
                "memory": st_info.get("memory", "-"),
                "status": state,
                "controllable": True,
                "detail": c.get("Status", ""),
            }
        )
    return {"available": True, "containers": containers, "error": None}


async def get_live_services_status(ollama_host: str = "http://127.0.0.1:11434") -> Dict[str, Any]:
    """Return live local AI services and real Docker container diagnostics."""
    host = ollama_host.rstrip("/").replace("localhost", "127.0.0.1")

    backend_metrics = _get_current_process_metrics()
    ollama_tags, ollama_ps, ollama_proc, lm_data, gpt4all_data, docker_info = await asyncio.gather(
        _probe_http(f"{host}/api/tags"),
        _probe_http(f"{host}/api/ps"),
        _find_process_by_name("ollama"),
        _probe_http("http://127.0.0.1:1234/v1/models"),
        _probe_http("http://127.0.0.1:4891/v1/models"),
        _list_docker_containers(),
    )

    ollama_running = ollama_tags is not None
    loaded_models = []
    if ollama_ps and isinstance(ollama_ps.get("models"), list):
        loaded_models = [m.get("name", "") for m in ollama_ps["models"] if m.get("name")]
    ollama_model_count = len(ollama_tags.get("models", [])) if ollama_tags else 0
    ollama_detail = (
        f"{ollama_model_count} models ({len(loaded_models)} loaded)"
        if ollama_running
        else ("Installed (stopped)" if shutil.which("ollama") else "Not installed")
    )

    services: List[Dict[str, Any]] = [
        {
            "id": "bifrost-backend",
            "kind": "local",
            "image": f"FastAPI / Python (PID {backend_metrics['pid']})",
            "ports": f"127.0.0.1:{os.environ.get('BIFROST_PORT', '8000')}",
            "cpu": backend_metrics["cpu"],
            "memory": backend_metrics["memory"],
            "status": "RUNNING",
            "controllable": False,
            "detail": "Core API server",
        },
        {
            "id": "ollama-engine",
            "kind": "local",
            "image": "Ollama Local Runner",
            "ports": "11434",
            "cpu": ollama_proc["cpu"] if ollama_proc else ("Active" if ollama_running else "0.0%"),
            "memory": ollama_proc["memory"] if ollama_proc else "-",
            "status": "RUNNING" if ollama_running else "EXITED",
            "controllable": bool(shutil.which("ollama")),
            "detail": ollama_detail,
        },
        {
            "id": "lm-studio",
            "kind": "local",
            "image": "LM Studio Server",
            "ports": "1234",
            "cpu": "Active" if lm_data is not None else "0.0%",
            "memory": "-",
            "status": "RUNNING" if lm_data is not None else "EXITED",
            "controllable": False,
            "detail": f"{len(lm_data.get('data', []))} models" if lm_data else "Not detected",
        },
        {
            "id": "gpt4all-server",
            "kind": "local",
            "image": "GPT4All API Server",
            "ports": "4891",
            "cpu": "Active" if gpt4all_data is not None else "0.0%",
            "memory": "-",
            "status": "RUNNING" if gpt4all_data is not None else "EXITED",
            "controllable": False,
            "detail": f"{len(gpt4all_data.get('data', []))} models" if gpt4all_data else "Not detected",
        },
    ]

    services.extend(docker_info["containers"])

    return {
        "containers": services,
        "docker_available": docker_info["available"],
        "docker_error": docker_info["error"],
    }


async def toggle_service(service_id: str, ollama_host: str = "http://127.0.0.1:11434") -> Dict[str, Any]:
    """Start or stop a controllable local service (Ollama) or real Docker container."""
    host = ollama_host.rstrip("/").replace("localhost", "127.0.0.1")

    if service_id == "ollama-engine":
        ollama_bin = shutil.which("ollama")
        if not ollama_bin:
            raise RuntimeError("Ollama binary not found in PATH.")

        is_up = (await _probe_http(f"{host}/api/tags")) is not None
        if is_up:
            if platform.system() == "Windows":
                await _run_cmd(["taskkill", "/IM", "ollama.exe", "/F"], timeout=5.0)
                await _run_cmd(["taskkill", "/IM", "ollama app.exe", "/F"], timeout=5.0)
            else:
                await _run_cmd(["pkill", "-f", "ollama serve"], timeout=5.0)
            return {"status": "STOPPED", "id": service_id}
        else:
            env = {**os.environ, "OLLAMA_ORIGINS": "*"}
            kwargs: Dict[str, Any] = {
                "stdout": asyncio.subprocess.DEVNULL,
                "stderr": asyncio.subprocess.DEVNULL,
                "env": env,
            }
            if platform.system() == "Windows":
                import subprocess
                kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS
            await asyncio.create_subprocess_exec(ollama_bin, "serve", **kwargs)
            await asyncio.sleep(1.0)
            return {"status": "STARTED", "id": service_id}

    # Try Docker container start/stop
    docker_bin = shutil.which("docker")
    if not docker_bin:
        raise LookupError(f"Service '{service_id}' is not controllable or Docker CLI is unavailable.")

    inspect_out = await _run_cmd(
        ["docker", "inspect", "-f", "{{.State.Running}}", service_id],
        timeout=3.0,
    )
    if inspect_out is None:
        raise LookupError(f"Target service or container '{service_id}' not found.")

    running = inspect_out.strip().lower() == "true"
    action = "stop" if running else "start"
    proc = await asyncio.create_subprocess_exec(
        "docker",
        action,
        service_id,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    _, stderr = await asyncio.wait_for(proc.communicate(), timeout=15.0)
    if proc.returncode != 0:
        raise RuntimeError(stderr.decode(errors="ignore").strip() or f"Failed to {action} container")
    return {"status": "STOPPED" if running else "STARTED", "id": service_id}
