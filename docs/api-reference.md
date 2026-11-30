# Bifrost — API & IPC Reference

## Electron IPC Channels (`main.js`)

Exposed when running inside Electron (`window.require('electron').ipcRenderer`):

| Channel | Pattern | Payload / Return | Purpose |
| --- | --- | --- | --- |
| `get-settings` | `invoke` | Returns `{ closeBehavior, dataPath? }` | Reads `<userData>/settings.json` (defaults to `{ closeBehavior: 'ask' }`) |
| `save-settings` | `on` / `send` | `settings` object | Persists Electron preferences to `<userData>/settings.json` |
| `select-directory` | `invoke` | Returns `string \| null` | Opens native OS directory picker dialog |

---

## FastAPI HTTP Endpoints (`http://127.0.0.1:8000`)

All unhandled `HTTPException` and `Exception` responses are formatted by `map_error_to_friendly` into:

```json
{
  "error": {
    "category": "connection",
    "title": "Connection Failed",
    "actionable_suggestion": "..."
  }
}
```

### Chat & Models

| Method | Path | Request Body / Params | Response / Notes |
| --- | --- | --- | --- |
| `POST` | `/api/chat` | `ChatRequest` (`provider`, `model`, `messages`, `api_key?`, `temperature`, `max_tokens`, `system_prompt?`, `local_host?`, `custom_url?`) | `text/event-stream` SSE stream emitting `{"content": str, "usage_increment": int}` or `{"error": {...}}` |
| `POST` | `/api/fetch-models` | `FetchModelsRequest` (`provider`, `api_key?`, `local_host?`, `custom_url?`) | `{"models": string[]}` — queries provider model list (`/api/tags` or `/models`) |
| `GET` | `/api/models/autodetect` | — | Scans Ollama (`11434`), LM Studio (`1234`), GPT4All (`4891`) concurrently; returns `{"status": "SUCCESS", "engines": [...]}` |
| `POST` | `/api/models/import` | `ImportModelRequest` (`file_path`, `model_name`, `system_prompt?`) | Writes temp Modelfile and runs `ollama create <model_name> -f <temp_path>` |

### Workspaces & Directory Context

| Method | Path | Request Body / Params | Response / Notes |
| --- | --- | --- | --- |
| `GET` | `/api/workspace/directory` | — | Returns `{"directory": CURRENT_WORKDIR}` (in-memory global) |
| `POST` | `/api/workspace/directory` | `{"path": string}` | Validates directory, sets `CURRENT_WORKDIR`, returns `{"status": "SUCCESS", "directory": str, "files_count": int}` |
| `GET` | `/api/workspace/pick-directory` | — | Opens a `tkinter` `filedialog.askdirectory()` fallback for browser dev mode |

### Chat Sessions & Settings (SQLite)

| Method | Path | Request Body / Params | Response / Notes |
| --- | --- | --- | --- |
| `GET` | `/api/settings` | — | Returns `{"api_configs": [...], "general_settings": {...}}` |
| `POST` | `/api/settings/configs` | `ApiConfigSchema[]` | Upserts list of API provider configurations |
| `PUT` | `/api/settings/configs/{config_id}` | `ApiConfigSchema` | Upserts a single API provider configuration |
| `DELETE` | `/api/settings/configs/{config_id}` | — | Deletes API provider configuration by ID |
| `POST` | `/api/settings/general` | `Dict[str, str]` | Upserts general settings key/value pairs |
| `GET` | `/api/chats` | — | Returns all chat workspaces ordered by `timestamp DESC` |
| `POST` | `/api/chats` | `ChatSessionSchema` | Creates or updates a workspace record |
| `POST` | `/api/chats/{chat_id}/messages` | `MessagesUpdateSchema` | Updates workspace `messages` and optional `tokenUsage`, `filesIndexed`, `contextLines`, `bufferLimitMb` |
| `PATCH` | `/api/chats/{chat_id}` | `{"name": string}` | Renames a workspace |
| `DELETE` | `/api/chats/{chat_id}` | — | Deletes a workspace |

### Datasets, Training & Services *(Currently Simulated / In-Memory)*

| Method | Path | Status | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/datasets` | In-memory | Returns `DATASETS_DB` (lost on backend restart) |
| `POST` | `/api/datasets/upload` | Disk + in-memory | Saves uploaded file to `<CURRENT_WORKDIR>/datasets` (or `./datasets`), counts non-empty lines, appends to `DATASETS_DB` |
| `POST` | `/api/datasets/validate` | Simulated | Sleeps 2s asynchronously, sets dataset status to `"VALIDATED"` |
| `GET` | `/api/datasets/{dataset_id}/vectors` | Simulated | Returns hardcoded sample vector strings based on filename |
| `GET` | `/api/training/jobs` | In-memory | Returns `TRAINING_JOBS` |
| `POST` | `/api/training/start` | Simulated | Spawns async loop sleeping 1s/step with synthetic exponential loss decay |
| `GET` | `/api/docker/status` | Simulated | Returns static 3-entry `SYSTEM_SERVICES` list with randomized CPU usage |
| `POST` | `/api/docker/toggle` | Simulated | Query param `container_id`; toggles `RUNNING` / `EXITED` in memory |
