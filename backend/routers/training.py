from fastapi import APIRouter, HTTPException

import db
from schemas import StartTrainingRequest
from services import trainer as trainer_service

router = APIRouter()


@router.get("/api/training/capabilities")
async def get_training_capabilities(local_host: str = "http://127.0.0.1:11434"):
    return await trainer_service.get_training_capabilities(local_host)


@router.get("/api/training/jobs")
async def get_training_jobs():
    return {"jobs": trainer_service.list_training_jobs(db.DATABASE_FILE)}


@router.post("/api/training/start")
async def start_training(req: StartTrainingRequest):
    try:
        return await trainer_service.start_training_job(
            db_file=db.DATABASE_FILE,
            data_dir=db.get_app_data_dir(),
            mode=req.mode,
            base_model=req.model_base,
            dataset_id=req.dataset_id,
            epochs=req.epochs,
            learning_rate=req.learning_rate,
            output_name=req.output_name or "",
            system_prompt=req.system_prompt or "",
            temperature=req.temperature,
            ollama_host=req.local_host or "http://127.0.0.1:11434",
        )
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except RuntimeError as re_err:
        raise HTTPException(status_code=503, detail=str(re_err))


@router.post("/api/training/jobs/{job_id}/cancel")
async def cancel_training(job_id: str):
    if not trainer_service.cancel_training_job(db.DATABASE_FILE, job_id):
        raise HTTPException(status_code=404, detail="Training job not found")
    return {"status": "CANCELLED", "job_id": job_id}
