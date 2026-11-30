import os
import platform
import sqlite3
import time


def get_app_data_dir() -> str:
    custom_path = os.environ.get("BIFROST_DATA_PATH")
    if custom_path:
        os.makedirs(custom_path, exist_ok=True)
        return custom_path

    app_name = "Bifrost"
    if platform.system() == "Windows":
        base_path = os.environ.get("APPDATA", os.path.expanduser("~"))
    elif platform.system() == "Darwin":
        base_path = os.path.expanduser("~/Library/Application Support")
    else:
        base_path = os.environ.get("XDG_DATA_HOME", os.path.expanduser("~/.local/share"))

    app_dir = os.path.join(base_path, app_name)
    os.makedirs(app_dir, exist_ok=True)
    return app_dir


def get_db_file() -> str:
    return os.path.join(get_app_data_dir(), "bifrost.db")


DATABASE_FILE = get_db_file()


def init_db(db_file: str | None = None) -> None:
    target_db = db_file or get_db_file()
    print(f"[INFO] Initializing SQLite database at: {target_db}")
    conn = sqlite3.connect(target_db)
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS api_configs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL,
        baseUrl TEXT,
        apiKey TEXT,
        enabled INTEGER DEFAULT 0
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS general_settings (
        key TEXT PRIMARY KEY,
        value TEXT
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        timestamp REAL,
        filesIndexed INTEGER DEFAULT 0,
        contextLines INTEGER DEFAULT 0,
        tokenUsage INTEGER DEFAULT 0,
        bufferLimitMb INTEGER DEFAULT 100,
        workingDirectory TEXT DEFAULT '',
        messages TEXT DEFAULT '[]'
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS datasets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        filePath TEXT NOT NULL,
        fileType TEXT,
        size TEXT,
        sizeBytes INTEGER,
        rows INTEGER,
        chunksCount INTEGER DEFAULT 0,
        embeddingModel TEXT DEFAULT '',
        status TEXT DEFAULT 'PARSED',
        validationReport TEXT DEFAULT '{}',
        createdAt REAL
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS dataset_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        datasetId TEXT NOT NULL,
        chunkIndex INTEGER NOT NULL,
        content TEXT NOT NULL,
        embedding TEXT DEFAULT '',
        tokensEst INTEGER DEFAULT 0
    )
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS training_jobs (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        model TEXT NOT NULL,
        baseModel TEXT NOT NULL,
        datasetId TEXT NOT NULL,
        epochs INTEGER,
        learningRate REAL,
        progress INTEGER DEFAULT 0,
        status TEXT DEFAULT 'PENDING',
        loss TEXT DEFAULT '-',
        epoch TEXT DEFAULT '0/0',
        logs TEXT DEFAULT '[]',
        lossHistory TEXT DEFAULT '[]',
        outputModel TEXT DEFAULT '',
        error TEXT DEFAULT '',
        createdAt REAL
    )
    """)

    for migration in (
        "ALTER TABLE chats ADD COLUMN bufferLimitMb INTEGER DEFAULT 100",
        "ALTER TABLE chats ADD COLUMN workingDirectory TEXT DEFAULT ''",
    ):
        try:
            cursor.execute(migration)
        except sqlite3.OperationalError:
            pass

    cursor.execute("SELECT COUNT(*) FROM api_configs")
    if cursor.fetchone()[0] == 0:
        defaults = [
            ('ollama_local', 'Ollama (Local)', 'ollama', 'http://localhost:11434', '', 1),
            ('openai_cloud', 'OpenAI (Cloud)', 'openai', 'https://api.openai.com/v1', '', 0),
            ('gemini_cloud', 'Google Gemini (Cloud)', 'gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', '', 0),
        ]
        cursor.executemany(
            """
            INSERT INTO api_configs (id, name, provider, baseUrl, apiKey, enabled)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            defaults,
        )

    cursor.execute("SELECT COUNT(*) FROM general_settings")
    if cursor.fetchone()[0] == 0:
        default_settings = [
            ('temperature', '0.7'),
            ('max_tokens', '4096'),
            ('system_prompt', ''),
            ('selected_model', ''),
        ]
        cursor.executemany(
            """
            INSERT INTO general_settings (key, value)
            VALUES (?, ?)
            """,
            default_settings,
        )

    cursor.execute("SELECT COUNT(*) FROM chats")
    if cursor.fetchone()[0] == 0:
        cursor.execute(
            """
            INSERT INTO chats (id, name, timestamp, filesIndexed, contextLines, tokenUsage, bufferLimitMb, workingDirectory, messages)
            VALUES ('w_default', 'Default Workspace', ?, 0, 0, 0, 100, '', '[]')
            """,
            (time.time(),),
        )

    conn.commit()
    conn.close()
