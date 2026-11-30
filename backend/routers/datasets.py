import os
import shutil

from fastapi import APIRouter, File, HTTPException, UploadFile

import db
from schemas import ValidateDatasetRequest
from services import llm as llm_service
from services import rag as rag_service

router = APIRouter()


@router.get("/api/datasets")
async def get_datasets():
    return {"datasets": rag_service.list_datasets(db.DATABASE_FILE)}


@router.post("/api/datasets/upload")
async def upload_dataset(file: UploadFile = File(...)):
    base_dir = llm_service.CURRENT_WORKDIR if llm_service.CURRENT_WORKDIR else db.get_app_data_dir()
    datasets_dir = os.path.join(base_dir, "datasets")
    try:
        os.makedirs(datasets_dir, exist_ok=True)
    except Exception as e:
        print(f"[ERROR] Failed to create datasets directory: {e}")
        datasets_dir = os.path.join(db.get_app_data_dir(), "datasets")
        os.makedirs(datasets_dir, exist_ok=True)

    safe_filename = os.path.basename(file.filename or "")
    if not safe_filename:
        raise HTTPException(status_code=400, detail="Uploaded file must have a valid filename.")

    file_path = os.path.join(datasets_dir, safe_filename)
    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to write file: {str(e)}")

    new_ds = rag_service.save_uploaded_dataset(db.DATABASE_FILE, datasets_dir, safe_filename, file_path)
    return {"status": "SUCCESS", "dataset": new_ds}


@router.post("/api/datasets/validate")
async def validate_dataset(req: ValidateDatasetRequest):
    try:
        updated = await rag_service.validate_and_index_dataset(
            db.DATABASE_FILE,
            req.dataset_id,
            ollama_host=req.local_host or "http://127.0.0.1:11434",
        )
        return {"status": updated["status"], "dataset": updated}
    except KeyError:
        raise HTTPException(status_code=404, detail="Dataset not found")


@router.get("/api/datasets/{dataset_id}/vectors")
async def get_dataset_vectors(dataset_id: str):
    try:
        return rag_service.get_dataset_preview(db.DATABASE_FILE, dataset_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Dataset not found")


@router.get("/api/datasets/{dataset_id}/search")
async def search_dataset(dataset_id: str, q: str, top_k: int = 4):
    hits = await rag_service.retrieve_relevant_chunks(db.DATABASE_FILE, [dataset_id], q, top_k=top_k)
    return {"results": hits}


@router.delete("/api/datasets/{dataset_id}")
async def remove_dataset(dataset_id: str):
    if not rag_service.delete_dataset(db.DATABASE_FILE, dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found")
    return {"status": "SUCCESS"}
