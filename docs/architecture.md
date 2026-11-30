# Bifrost — Architecture & Data Flow

## High-Level Architecture

Bifrost runs as a three-process desktop architecture at runtime:

```text
+---------------------------------------------------------------+
| Electron Main Process (main.js)                               |
| - Creates BrowserWindow (1200x800, maximized)                 |
| - Manages System Tray & Close Behavior (settings.json)        |
| - Attempts `ollama serve` with OLLAMA_ORIGINS="*"             |
| - Spawns & supervises Python backend on 127.0.0.1:8000        |
+-------------------------------+-------------------------------+
                                |
          IPC (settings, dir)   |   HTTP / SSE (localhost:8000)
                                v
+---------------------------------------------------------------+
| React Renderer (frontend/src/App.jsx)                         |
| - Views: chat, settings, multi-agent, model-setup,            |
|          train, datasets, docker                              |
| - Direct fetch() calls to http://localhost:8000/api/*         |
| - Electron IPC via window.require('electron')                 |
+-------------------------------+-------------------------------+
                                |
                                v
+---------------------------------------------------------------+
| FastAPI Backend (backend/main.py)                             |
| - Streams chat completions via httpx.AsyncClient              |
| - Auto-detects Ollama (11434), LM Studio (1234), GPT4All (4891)
| - Imports .gguf models via `ollama create` subprocess         |
| - Persists configs, settings, and chats in SQLite             |
+-------------------------------+-------------------------------+
                                |
                                v
+---------------------------------------------------------------+
| Storage & External Engines                                    |
| - SQLite: <AppData>/Bifrost/bifrost.db (or BIFROST_DATA_PATH) |
| - Electron prefs: <userData>/settings.json                    |
| - Local LLM runners / Cloud APIs (OpenAI, Gemini, Custom)     |
+---------------------------------------------------------------+
```

---

## Process Lifecycle (`main.js`)

1. **App Ready (`app.whenReady`):**
   - Calls `createTray()` using `build/icon.png`.
   - Calls `startBackend()` and awaits TCP connect readiness on `127.0.0.1:8000` (polling every 500ms).
   - Calls `createWindow()`:
     - Dev (`!app.isPackaged`): loads `http://localhost:5173` and opens DevTools.
     - Prod (`app.isPackaged`): loads `frontend/dist/index.html`.
2. **Backend Supervision:**
   - **Dev command:** `.venv/Scripts/python.exe` (Windows) or `.venv/bin/python` (Unix) running `backend/main.py` (falls back to `python`).
   - **Prod command:** `process.resourcesPath/backend-dist/bifrost-backend(.exe)` compiled via PyInstaller (`--onefile`).
   - **Crash protection:** Tracks restart timestamps in a 10-second sliding window. If the backend exits 5 times within 10 seconds, auto-restart halts and displays a fatal error dialog. Otherwise restarts after 2 seconds.
   - **Ollama autostart:** Fires `exec('ollama serve', { windowsHide: true, env: { ...process.env, OLLAMA_ORIGINS: "*" } })` on backend start and restart.
3. **Teardown (`app.on('quit')`):**
   - Windows: executes `taskkill /pid <pid> /f /t` via `spawnSync`.
   - macOS/Linux: calls `backendProcess.kill()`.

---

## Chat & Multi-Agent Request Flow

When the user submits a message in `App.jsx` (`handleSendMessage`):

1. **Target Model Resolution (Priority Order):**
   1. **`@mentions` in prompt:** Regex `/@([a-zA-Z0-9_.:-]+)/g` matched against friendly aliases (`getModelFriendlyName` -> `gemini`, `gpt`, `llama`, `claude`, `mistral`, `phi`, `deepseek`, `gemma`, or first token of model ID) or raw model ID/name.
   2. **Multi-Agent Responders (`selectedParallelModels`):** If no `@mentions` are found and parallel responders are configured, iterates through all selected visible models.
   3. **Single Model Fallback:** Uses `selectedModel` dropdown (or the first visible model).
