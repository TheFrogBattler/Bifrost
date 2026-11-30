import json
import sqlite3
import time

from fastapi import APIRouter, HTTPException

import db
from schemas import ChatRenameSchema, ChatSessionSchema, MessagesUpdateSchema

router = APIRouter()


@router.get("/api/chats")
async def get_chats():
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, name, timestamp, filesIndexed, contextLines, tokenUsage, bufferLimitMb, workingDirectory, messages
        FROM chats
        ORDER BY timestamp DESC
        """
    )
    chats = []
    for row in cursor.fetchall():
        chats.append(
            {
                "id": row[0],
                "name": row[1],
                "timestamp": row[2],
                "filesIndexed": row[3],
                "contextLines": row[4],
                "tokenUsage": row[5],
                "bufferLimitMb": row[6],
                "workingDirectory": row[7] or "",
                "messages": json.loads(row[8] or "[]"),
            }
        )
    conn.close()
    return chats


@router.post("/api/chats")
async def create_chat_session(chat: ChatSessionSchema):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO chats (id, name, timestamp, filesIndexed, contextLines, tokenUsage, bufferLimitMb, workingDirectory, messages)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name=excluded.name,
                filesIndexed=excluded.filesIndexed,
                contextLines=excluded.contextLines,
                tokenUsage=excluded.tokenUsage,
                bufferLimitMb=excluded.bufferLimitMb,
                workingDirectory=excluded.workingDirectory,
                messages=excluded.messages
            """,
            (
                chat.id,
                chat.name,
                time.time(),
                chat.filesIndexed,
                chat.contextLines,
                chat.tokenUsage,
                chat.bufferLimitMb,
                chat.workingDirectory or "",
                json.dumps(chat.messages),
            ),
        )
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}


@router.post("/api/chats/{chat_id}/messages")
async def update_chat_messages(chat_id: str, req: MessagesUpdateSchema):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT filesIndexed, contextLines, tokenUsage, bufferLimitMb, workingDirectory FROM chats WHERE id = ?",
            (chat_id,),
        )
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Chat session not found")

        files_idx = req.filesIndexed if req.filesIndexed is not None else row[0]
        context_lines = req.contextLines if req.contextLines is not None else row[1]
        token_usage = req.tokenUsage if req.tokenUsage is not None else row[2]
        buffer_limit_mb = req.bufferLimitMb if req.bufferLimitMb is not None else row[3]
        workdir = req.workingDirectory if req.workingDirectory is not None else (row[4] or "")

        cursor.execute(
            """
            UPDATE chats
            SET messages = ?, filesIndexed = ?, contextLines = ?, tokenUsage = ?, bufferLimitMb = ?, workingDirectory = ?, timestamp = ?
            WHERE id = ?
            """,
            (json.dumps(req.messages), files_idx, context_lines, token_usage, buffer_limit_mb, workdir, time.time(), chat_id),
        )
        conn.commit()
    except HTTPException:
        raise
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}


@router.patch("/api/chats/{chat_id}")
async def rename_chat_session(chat_id: str, req: ChatRenameSchema):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM chats WHERE id = ?", (chat_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Chat session not found")
        cursor.execute("UPDATE chats SET name = ? WHERE id = ?", (req.name, chat_id))
        conn.commit()
    except HTTPException:
        raise
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}


@router.delete("/api/chats/{chat_id}")
async def delete_chat_session(chat_id: str):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}
