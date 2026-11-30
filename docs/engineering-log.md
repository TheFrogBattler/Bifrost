# Bifrost — Engineering Log & Audit

## 2026-11-30 — Initial Codebase Audit

### Summary Assessment
Bifrost has a working cross-platform desktop foundation (Electron + React + FastAPI + PyInstaller + GitHub Actions CI/CD) and functional multi-model chat/discovery features. However, the codebase has grown into two large monolith files (`frontend/src/App.jsx` at 2,476 lines; `backend/main.py` at 1,311 lines), contains several mocked subsystems alongside real ones, and has a handful of reliability, security, and repository hygiene issues that should be addressed before expanding scope.

---

### Observed Issues & Technical Debt

#### 1. Reliability & Bugs
- **SSE Chunk Splitting (`frontend/src/App.jsx:1072-1113`):** `handleSendMessage` calls `decoder.decode(value)` without `{ stream: true }` and splits directly on `\n` without retaining an incomplete trailing line buffer across chunks. A `data: {...}` payload split across two network reads will fail `JSON.parse` and be silently dropped.
- **Un-debounced Settings Sync (`frontend/src/App.jsx:217-257`):** `useEffect` hooks issue `POST /api/settings/configs` and `POST /api/settings/general` on every keystroke/slider tick without debouncing.
- **Global Working Directory (`backend/main.py:174, 229-247`):** `CURRENT_WORKDIR` is stored as a single in-memory global string instead of per-workspace in SQLite, so it resets on restart and applies across all workspaces.
- **Hardcoded Port `8000` (`main.js:187`, `frontend/src/App.jsx`, `backend/main.py:1311`):** Both Electron's readiness check and all frontend `fetch()` URLs hardcode port `8000`. Any port conflict prevents startup.
- **Simulated Subsystems:** Fine-tuning (`/api/training/start`), dataset validation/vectors (`/api/datasets/validate`, `/vectors`), and service management (`/api/docker/status`, `/toggle`) are simulated in memory and reset on backend restart.

#### 2. Security
- **Electron Renderer Exposure (`main.js:199-202`):** `BrowserWindow` uses `nodeIntegration: true` and `contextIsolation: false`, allowing full Node.js access from the renderer context. Should migrate to a dedicated `preload.js` with `contextBridge` (`contextIsolation: true`, `nodeIntegration: false`).
- **Path Traversal in Upload (`backend/main.py:638`):** `upload_dataset` constructs `os.path.join(datasets_dir, file.filename)` without sanitizing `file.filename` via `os.path.basename()`.
- **Plaintext API Key Storage:** Provider `apiKey` values are stored in plaintext in SQLite (`api_configs`) and transmitted in request bodies from frontend to backend.
- **Permissive CORS (`backend/main.py:31-37`):** `allow_origins=["*"]` on `127.0.0.1:8000` allows any local webpage to call the backend API.

#### 3. Maintainability & Repo Hygiene
- **Monolithic Files:**
  - `frontend/src/App.jsx` (2,476 lines) combines API calls, state management, chat streaming, error parsing, and 7 distinct views.
  - `backend/main.py` (1,311 lines) combines DB initialization/migrations, `tkinter` UI dialogs, LLM HTTP clients, mock training/services, and all API routes.
- **Chat Rendering (`frontend/src/App.jsx:894-902`):** `parseTerminalText` only strips ```` ``` ```` fences and renders `**bold**` spans; there is no full Markdown or syntax-highlighted code block support.
- **Tracked Build / Runtime Artifacts & Placeholders:**
  - `.gitignore` only ignores `node_modules`, `dist/`, and `release/`. Runtime/build artifacts exist in the tree (`backend/bifrost.db`, `backend/debug.log`, `backend/error.txt`, `backend/trace.log`, `backend/build/`, `docs/.vitepress/cache/`, `backend/e096d3fa-c9e3-4594-bf84-e7188ff85b65.png`).
  - `docs/index.md` contains placeholder links (`SOMETHINGSOMETHINGAI`, `/your-app-screenshot.png`) and `package.json` contains placeholder author metadata (`FROGGY <froggy@example.com>`).
  - `tkinter` is imported in `backend/main.py` for `/api/workspace/pick-directory`, adding a GUI toolkit dependency to a headless FastAPI process when Electron already handles `select-directory` via IPC.

---

### Recommended Roadmap (Build Up In Place)

1. **Hygiene & Scope Alignment**
   - Expand `.gitignore` for Python/PyInstaller/VitePress/log/SQLite artifacts and remove tracked runtime files.
   - Decide on stubbed views (`Train`, `Datasets`, `Services`): either hide/mark as experimental or replace with real implementations.
   - Clean up placeholder metadata in `package.json` and `docs/index.md`.
2. **Core Reliability & Security Fixes**
   - Add line-buffered SSE parsing (`TextDecoder` with `{ stream: true }`) and debounced settings persistence in `App.jsx`.
   - Add `os.path.basename()` sanitization on dataset uploads and restrict CORS origins.
   - Introduce `preload.js` with `contextBridge` and disable `nodeIntegration`.
   - Dynamically allocate or configure the backend port rather than hardcoding `8000`.
3. **Incremental Refactoring**
   - Split `backend/main.py` into `db.py`, `services/` (LLM clients, error mapping), and `routers/` (`chat`, `models`, `chats`, `settings`, `workspace`).
   - Migrate `frontend/src/App.jsx` toward TypeScript and split into `api/`, `components/`, and per-view modules.
4. **High-Value Feature Upgrades**
   - Replace `parseTerminalText` with proper Markdown + code syntax highlighting + copy-code actions.
   - Persist `working_directory` per workspace in SQLite (`chats` table).
   - Optionally replace mocked `Datasets` vectors with real local RAG (file chunking + Ollama embeddings + SQLite/vector search).
