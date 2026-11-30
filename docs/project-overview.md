# Bifrost — Project Overview

**Version:** `1.0.0`
**Repository:** `Bifrost` (`com.bifrost.app`)
**Snapshot Date:** 2026-11-30

Bifrost is a cross-platform desktop multi-model AI interface built with **Electron**, **React (Vite)**, and a **Python FastAPI** backend packaged via **PyInstaller**. It provides a retro-terminal-styled workspace to chat with local LLM runners and cloud AI providers, manage multi-model routing (`@mentions` and sequential multi-agent replies), import standalone `.gguf` weights into Ollama, and persist workspaces and settings in SQLite.

---

## Tech Stack

| Layer | Technology | Entry Point / Config |
| --- | --- | --- |
| Desktop Shell | Electron `^29.4.6`, `electron-builder` `^24.9.1` | `main.js`, `package.json` |
| Frontend UI | React `^19.2.6`, Vite `^8.0.12` | `frontend/src/App.jsx`, `frontend/package.json` |
| Backend Engine | Python 3.10+, FastAPI `0.111.0`, Uvicorn `0.30.1`, `httpx` `0.27.0` | `backend/main.py`, `backend/requirements.txt` |
| Local Database | SQLite (`sqlite3`) | `bifrost.db` in OS app data dir |
| Docs Site | VitePress `^1.6.4` | `docs/.vitepress/config.mjs` |
| CI/CD | GitHub Actions (`windows-latest`, `macos-latest`, `ubuntu-latest`) | `.github/workflows/release.yml` |

---

## Repository Structure

```text
bifrost/
├── main.js                  # Electron main process (tray, window, Python backend & Ollama spawn)
├── package.json             # Root scripts & electron-builder config
├── install.ps1              # Windows dev setup script (.venv + frontend build + start.bat)
├── install.sh               # Unix dev setup script (.venv + frontend build + start.sh)
├── start.bat                # Windows unified dev launcher (backend + Vite dev server)
├── crop_icon.py             # Icon utility script
├── README.md                # Project README
├── .github/workflows/
│   └── release.yml          # Multi-OS PyInstaller + Electron Builder release workflow
├── backend/
│   ├── main.py              # Monolithic FastAPI server (1,311 lines)
│   ├── requirements.txt     # Pinned Python dependencies
│   ├── bifrost-backend.spec # PyInstaller spec file
│   └── ...                  # Local build/log/db artifacts currently present in repo
├── frontend/
│   ├── package.json         # React + Vite + ESLint dependencies
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx          # Monolithic React application (2,476 lines)
│       ├── App.css
│       └── index.css
├── docs/
│   ├── .vitepress/config.mjs
│   ├── index.md             # VitePress home (currently contains placeholder links)
│   └── ...                  # Project documentation & engineering logs
└── build/
    ├── icon.png / icon.ico
    ├── demo.mp4
    └── thumbnail.png
```

---

## Feature Implementation Status

### Implemented & Functional
- **Unified Streaming Chat (`/api/chat`):** Server-Sent Events (SSE) streaming across:
  - **Ollama** (local `/api/chat`, including base64 image attachments)
  - **OpenAI** (`https://api.openai.com/v1/chat/completions`)
  - **Google Gemini** (via OpenAI-compatible endpoint `https://generativelanguage.googleapis.com/v1beta/openai`)
  - **Custom OpenAI-compatible endpoints**
  - **Mock Simulator (`nexus-mock`)** for offline testing
- **Multi-Model Routing & Personas:**
  - `@mention` autocomplete and targeted routing in chat
  - Sequential multi-agent responses (`selectedParallelModels`)
  - Per-model custom system prompts (`modelPersonalities`)
  - Model visibility toggles (`visibleModels`)
- **Model Discovery & Local Setup:**
  - Dynamic model fetching from enabled providers (`/api/fetch-models`)
  - Concurrent loopback scan for **Ollama** (`11434`), **LM Studio** (`1234`), and **GPT4All** (`4891`) via `/api/models/autodetect`
  - Standalone `.gguf` model registration into Ollama (`ollama create` via temporary Modelfile in `/api/models/import`)
- **Workspaces & Persistence (SQLite):**
  - Multi-workspace creation, renaming, deletion, and log export (`.log` download)
  - Persistent API configurations, general settings, and message histories
  - Working directory selection with shallow directory tree injection (`generate_file_tree`, `max_depth=2`, `max_items=50`) into the system prompt
  - Context buffer accounting (byte-based tracker and removable `[SYS_INDEXER]` file entries)
- **Desktop Integration:**
  - System tray with show/quit menu
  - Configurable window-close behavior (`ask`, `background`, `quit`)
  - Configurable custom `BIFROST_DATA_PATH` for `bifrost.db`
  - Friendly error categorization (`map_error_to_friendly`) rendered as actionable alert cards in the UI

### Simulated / Stubbed Features
- **Model Fine-Tuning (`/api/training/start`):** Runs an `asyncio.sleep(1.0)` loop that generates a synthetic exponential loss decay curve (`1.5 * math.exp(-0.35 * (step / 3.0))`) in memory (`TRAINING_JOBS`). No actual model weights are modified.
- **Dataset Validation & Vector Inspection:**
  - `/api/datasets/upload` writes uploaded files to `<CURRENT_WORKDIR>/datasets` (or `./datasets`), but stores metadata only in an in-memory list (`DATASETS_DB`).
  - `/api/datasets/validate` sleeps 2 seconds and flips status to `"VALIDATED"`.
  - `/api/datasets/{dataset_id}/vectors` returns hardcoded sample vector lines based on filename keywords (`json`, `core`, or default CSV).
- **System Services / Docker (`/api/docker/status`, `/api/docker/toggle`):** Uses a static in-memory list (`SYSTEM_SERVICES`) of 3 mock containers (`ollama-service`, `vector-database`, `inference-server`) with randomized CPU percentages.

---

## Development & Packaging Commands

### Dev Setup
- **Windows:** Run `./install.ps1`, then `./start.bat` (starts backend on `127.0.0.1:8000` and Vite on `localhost:5173`).
- **macOS / Linux:** Run `./install.sh`, then `./start.sh`.
- **Electron Dev Mode:** From root, run `npm start` (spawns `backend/main.py` using `.venv` if present and loads `http://localhost:5173`).

### Production Packaging (from root `package.json`)
- **Windows (NSIS + ZIP):** `npm run package:win`
- **macOS (DMG + ZIP):** `npm run package:mac`
- **Linux (AppImage + deb):** `npm run package:linux`

CI builds trigger automatically on git tags matching `v*.*.*` via `.github/workflows/release.yml`.
