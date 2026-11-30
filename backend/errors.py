from typing import Optional
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse


def map_error_to_friendly(
    status_code: int,
    error_message: str,
    provider: Optional[str] = None,
    base_url: Optional[str] = None,
) -> dict:
    err_msg_lower = (error_message or "").lower()
    is_local = True

    if base_url:
        base_url_lower = base_url.lower()
        if any(cloud in base_url_lower for cloud in ["api.openai.com", "googleapis.com", "anthropic.com"]):
            is_local = False
    elif provider in ["openai", "gemini", "anthropic"]:
        is_local = False

    if status_code == 401 or any(k in err_msg_lower for k in ["unauthorized", "api key", "auth", "invalid key", "expired"]):
        return {
            "category": "authentication",
            "title": "Authentication Failed",
            "actionable_suggestion": "Your cloud provider API key seems invalid or expired. Please update it in the Settings & API panel.",
        }
    if status_code == 429 or any(k in err_msg_lower for k in ["rate limit", "too many requests", "429", "exhausted", "quota"]):
        return {
            "category": "rate_limit",
            "title": "Rate Limit Exceeded",
            "actionable_suggestion": "The API request limit has been reached. Please wait a moment before sending another message.",
        }
    if any(k in err_msg_lower for k in ["context_length", "context length", "context limit", "max_tokens", "window full"]):
        return {
            "category": "context_limit",
            "title": "Context Window Full",
            "actionable_suggestion": "The conversation has reached its limit. Reset the workspace buffer or start a new workspace.",
        }
    if any(k in err_msg_lower for k in ["timeout", "timed out", "deadline"]):
        if is_local:
            return {
                "category": "timeout",
                "title": "Connection Timed Out",
                "actionable_suggestion": "Bifrost couldn't reach the model runner. Make sure your local engine (Ollama/LM Studio) is open and running.",
            }
        return {
            "category": "timeout",
            "title": "Cloud API Connection Failed",
            "actionable_suggestion": "Bifrost could not reach the cloud provider. Check your internet connection and API key quota.",
        }
    if any(k in err_msg_lower for k in ["connection failed", "offline", "unreachable", "refused", "server error", "503", "500", "502", "getaddrinfo"]):
        if is_local:
            return {
                "category": "connection",
                "title": "Connection Failed",
                "actionable_suggestion": "Bifrost couldn't reach the model runner. Make sure Ollama/LM Studio is running and check the configured URL.",
            }
        return {
            "category": "connection",
            "title": "Cloud API Connection Failed",
            "actionable_suggestion": "Bifrost could not reach the cloud provider. Check your internet connection and API key.",
        }
    if status_code == 404 or "not found" in err_msg_lower:
        return {
            "category": "not_found",
            "title": "Model Not Found",
            "actionable_suggestion": "The requested model could not be found. If using Ollama, pull it first with `ollama run <model_name>`.",
        }
    if status_code == 400 or any(k in err_msg_lower for k in ["bad request", "invalid", "validation"]):
        return {
            "category": "bad_request",
            "title": "Invalid Request Parameters",
            "actionable_suggestion": "The engine rejected the request. Check your temperature, max tokens, or system prompt.",
        }
    return {
        "category": "unknown",
        "title": "Service Error",
        "actionable_suggestion": f"An unexpected error occurred ({status_code}): {error_message or 'Unknown error'}",
    }


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request, exc: HTTPException):
        friendly = map_error_to_friendly(exc.status_code, str(exc.detail))
        return JSONResponse(status_code=exc.status_code, content={"error": friendly, "detail": exc.detail})

    @app.exception_handler(Exception)
    async def global_exception_handler(_request, exc: Exception):
        print(f"[CRITICAL ERROR] Unhandled exception: {str(exc)}")
        friendly = map_error_to_friendly(500, str(exc))
        return JSONResponse(status_code=500, content={"error": friendly, "detail": str(exc)})
