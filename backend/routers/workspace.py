import os
import sqlite3
from typing import Optional

from fastapi import APIRouter, HTTPException

import db
from schemas import DirectoryRequest
from services import llm as llm_service

router = APIRouter()


@router.get("/api/workspace/pick-directory")
async def pick_directory():
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        folder_path = filedialog.askdirectory()
        root.destroy()
        return {"directory": folder_path or None}
    except Exception as e:
        return {"error": str(e)}


@router.get("/api/workspace/directory")
async def get_working_directory(chat_id: Optional[str] = None):
    return {"directory": llm_service.resolve_workdir(chat_id)}


@router.post("/api/workspace/directory")
async def set_working_directory(req: DirectoryRequest):
    target_path = os.path.abspath(req.path)
    if not (os.path.exists(target_path) and os.path.isdir(target_path)):
        raise HTTPException(status_code=400, detail="Target path is not a valid directory or does not exist.")

    llm_service.CURRENT_WORKDIR = target_path
    if req.chat_id and os.path.exists(db.DATABASE_FILE):
        try:
            conn = sqlite3.connect(db.DATABASE_FILE)
            cur = conn.cursor()
            cur.execute("UPDATE chats SET workingDirectory = ? WHERE id = ?", (target_path, req.chat_id))
            conn.commit()
            conn.close()
        except Exception as e:
            print(f"[WARNING] Failed to persist workspace directory for chat {req.chat_id}: {e}")

    try:
        files_count = len([f for f in os.listdir(target_path) if os.path.isfile(os.path.join(target_path, f))])
    except Exception as e:
        print(f"[WARNING] Failed to list directory files: {e}")
        files_count = 0

    return {"status": "SUCCESS", "directory": target_path, "files_count": files_count}
