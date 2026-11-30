import csv
import io
import json
import math
import os
import re
import sqlite3
import time
import uuid
from collections import Counter
from typing import Any, Dict, List, Optional, Tuple

import httpx


PREFERRED_EMBED_MODELS = (
    "nomic-embed-text",
    "mxbai-embed-large",
    "all-minilm",
    "snowflake-arctic-embed",
    "bge-m3",
    "bge-large",
)

TOKEN_RE = re.compile(r"[a-z0-9_]+")


def tokenize(text: str) -> List[str]:
    return TOKEN_RE.findall((text or "").lower())


def format_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} Bytes"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes / (1024 * 1024):.1f} MB"


def _extract_record_text(obj: Any) -> Tuple[str, str]:
    """Return (formatted_text, detected_schema) for a JSON object."""
    if isinstance(obj, dict):
        if isinstance(obj.get("messages"), list):
            parts = []
            for m in obj["messages"]:
                if isinstance(m, dict):
                    parts.append(f"{m.get('role', 'user')}: {m.get('content', '')}")
            return "\n".join(parts), "chat_messages"
        if "instruction" in obj and "output" in obj:
            inp = f"\nInput: {obj['input']}" if obj.get("input") else ""
            return f"Instruction: {obj['instruction']}{inp}\nOutput: {obj['output']}", "instruction_output"
        if "prompt" in obj and ("response" in obj or "completion" in obj):
            ans = obj.get("response") if "response" in obj else obj.get("completion", "")
            return f"Prompt: {obj['prompt']}\nResponse: {ans}", "prompt_completion"
        if "text" in obj:
            return str(obj["text"]), "text_field"
        return json.dumps(obj, ensure_ascii=False), "json_object"
    return str(obj), "raw"


def parse_dataset_file(file_path: str) -> Dict[str, Any]:
    """Parse a dataset file into text chunks and validation metadata."""
    ext = os.path.splitext(file_path)[1].lower()
    chunks: List[str] = []
    errors: List[str] = []
    schemas: Counter = Counter()
    rows_count = 0

    if ext == ".pdf":
        try:
            import pypdf  # type: ignore

            reader = pypdf.PdfReader(file_path)
            for idx, page in enumerate(reader.pages):
                text = (page.extract_text() or "").strip()
                if text:
                    chunks.extend(chunk_text(f"[Page {idx + 1}]\n{text}"))
                    rows_count += 1
            schemas["pdf_pages"] += rows_count
        except ImportError:
            errors.append("PDF parsing requires 'pypdf'. Install with: pip install pypdf")
        except Exception as e:
            errors.append(f"PDF parse error: {e}")

    elif ext == ".csv":
        try:
            with open(file_path, "r", encoding="utf-8", errors="replace", newline="") as f:
                raw = f.read()
            reader = csv.DictReader(io.StringIO(raw))
            if reader.fieldnames:
                for idx, row in enumerate(reader, start=1):
                    cleaned = {k: (v or "").strip() for k, v in row.items() if k is not None}
                    if not any(cleaned.values()):
                        continue
                    rows_count += 1
                    txt, schema = _extract_record_text(cleaned)
                    if schema == "json_object":
                        txt = " | ".join(f"{k}: {v}" for k, v in cleaned.items() if v)
                        schema = "csv_row"
                    schemas[schema] += 1
                    chunks.extend(chunk_text(txt))
            else:
                for line in raw.splitlines():
                    if line.strip():
                        rows_count += 1
                        chunks.append(line.strip())
                schemas["csv_plain"] += rows_count
        except Exception as e:
            errors.append(f"CSV parse error: {e}")

    elif ext in (".jsonl", ".json"):
        try:
            with open(file_path, "r", encoding="utf-8", errors="replace") as f:
                raw = f.read().strip()

            if ext == ".jsonl" or ("\n" in raw and not raw.startswith("[")):
                for line_no, line in enumerate(raw.splitlines(), start=1):
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        obj = json.loads(s)
                        rows_count += 1
                        txt, schema = _extract_record_text(obj)
                        schemas[schema] += 1
                        chunks.extend(chunk_text(txt))
                    except json.JSONDecodeError as je:
                        errors.append(f"Line {line_no}: invalid JSON ({je.msg})")
            else:
                data = json.loads(raw)
                items = data if isinstance(data, list) else [data]
                for item in items:
                    rows_count += 1
                    txt, schema = _extract_record_text(item)
                    schemas[schema] += 1
                    chunks.extend(chunk_text(txt))
        except Exception as e:
            errors.append(f"JSON parse error: {e}")

    else:
        try:
            with open(file_path, "r", encoding="utf-8", errors="replace") as f:
                raw = f.read()
            non_empty = [line for line in raw.splitlines() if line.strip()]
            rows_count = len(non_empty)
            chunks = chunk_text(raw)
            schemas["plain_text_rag"] += len(chunks)
        except Exception as e:
            errors.append(f"Text read error: {e}")

    primary_schema = schemas.most_common(1)[0][0] if schemas else "unknown"
    return {
        "rows": rows_count,
        "chunks": [c for c in chunks if c.strip()],
        "errors": errors[:25],
        "schema": primary_schema,
        "file_type": ext.lstrip(".") or "txt",
    }


