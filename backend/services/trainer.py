import asyncio
import importlib.util
import json
import os
import platform
import shutil
import sqlite3
import sys
import tempfile
import time
import uuid
from typing import Any, Dict, List, Optional

import httpx

from services.rag import get_dataset_by_id


REQUIRED_LORA_PACKAGES = ("torch", "transformers", "peft", "datasets")
ACTIVE_TRAINING_PROCESSES: Dict[str, asyncio.subprocess.Process] = {}


def _resolve_python_executable() -> Optional[str]:
    if not getattr(sys, "frozen", False):
        return sys.executable
    return shutil.which("python") or shutil.which("python3")


def _detect_gpus() -> List[Dict[str, str]]:
    gpus: List[Dict[str, str]] = []
    smi = shutil.which("nvidia-smi")
    if smi:
        try:
            import subprocess

            out = subprocess.check_output(
                [smi, "--query-gpu=name,memory.total", "--format=csv,noheader"],
                timeout=3,
                stderr=subprocess.DEVNULL,
            ).decode(errors="ignore")
            for line in out.splitlines():
                parts = [p.strip() for p in line.split(",")]
                if parts and parts[0]:
                    gpus.append(
                        {
                            "name": parts[0],
                            "memory": parts[1] if len(parts) > 1 else "Unknown",
                            "backend": "CUDA",
                        }
                    )
        except Exception:
            pass
    if platform.system() == "Darwin" and platform.machine() == "arm64":
        gpus.append({"name": "Apple Silicon Unified GPU", "memory": "Shared RAM", "backend": "MPS / MLX"})
    return gpus


async def get_training_capabilities(ollama_host: str = "http://127.0.0.1:11434") -> Dict[str, Any]:
    """Detect Ollama models, GPUs, and Python LoRA training package readiness."""
    host = ollama_host.rstrip("/").replace("localhost", "127.0.0.1")
    ollama_models: List[str] = []
    ollama_running = False
    try:
        async with httpx.AsyncClient() as client:
            res = await client.get(f"{host}/api/tags", timeout=2.0)
            if res.status_code == 200:
                ollama_running = True
                ollama_models = [m.get("name", "") for m in res.json().get("models", []) if m.get("name")]
    except Exception:
        pass

    installed = {
        pkg: importlib.util.find_spec(pkg) is not None
        for pkg in ("torch", "transformers", "peft", "trl", "datasets", "bitsandbytes", "mlx_lm")
    }
    missing_lora = [pkg for pkg in REQUIRED_LORA_PACKAGES if not installed.get(pkg)]
    gpus = _detect_gpus()

    return {
        "ollama_installed": bool(shutil.which("ollama")),
        "ollama_running": ollama_running,
        "ollama_models": ollama_models,
        "gpus": gpus,
        "installed_packages": installed,
        "missing_lora_packages": missing_lora,
        "lora_ready": len(missing_lora) == 0,
        "modelfile_ready": bool(shutil.which("ollama")) and ollama_running,
    }


