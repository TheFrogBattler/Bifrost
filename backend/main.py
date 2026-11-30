import asyncio
import multiprocessing
import os
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

if sys.stdout is None:
    sys.stdout = open(os.devnull, "w")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w")
if sys.stdin is None:
    sys.stdin = open(os.devnull, "r")

import db  # noqa: E402
from errors import register_exception_handlers  # noqa: E402
from routers import chat, chats, datasets, models, services, settings, training, workspace  # noqa: E402
from schemas import Capabilities, ChatRequest, Message  # noqa: E402
from services import llm as llm_service  # noqa: E402
from services.llm import (  # noqa: E402
    build_system_prompt,
    build_system_prompt_with_rag,
    extract_last_message_text,
)

# Re-exported symbols for compatibility with scripts/tests
DATABASE_FILE = db.DATABASE_FILE


def sync_db_file(path: str) -> None:
    db.DATABASE_FILE = path


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db(db.DATABASE_FILE)
    yield


app = FastAPI(title="Bifrost API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["null", "file://"],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

for r in (
    workspace.router,
    chat.router,
    models.router,
    datasets.router,
    training.router,
    services.router,
    settings.router,
    chats.router,
):
    app.include_router(r)

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

if __name__ == "__main__":
    multiprocessing.freeze_support()
    port = int(os.environ.get("BIFROST_PORT", "8000"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_config=None)
