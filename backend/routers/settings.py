import sqlite3
from typing import Dict, List

from fastapi import APIRouter, HTTPException

import db
from schemas import ApiConfigSchema

router = APIRouter()


@router.get("/api/settings")
async def get_settings():
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()

    cursor.execute("SELECT id, name, provider, baseUrl, apiKey, enabled FROM api_configs")
    configs = [
        {
            "id": row[0],
            "name": row[1],
            "provider": row[2],
            "baseUrl": row[3] or "",
            "apiKey": row[4] or "",
            "enabled": bool(row[5]),
        }
        for row in cursor.fetchall()
    ]

    cursor.execute("SELECT key, value FROM general_settings")
    settings = {}
    for row in cursor.fetchall():
        val = row[1]
        if val == "true":
            settings[row[0]] = True
        elif val == "false":
            settings[row[0]] = False
        else:
            try:
                settings[row[0]] = float(val) if "." in val else int(val)
            except ValueError:
                settings[row[0]] = val

    conn.close()
    return {"api_configs": configs, "general_settings": settings}


@router.post("/api/settings/configs")
async def save_api_configs(configs: List[ApiConfigSchema]):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        for c in configs:
            cursor.execute(
                """
                INSERT INTO api_configs (id, name, provider, baseUrl, apiKey, enabled)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name,
                    provider=excluded.provider,
                    baseUrl=excluded.baseUrl,
                    apiKey=excluded.apiKey,
                    enabled=excluded.enabled
                """,
                (c.id, c.name, c.provider, c.baseUrl, c.apiKey, int(c.enabled)),
            )
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}


@router.put("/api/settings/configs/{config_id}")
async def update_api_config(config_id: str, c: ApiConfigSchema):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO api_configs (id, name, provider, baseUrl, apiKey, enabled)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name=excluded.name,
                provider=excluded.provider,
                baseUrl=excluded.baseUrl,
                apiKey=excluded.apiKey,
                enabled=excluded.enabled
            """,
            (config_id, c.name, c.provider, c.baseUrl, c.apiKey, int(c.enabled)),
        )
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}


@router.delete("/api/settings/configs/{config_id}")
async def delete_api_config(config_id: str):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM api_configs WHERE id = ?", (config_id,))
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}


@router.post("/api/settings/general")
async def save_general_settings(settings: Dict[str, str]):
    conn = sqlite3.connect(db.DATABASE_FILE)
    cursor = conn.cursor()
    try:
        for k, v in settings.items():
            val_str = str(v).lower() if isinstance(v, bool) else str(v)
            cursor.execute(
                """
                INSERT INTO general_settings (key, value)
                VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value
                """,
                (k, val_str),
            )
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()
    return {"status": "SUCCESS"}