2. **Message Construction:**
   - Text attachments are appended inline as `[FILE: <name>]\n<content>`.
   - Image attachments are added as `{ type: "image_url", image_url: { url: dataUrl } }`.
3. **Sequential Coordinator Loop:**
   - For each target model in `targetModels`, appends an empty assistant message to `currentHistory`, syncs to `/api/chats/{id}/messages`, and `POST`s to `http://localhost:8000/api/chat`.
   - Each model receives the updated `currentHistory` up to that point (`currentHistory.slice(0, aiIndex)`), allowing later models in a multi-agent turn to see earlier models' responses.
   - System prompt resolution: `(modelPersonalities[model.id] || systemPrompt || "")`, prefixed with `Active Directory: <activeDir>` in the frontend and augmented with `generate_file_tree(CURRENT_WORKDIR)` in the backend.
4. **Provider Dispatch (`backend/main.py`):**
   - `nexus-mock` -> `stream_bifrost_simulator`
   - `gemini` -> `stream_cloud_api(..., "https://generativelanguage.googleapis.com/v1beta/openai")`
   - `openai` -> `stream_cloud_api(..., "https://api.openai.com/v1")`
   - `ollama` -> `stream_local_ollama` (converts `data:image` URLs into Ollama's `images: [base64]` array)
   - `custom` -> `stream_cloud_api(..., custom_url)`
5. **Streaming & Error Handling:**
   - Backend emits SSE frames: `data: {"content": "...", "usage_increment": N}` or `data: {"error": {...}}`.
   - `map_error_to_friendly` maps HTTP status codes and error text into categories (`authentication`, `rate_limit`, `context_limit`, `timeout`, `connection`, `not_found`, `bad_request`, `unknown`), which `parseTerminalText` renders as styled alert cards with shortcut buttons.

---

## Persistence Schema (`bifrost.db`)

Initialized on FastAPI startup (`init_db()` in `backend/main.py`). Database location resolves via:
1. `BIFROST_DATA_PATH` environment variable (injected from Electron `settings.json` `dataPath`), or
2. OS default:
   - Windows: `%APPDATA%\Bifrost\bifrost.db`
   - macOS: `~/Library/Application Support/Bifrost/bifrost.db`
   - Linux: `$XDG_DATA_HOME/Bifrost/bifrost.db` (fallback `~/.local/share/Bifrost/bifrost.db`)

### Tables

- **`api_configs`**
  - `id` (`TEXT PRIMARY KEY`)
  - `name` (`TEXT NOT NULL`)
  - `provider` (`TEXT NOT NULL`: `ollama` | `openai` | `gemini` | `custom`)
  - `baseUrl` (`TEXT`)
  - `apiKey` (`TEXT`)
  - `enabled` (`INTEGER DEFAULT 0`)
  - *Defaults seeded on empty DB:* `ollama_local` (enabled), `openai_cloud` (disabled), `gemini_cloud` (disabled).

- **`general_settings`**
  - `key` (`TEXT PRIMARY KEY`)
  - `value` (`TEXT`)
  - *Keys stored:* `temperature`, `max_tokens`, `system_prompt`, `respond_all`, `selected_model`, `model_personalities` (JSON string), `visible_models` (JSON string), `selected_parallel_models` (JSON string).

- **`chats`**
  - `id` (`TEXT PRIMARY KEY`)
  - `name` (`TEXT NOT NULL`)
  - `timestamp` (`REAL`)
  - `filesIndexed` (`INTEGER DEFAULT 0`)
  - `contextLines` (`INTEGER DEFAULT 0`)
  - `tokenUsage` (`INTEGER DEFAULT 0`)
  - `bufferLimitMb` (`INTEGER DEFAULT 100`)
  - `messages` (`TEXT DEFAULT '[]'` — JSON-serialized message array)
  - *Default seeded on empty DB:* `w_default` (`Default Workspace`).
