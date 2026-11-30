from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from schemas import ChatRequest
from services import llm as llm_service

router = APIRouter()


@router.post("/api/chat")
async def chat_endpoint(req: ChatRequest):
    if req.provider == "nexus-mock":
        return StreamingResponse(llm_service.stream_bifrost_simulator(req), media_type="text/event-stream")
    if req.provider == "gemini":
        return StreamingResponse(
            llm_service.stream_cloud_api(req, "https://generativelanguage.googleapis.com/v1beta/openai"),
            media_type="text/event-stream",
        )
    if req.provider == "openai":
        return StreamingResponse(
            llm_service.stream_cloud_api(req, "https://api.openai.com/v1"),
            media_type="text/event-stream",
        )
    if req.provider == "ollama":
        return StreamingResponse(llm_service.stream_local_ollama(req), media_type="text/event-stream")
    if req.provider == "custom" and req.custom_url:
        return StreamingResponse(
            llm_service.stream_cloud_api(req, req.custom_url.rstrip("/")),
            media_type="text/event-stream",
        )
    raise HTTPException(status_code=400, detail="Invalid target engine route.")