def list_training_jobs(db_file: str) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, mode, model, baseModel, datasetId, epochs, learningRate,
               progress, status, loss, epoch, logs, lossHistory, outputModel, error, createdAt
        FROM training_jobs
        ORDER BY createdAt DESC
        """
    )
    jobs = []
    for r in cursor.fetchall():
        try:
            logs = json.loads(r[11]) if r[11] else []
        except Exception:
            logs = []
        try:
            loss_history = json.loads(r[12]) if r[12] else []
        except Exception:
            loss_history = []
        jobs.append(
            {
                "id": r[0],
                "mode": r[1],
                "model": r[2],
                "base_model": r[3],
                "dataset": r[4],
                "epochs": r[5],
                "learning_rate": f"{r[6]:.6f}",
                "progress": r[7],
                "status": r[8],
                "loss": r[9],
                "epoch": r[10],
                "logs": logs,
                "loss_history": loss_history,
                "output_model": r[13] or "",
                "error": r[14] or "",
                "createdAt": r[15],
            }
        )
    conn.close()
    return jobs


def _update_job(db_file: str, job_id: str, **fields: Any) -> None:
    if not fields:
        return
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cols = []
    vals = []
    for k, v in fields.items():
        cols.append(f"{k} = ?")
        if k in ("logs", "lossHistory") and not isinstance(v, str):
            vals.append(json.dumps(v))
        else:
            vals.append(v)
    vals.append(job_id)
    cursor.execute(f"UPDATE training_jobs SET {', '.join(cols)} WHERE id = ?", tuple(vals))
    conn.commit()
    conn.close()


def _extract_few_shot_pairs(db_file: str, dataset_id: str, max_pairs: int = 8) -> List[Dict[str, str]]:
    """Extract prompt/assistant pairs or knowledge snippets from dataset source/chunks."""
    ds = get_dataset_by_id(db_file, dataset_id)
    pairs: List[Dict[str, str]] = []
    if ds and ds.get("filePath") and os.path.exists(ds["filePath"]):
        ext = os.path.splitext(ds["filePath"])[1].lower()
        if ext in (".jsonl", ".json"):
            try:
                with open(ds["filePath"], "r", encoding="utf-8", errors="replace") as f:
                    raw = f.read().strip()
                records = []
                if ext == ".jsonl" or ("\n" in raw and not raw.startswith("[")):
                    for line in raw.splitlines():
                        if line.strip():
                            records.append(json.loads(line))
                else:
                    loaded = json.loads(raw)
                    records = loaded if isinstance(loaded, list) else [loaded]
                for rec in records:
                    if not isinstance(rec, dict):
                        continue
                    if "prompt" in rec and ("response" in rec or "completion" in rec):
                        pairs.append(
                            {
                                "user": str(rec["prompt"]),
                                "assistant": str(rec.get("response") or rec.get("completion") or ""),
                            }
                        )
                    elif "instruction" in rec and "output" in rec:
                        u = str(rec["instruction"])
                        if rec.get("input"):
                            u += f"\n{rec['input']}"
                        pairs.append({"user": u, "assistant": str(rec["output"])})
                    elif isinstance(rec.get("messages"), list):
                        u_txt = ""
                        a_txt = ""
                        for m in rec["messages"]:
                            if isinstance(m, dict):
                                if m.get("role") == "user" and not u_txt:
                                    u_txt = str(m.get("content", ""))
                                elif m.get("role") == "assistant" and not a_txt:
                                    a_txt = str(m.get("content", ""))
                        if u_txt and a_txt:
                            pairs.append({"user": u_txt, "assistant": a_txt})
                    if len(pairs) >= max_pairs:
                        return pairs
            except Exception:
                pass
    return pairs


def _build_jsonl_for_lora(db_file: str, dataset_id: str, dest_path: str) -> int:
    ds = get_dataset_by_id(db_file, dataset_id)
    if not ds:
        raise ValueError("Dataset not found")
    src = ds.get("filePath", "")
    ext = os.path.splitext(src)[1].lower()
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    count = 0

    if ext == ".jsonl" and os.path.exists(src):
        shutil.copyfile(src, dest_path)
        with open(dest_path, "r", encoding="utf-8", errors="replace") as f:
            return sum(1 for line in f if line.strip())

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        "SELECT content FROM dataset_chunks WHERE datasetId = ? ORDER BY chunkIndex ASC",
        (dataset_id,),
    )
    chunks = [r[0] for r in cursor.fetchall()]
    conn.close()

    with open(dest_path, "w", encoding="utf-8") as out:
        for ch in chunks:
            out.write(json.dumps({"text": ch}, ensure_ascii=False) + "\n")
            count += 1
    return count


async def _run_ollama_modelfile_job(
    db_file: str,
    job_id: str,
    base_model: str,
    output_model: str,
    dataset_id: str,
    system_prompt: str,
    temperature: float,
) -> None:
    logs: List[str] = [f"Preparing Ollama Modelfile from base '{base_model}'..."]
    _update_job(db_file, job_id, status="TRAINING", progress=15, logs=logs)

    ds = get_dataset_by_id(db_file, dataset_id)
    pairs = _extract_few_shot_pairs(db_file, dataset_id)

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        "SELECT content FROM dataset_chunks WHERE datasetId = ? ORDER BY chunkIndex ASC LIMIT 6",
        (dataset_id,),
    )
    sample_chunks = [r[0] for r in cursor.fetchall()]
    conn.close()

    sys_text = (system_prompt or "").strip()
    if not sys_text:
        sys_text = f"You are a specialized assistant customized using dataset '{ds['name'] if ds else dataset_id}'."
    if not pairs and sample_chunks:
        context_block = "\n\n---\n\n".join(sample_chunks)
        sys_text += f"\n\nReference knowledge from {ds['name'] if ds else dataset_id}:\n{context_block}"

    escaped_sys = sys_text.replace('"""', '\\"\\"\\"')
    lines = [
        f"FROM {base_model}",
        f"PARAMETER temperature {temperature}",
        f'SYSTEM """{escaped_sys}"""',
    ]
    for pair in pairs:
        u = pair["user"].replace('"""', '\\"\\"\\"')
        a = pair["assistant"].replace('"""', '\\"\\"\\"')
        lines.append(f'MESSAGE user """{u}"""')
        lines.append(f'MESSAGE assistant """{a}"""')

    temp_fd, modelfile_path = tempfile.mkstemp(suffix=".modelfile")
    try:
        with os.fdopen(temp_fd, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")

        logs.append(f"Running: ollama create {output_model} (with {len(pairs)} few-shot examples, {len(sample_chunks)} context snippets)")
        _update_job(db_file, job_id, progress=40, logs=logs)

        proc = await asyncio.create_subprocess_exec(
            "ollama",
            "create",
            output_model,
            "-f",
            modelfile_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        ACTIVE_TRAINING_PROCESSES[job_id] = proc

        if proc.stdout:
            while True:
                raw_line = await proc.stdout.readline()
                if not raw_line:
                    break
                text_line = raw_line.decode(errors="ignore").strip()
                if text_line:
                    logs.append(text_line)
                    logs = logs[-80:]
                    _update_job(db_file, job_id, progress=75, logs=logs)

        rc = await proc.wait()
        if rc == 0:
            logs.append(f"Model '{output_model}' built and registered in Ollama.")
            _update_job(
                db_file,
                job_id,
                status="COMPLETED",
                progress=100,
                epoch="1/1",
                loss="N/A (Modelfile)",
                logs=logs,
            )
        else:
            err_msg = logs[-1] if logs else f"ollama create exited with code {rc}"
            _update_job(db_file, job_id, status="FAILED", error=err_msg, logs=logs)
    except asyncio.CancelledError:
        _update_job(db_file, job_id, status="CANCELLED", logs=logs + ["Job cancelled."])
    except Exception as exc:
        logs.append(f"Error: {exc}")
        _update_job(db_file, job_id, status="FAILED", error=str(exc), logs=logs)
    finally:
        ACTIVE_TRAINING_PROCESSES.pop(job_id, None)
        try:
            if os.path.exists(modelfile_path):
                os.remove(modelfile_path)
        except Exception:
            pass


async def _run_lora_subprocess_job(
    db_file: str,
    data_dir: str,
    job_id: str,
    base_model: str,
    output_model: str,
    dataset_id: str,
    epochs: int,
    learning_rate: float,
) -> None:
    logs: List[str] = ["Exporting dataset to JSONL for LoRA training..."]
    loss_history: List[float] = []
    _update_job(db_file, job_id, status="TRAINING", progress=5, logs=logs)

    run_dir = os.path.join(data_dir, "training_runs", job_id)
    jsonl_path = os.path.join(run_dir, "train.jsonl")
    output_dir = os.path.join(run_dir, "adapter")

    try:
        sample_count = _build_jsonl_for_lora(db_file, dataset_id, jsonl_path)
        if sample_count == 0:
            _update_job(db_file, job_id, status="FAILED", error="Dataset has 0 usable rows.", logs=logs)
            return

        py_exe = _resolve_python_executable()
        if not py_exe:
            _update_job(db_file, job_id, status="FAILED", error="No Python executable found for LoRA worker.", logs=logs)
            return

        worker_path = os.path.join(os.path.dirname(__file__), "lora_worker.py")
        logs.append(f"Launching LoRA worker on {sample_count} samples ({epochs} epochs, lr={learning_rate})...")
        _update_job(db_file, job_id, progress=10, logs=logs)

        proc = await asyncio.create_subprocess_exec(
            py_exe,
            worker_path,
            "--base-model",
            base_model,
            "--dataset",
            jsonl_path,
            "--output-dir",
            output_dir,
            "--epochs",
            str(epochs),
            "--lr",
            str(learning_rate),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        ACTIVE_TRAINING_PROCESSES[job_id] = proc

        if proc.stdout:
            while True:
                raw_line = await proc.stdout.readline()
                if not raw_line:
                    break
                line = raw_line.decode(errors="ignore").strip()
                if not line:
                    continue
                try:
                    evt = json.loads(line)
                    kind = evt.get("event")
                    if kind == "log":
                        loss = evt.get("loss")
                        epoch_val = evt.get("epoch", 0)
                        progress = evt.get("progress", 10)
                        if loss is not None:
                            loss_history.append(loss)
                        logs.append(
                            f"[Step {evt.get('step')}/{evt.get('total_steps')}] Epoch {epoch_val}/{epochs} | Loss: {loss}"
                        )
                        logs = logs[-80:]
                        _update_job(
                            db_file,
                            job_id,
                            progress=progress,
                            epoch=f"{epoch_val}/{epochs}",
                            loss=f"{loss:.4f}" if isinstance(loss, (int, float)) else "-",
                            lossHistory=loss_history,
                            logs=logs,
                        )
                    elif kind == "status":
                        logs.append(evt.get("message", ""))
                        logs = logs[-80:]
                        _update_job(db_file, job_id, logs=logs)
                    elif kind == "error":
                        logs.append(f"ERROR: {evt.get('message')}")
                        _update_job(db_file, job_id, error=evt.get("message", ""), logs=logs)
                    elif kind == "complete":
                        logs.append(f"Adapter saved to {evt.get('output_dir')}")
                        _update_job(db_file, job_id, outputModel=evt.get("output_dir", output_dir), logs=logs)
                except json.JSONDecodeError:
                    logs.append(line)
                    logs = logs[-80:]
                    _update_job(db_file, job_id, logs=logs)

        rc = await proc.wait()
        if rc == 0:
            _update_job(db_file, job_id, status="COMPLETED", progress=100, epoch=f"{epochs}/{epochs}", logs=logs)
        else:
            # Check if cancelled
            conn = sqlite3.connect(db_file)
            cur = conn.cursor()
            cur.execute("SELECT status, error FROM training_jobs WHERE id = ?", (job_id,))
            row = cur.fetchone()
            conn.close()
            if row and row[0] == "CANCELLED":
                return
            err = (row[1] if row and row[1] else "") or f"LoRA worker exited with code {rc}"
            _update_job(db_file, job_id, status="FAILED", error=err, logs=logs)
    except Exception as exc:
        logs.append(f"Error: {exc}")
        _update_job(db_file, job_id, status="FAILED", error=str(exc), logs=logs)
    finally:
        ACTIVE_TRAINING_PROCESSES.pop(job_id, None)


async def start_training_job(
    db_file: str,
    data_dir: str,
    mode: str,
    base_model: str,
    dataset_id: str,
    epochs: int,
    learning_rate: float,
    output_name: str = "",
    system_prompt: str = "",
    temperature: float = 0.7,
    ollama_host: str = "http://127.0.0.1:11434",
) -> Dict[str, Any]:
    ds = get_dataset_by_id(db_file, dataset_id)
    if not ds:
        raise ValueError("Selected dataset not found in database.")

    caps = await get_training_capabilities(ollama_host)
    normalized_mode = mode if mode in ("ollama_modelfile", "lora") else "ollama_modelfile"

    if normalized_mode == "ollama_modelfile":
        if not caps["modelfile_ready"]:
            raise RuntimeError("Ollama must be installed and running to build custom models.")
    else:
        if not caps["lora_ready"]:
            missing = ", ".join(caps["missing_lora_packages"])
            raise ValueError(
                f"LoRA training requires missing Python packages: {missing}. "
                f"Install them with `pip install {missing.replace(',', '')}` or switch to Ollama Custom Model mode."
            )

    clean_out = (output_name or f"{base_model.split(':')[0]}-custom-{uuid.uuid4().hex[:4]}").strip().replace(" ", "-")
    job_id = f"job_{uuid.uuid4().hex[:8]}"
    now = time.time()

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        """
        INSERT INTO training_jobs (
            id, mode, model, baseModel, datasetId, epochs, learningRate,
            progress, status, loss, epoch, logs, lossHistory, outputModel, error, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'STARTING', 'Initializing...', ?, '[]', '[]', ?, '', ?)
        """,
        (
            job_id,
            normalized_mode,
            clean_out,
            base_model,
            dataset_id,
            epochs,
            learning_rate,
            f"0/{epochs}",
            clean_out,
            now,
        ),
    )
    conn.commit()
    conn.close()

    if normalized_mode == "ollama_modelfile":
        asyncio.create_task(
            _run_ollama_modelfile_job(
                db_file=db_file,
                job_id=job_id,
                base_model=base_model,
                output_model=clean_out,
                dataset_id=dataset_id,
                system_prompt=system_prompt,
                temperature=temperature,
            )
        )
    else:
        asyncio.create_task(
            _run_lora_subprocess_job(
                db_file=db_file,
                data_dir=data_dir,
                job_id=job_id,
                base_model=base_model,
                output_model=clean_out,
                dataset_id=dataset_id,
                epochs=epochs,
                learning_rate=learning_rate,
            )
        )

    return {"status": "LAUNCHED", "job_id": job_id, "output_model": clean_out, "mode": normalized_mode}


def cancel_training_job(db_file: str, job_id: str) -> bool:
    proc = ACTIVE_TRAINING_PROCESSES.get(job_id)
    if proc and proc.returncode is None:
        try:
            proc.terminate()
        except Exception:
            pass
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute("SELECT id FROM training_jobs WHERE id = ?", (job_id,))
    if not cursor.fetchone():
        conn.close()
        return False
    cursor.execute("UPDATE training_jobs SET status = 'CANCELLED' WHERE id = ?", (job_id,))
    conn.commit()
    conn.close()
    return True