def chunk_text(text: str, max_chars: int = 800, overlap: int = 120) -> List[str]:
    """Split text into overlapping chunks without breaking short inputs."""
    cleaned = (text or "").strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    chunks: List[str] = []
    start = 0
    step = max(1, max_chars - overlap)
    while start < len(cleaned):
        end = min(len(cleaned), start + max_chars)
        if end < len(cleaned):
            split_at = cleaned.rfind("\n", start + step // 2, end)
            if split_at == -1:
                split_at = cleaned.rfind(" ", start + step // 2, end)
            if split_at > start:
                end = split_at
        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(cleaned):
            break
        start = max(start + 1, end - overlap)
    return chunks


def _cosine_similarity(vec_a: List[float], vec_b: List[float]) -> float:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


async def detect_ollama_embed_model(ollama_host: str = "http://127.0.0.1:11434") -> Optional[str]:
    """Return an installed Ollama embedding model name if available."""
    host = ollama_host.rstrip("/").replace("localhost", "127.0.0.1")
    try:
        async with httpx.AsyncClient() as client:
            res = await client.get(f"{host}/api/tags", timeout=2.0)
            if res.status_code != 200:
                return None
            names = [m.get("name", "") for m in res.json().get("models", [])]
            for pref in PREFERRED_EMBED_MODELS:
                for n in names:
                    if pref in n.lower():
                        return n
            for n in names:
                if "embed" in n.lower():
                    return n
    except Exception:
        return None
    return None


async def fetch_ollama_embedding(
    text: str,
    model: str,
    ollama_host: str = "http://127.0.0.1:11434",
) -> Optional[List[float]]:
    host = ollama_host.rstrip("/").replace("localhost", "127.0.0.1")
    try:
        async with httpx.AsyncClient() as client:
            res = await client.post(
                f"{host}/api/embeddings",
                json={"model": model, "prompt": text},
                timeout=15.0,
            )
            if res.status_code == 200:
                emb = res.json().get("embedding")
                if isinstance(emb, list) and emb:
                    return emb
    except Exception:
        return None
    return None


def save_uploaded_dataset(
    db_file: str,
    datasets_dir: str,
    safe_filename: str,
    file_path: str,
) -> Dict[str, Any]:
    """Parse an uploaded file, store metadata and chunks in SQLite, and return dataset dict."""
    size_bytes = os.path.getsize(file_path)
    size_str = format_size(size_bytes)
    parsed = parse_dataset_file(file_path)

    dataset_id = f"ds_{uuid.uuid4().hex[:8]}"
    now = time.time()
    status = "ERROR" if parsed["errors"] and not parsed["chunks"] else "PARSED"
    report = {
        "schema": parsed["schema"],
        "errors": parsed["errors"],
        "chunks_count": len(parsed["chunks"]),
    }

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO datasets (
                id, name, filePath, fileType, size, sizeBytes, rows,
                chunksCount, embeddingModel, status, validationReport, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                dataset_id,
                safe_filename,
                file_path,
                parsed["file_type"],
                size_str,
                size_bytes,
                parsed["rows"],
                len(parsed["chunks"]),
                "",
                status,
                json.dumps(report),
                now,
            ),
        )
        for idx, chunk in enumerate(parsed["chunks"]):
            tokens_est = max(1, len(chunk) // 4)
            cursor.execute(
                """
                INSERT INTO dataset_chunks (datasetId, chunkIndex, content, embedding, tokensEst)
                VALUES (?, ?, ?, '', ?)
                """,
                (dataset_id, idx, chunk, tokens_est),
            )
        conn.commit()
    finally:
        conn.close()

    return {
        "id": dataset_id,
        "name": safe_filename,
        "fileType": parsed["file_type"],
        "size": size_str,
        "rows": parsed["rows"],
        "chunksCount": len(parsed["chunks"]),
        "embeddingModel": "",
        "status": status,
        "validationReport": report,
        "createdAt": now,
    }


def list_datasets(db_file: str) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, name, fileType, size, rows, chunksCount, embeddingModel, status, validationReport, createdAt
        FROM datasets
        ORDER BY createdAt DESC
        """
    )
    items = []
    for row in cursor.fetchall():
        try:
            report = json.loads(row[8]) if row[8] else {}
        except Exception:
            report = {}
        items.append(
            {
                "id": row[0],
                "name": row[1],
                "fileType": row[2],
                "size": row[3],
                "rows": row[4],
                "chunksCount": row[5],
                "embeddingModel": row[6] or "",
                "status": row[7],
                "validationReport": report,
                "createdAt": row[9],
            }
        )
    conn.close()
    return items


def get_dataset_by_id(db_file: str, dataset_id: str) -> Optional[Dict[str, Any]]:
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, name, filePath, fileType, size, rows, chunksCount, embeddingModel, status, validationReport, createdAt
        FROM datasets WHERE id = ?
        """,
        (dataset_id,),
    )
    row = cursor.fetchone()
    conn.close()
    if not row:
        return None
    try:
        report = json.loads(row[9]) if row[9] else {}
    except Exception:
        report = {}
    return {
        "id": row[0],
        "name": row[1],
        "filePath": row[2],
        "fileType": row[3],
        "size": row[4],
        "rows": row[5],
        "chunksCount": row[6],
        "embeddingModel": row[7] or "",
        "status": row[8],
        "validationReport": report,
        "createdAt": row[10],
    }


async def validate_and_index_dataset(
    db_file: str,
    dataset_id: str,
    ollama_host: str = "http://127.0.0.1:11434",
) -> Dict[str, Any]:
    """Re-parse & validate dataset file and compute Ollama or BM25 embeddings for all chunks."""
    ds = get_dataset_by_id(db_file, dataset_id)
    if not ds:
        raise KeyError("Dataset not found")

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute("UPDATE datasets SET status = 'VALIDATING' WHERE id = ?", (dataset_id,))
    conn.commit()
    conn.close()

    file_path = ds["filePath"]
    if not os.path.exists(file_path):
        conn = sqlite3.connect(db_file)
        cursor = conn.cursor()
        report = {"schema": "missing", "errors": [f"Source file missing: {file_path}"], "chunks_count": 0}
        cursor.execute(
            "UPDATE datasets SET status = 'ERROR', validationReport = ? WHERE id = ?",
            (json.dumps(report), dataset_id),
        )
        conn.commit()
        conn.close()
        return get_dataset_by_id(db_file, dataset_id)  # type: ignore

    parsed = parse_dataset_file(file_path)
    chunks = parsed["chunks"]
    embed_model = await detect_ollama_embed_model(ollama_host)
    used_backend = f"ollama:{embed_model}" if embed_model else "local-bm25"

    embeddings: List[str] = []
    if embed_model and chunks:
        for ch in chunks:
            vec = await fetch_ollama_embedding(ch, embed_model, ollama_host)
            if vec is None:
                used_backend = "local-bm25"
                embeddings = []
                break
            embeddings.append(json.dumps(vec))

    if not embeddings:
        for ch in chunks:
            counts = Counter(tokenize(ch))
            top_terms = dict(counts.most_common(64))
            embeddings.append(json.dumps({"tf": top_terms}))

    status = "ERROR" if (parsed["errors"] and not chunks) else "VALIDATED"
    report = {
        "schema": parsed["schema"],
        "errors": parsed["errors"],
        "chunks_count": len(chunks),
        "index_backend": used_backend,
    }

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM dataset_chunks WHERE datasetId = ?", (dataset_id,))
        for idx, ch in enumerate(chunks):
            emb = embeddings[idx] if idx < len(embeddings) else ""
            cursor.execute(
                """
                INSERT INTO dataset_chunks (datasetId, chunkIndex, content, embedding, tokensEst)
                VALUES (?, ?, ?, ?, ?)
                """,
                (dataset_id, idx, ch, emb, max(1, len(ch) // 4)),
            )
        cursor.execute(
            """
            UPDATE datasets
            SET rows = ?, chunksCount = ?, embeddingModel = ?, status = ?, validationReport = ?
            WHERE id = ?
            """,
            (
                parsed["rows"],
                len(chunks),
                used_backend,
                status,
                json.dumps(report),
                dataset_id,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    return get_dataset_by_id(db_file, dataset_id)  # type: ignore


def get_dataset_preview(db_file: str, dataset_id: str, limit: int = 25) -> Dict[str, Any]:
    ds = get_dataset_by_id(db_file, dataset_id)
    if not ds:
        raise KeyError("Dataset not found")

    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT chunkIndex, content, embedding, tokensEst
        FROM dataset_chunks
        WHERE datasetId = ?
        ORDER BY chunkIndex ASC
        LIMIT ?
        """,
        (dataset_id, limit),
    )
    lines: List[str] = []
    for idx, content, emb_raw, tokens_est in cursor.fetchall():
        preview_txt = content.replace("\n", " ")
        if len(preview_txt) > 140:
            preview_txt = preview_txt[:140] + "..."
        vec_summary = "unindexed"
        if emb_raw:
            try:
                parsed = json.loads(emb_raw)
                if isinstance(parsed, list):
                    head = ", ".join(f"{v:.4f}" for v in parsed[:4])
                    vec_summary = f"vec({len(parsed)}d): [{head}, ...]"
                elif isinstance(parsed, dict) and "tf" in parsed:
                    terms = list(parsed["tf"].keys())[:5]
                    vec_summary = f"bm25_terms: [{', '.join(terms)}]"
            except Exception:
                vec_summary = "indexed"
        lines.append(f"[CHUNK_{idx}] (~{tokens_est} tok) {vec_summary} | {preview_txt}")
    conn.close()

    if not lines:
        errs = ds.get("validationReport", {}).get("errors", [])
        if errs:
            lines = [f"[VALIDATION_ERROR] {e}" for e in errs]
        else:
            lines = ["[INFO] Dataset contains 0 parsed chunks."]

    return {
        "lines": lines,
        "dataset": ds,
    }


def delete_dataset(db_file: str, dataset_id: str) -> bool:
    ds = get_dataset_by_id(db_file, dataset_id)
    if not ds:
        return False
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM dataset_chunks WHERE datasetId = ?", (dataset_id,))
    cursor.execute("DELETE FROM datasets WHERE id = ?", (dataset_id,))
    conn.commit()
    conn.close()
    try:
        if ds.get("filePath") and os.path.exists(ds["filePath"]):
            os.remove(ds["filePath"])
    except Exception:
        pass
    return True


async def retrieve_relevant_chunks(
    db_file: str,
    dataset_ids: List[str],
    query: str,
    top_k: int = 4,
    ollama_host: str = "http://127.0.0.1:11434",
) -> List[Dict[str, Any]]:
    """Retrieve top-k chunks across selected datasets using vector cosine or BM25 overlap."""
    if not dataset_ids or not query.strip():
        return []

    placeholders = ",".join("?" for _ in dataset_ids)
    conn = sqlite3.connect(db_file)
    cursor = conn.cursor()
    cursor.execute(
        f"""
        SELECT c.datasetId, d.name, d.embeddingModel, c.chunkIndex, c.content, c.embedding
        FROM dataset_chunks c
        JOIN datasets d ON d.id = c.datasetId
        WHERE c.datasetId IN ({placeholders})
        """,
        tuple(dataset_ids),
    )
    rows = cursor.fetchall()
    conn.close()
    if not rows:
        return []

    # Check if chunks carry dense Ollama embeddings and compute query vector once per model
    query_vecs: Dict[str, Optional[List[float]]] = {}
    for _, _, emb_model, _, _, _ in rows:
        if emb_model and emb_model.startswith("ollama:") and emb_model not in query_vecs:
            model_name = emb_model.split("ollama:", 1)[1]
            query_vecs[emb_model] = await fetch_ollama_embedding(query, model_name, ollama_host)

    q_tokens = tokenize(query)
    q_counts = Counter(q_tokens)
    total_docs = len(rows)
    df: Counter = Counter()
    doc_tokens_list: List[List[str]] = []
    for _, _, _, _, content, _ in rows:
        toks = tokenize(content)
        doc_tokens_list.append(toks)
        for t in set(toks):
            df[t] += 1
    avg_len = max(1.0, sum(len(t) for t in doc_tokens_list) / max(1, total_docs))

    scored: List[Tuple[float, Dict[str, Any]]] = []
    for idx, (ds_id, ds_name, emb_model, chunk_idx, content, emb_raw) in enumerate(rows):
        score = 0.0
        q_vec = query_vecs.get(emb_model)
        if q_vec and emb_raw:
            try:
                c_vec = json.loads(emb_raw)
                if isinstance(c_vec, list):
                    score = _cosine_similarity(q_vec, c_vec)
            except Exception:
                score = 0.0
        if score == 0.0 and q_tokens:
            # BM25 fallback
            doc_toks = doc_tokens_list[idx]
            tf = Counter(doc_toks)
            doc_len = len(doc_toks)
            k1 = 1.5
            b = 0.75
            for term, _ in q_counts.items():
                if term not in tf:
                    continue
                idf = math.log((total_docs - df[term] + 0.5) / (df[term] + 0.5) + 1.0)
                num = tf[term] * (k1 + 1.0)
                den = tf[term] + k1 * (1.0 - b + b * (doc_len / avg_len))
                score += idf * (num / den)

        if score > 0:
            scored.append(
                (
                    score,
                    {
                        "datasetId": ds_id,
                        "datasetName": ds_name,
                        "chunkIndex": chunk_idx,
                        "score": round(score, 4),
                        "content": content,
                    },
                )
            )

    scored.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in scored[:top_k]]
