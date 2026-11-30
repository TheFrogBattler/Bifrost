from fastapi import APIRouter, HTTPException

from services import monitor as monitor_service

router = APIRouter()


@router.get("/api/docker/status")
async def get_docker_status():
    return await monitor_service.get_live_services_status()


@router.post("/api/docker/toggle")
async def toggle_container(container_id: str):
    try:
        return await monitor_service.toggle_service(container_id)
    except LookupError as le:
        raise HTTPException(status_code=404, detail=str(le))
    except RuntimeError as re_err:
        raise HTTPException(status_code=500, detail=str(re_err))
