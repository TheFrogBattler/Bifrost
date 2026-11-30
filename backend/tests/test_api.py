import asyncio
import json
import os
import sys
import tempfile
import unittest
import warnings

from fastapi.testclient import TestClient

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import db  # noqa: E402
import main as bm  # noqa: E402
from errors import map_error_to_friendly  # noqa: E402
from services import llm as llm_service  # noqa: E402


class BifrostBackendTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["BIFROST_DATA_PATH"] = self.tmp.name
        self.db_path = os.path.join(self.tmp.name, "bifrost.db")
        db.DATABASE_FILE = self.db_path
        bm.DATABASE_FILE = self.db_path
        llm_service.CURRENT_WORKDIR = ""

    def tearDown(self):
        self.tmp.cleanup()

    def test_error_mapping(self):
        auth = map_error_to_friendly(401, "invalid api key", provider="openai")
        self.assertEqual(auth["category"], "authentication")
        rate = map_error_to_friendly(429, "rate limit exceeded", provider="gemini")
        self.assertEqual(rate["category"], "rate_limit")
        local_conn = map_error_to_friendly(503, "connection refused", provider="ollama", base_url="http://127.0.0.1:11434")
        self.assertEqual(local_conn["category"], "connection")

    def test_multimodal_chat_and_lifespan_no_deprecation(self):
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            with TestClient(bm.app) as client:
                res = client.post(
                    "/api/chat",
                    json={
                        "provider": "nexus-mock",
                        "model": "gpt-4",
                        "messages": [
                            {
                                "role": "user",
                                "content": [
                                    {"type": "text", "text": "hello"},
                                    {"type": "image_url", "image_url": {"url": "data:image/png;base64,AA=="}},
                                ],
                            }
                        ],
                    },
                )
                self.assertEqual(res.status_code, 200)
                joined = "".join(
                    json.loads(line[6:])["content"]
                    for line in res.text.splitlines()
                    if line.startswith("data: ")
                )
                self.assertIn("SYSTEM STATUS", joined)

            dep_warnings = [str(w.message) for w in caught if issubclass(w.category, DeprecationWarning)]
            self.assertEqual(dep_warnings, [])

    def test_workspace_directory_and_context_toggle(self):
        with TestClient(bm.app) as client:
            res = client.post(
                "/api/chats",
                json={"id": "w_test", "name": "Test Workspace"},
            )
            self.assertEqual(res.status_code, 200)

            dir_res = client.post(
                "/api/workspace/directory",
                json={"path": self.tmp.name, "chat_id": "w_test"},
            )
            self.assertEqual(dir_res.status_code, 200)
            self.assertEqual(dir_res.json()["directory"], os.path.abspath(self.tmp.name))

            chats = client.get("/api/chats").json()
            target = next(c for c in chats if c["id"] == "w_test")
            self.assertEqual(target["workingDirectory"], os.path.abspath(self.tmp.name))

            req_off = bm.ChatRequest(
                provider="ollama",
                model="m",
                messages=[],
                system_prompt="base",
                chat_id="w_test",
                capabilities=bm.Capabilities(context=False, autoSave=True, webSearch=False, codeInterpreter=False),
            )
            self.assertNotIn("FILE SYSTEM AWARENESS", bm.build_system_prompt(req_off))

            req_on = bm.ChatRequest(
                provider="ollama",
                model="m",
                messages=[],
                system_prompt="base",
                chat_id="w_test",
                capabilities=bm.Capabilities(context=True, autoSave=True, webSearch=False, codeInterpreter=False),
            )
            self.assertIn("FILE SYSTEM AWARENESS", bm.build_system_prompt(req_on))

    def test_datasets_rag_services_and_training(self):
        with TestClient(bm.app) as client:
            rows = [
                {"prompt": "What is Bifrost?", "response": "Bifrost is a local-first AI interface."},
                {"prompt": "Where is state stored?", "response": "State is persisted in SQLite."},
            ]
            payload = "\n".join(json.dumps(r) for r in rows).encode("utf-8")
            up = client.post("/api/datasets/upload", files={"file": ("../../evil_kb.jsonl", payload, "application/jsonl")})
            self.assertEqual(up.status_code, 200)
            ds = up.json()["dataset"]
            self.assertEqual(ds["name"], "evil_kb.jsonl")
            self.assertEqual(ds["chunksCount"], 2)

            val = client.post("/api/datasets/validate", json={"dataset_id": ds["id"]})
            self.assertEqual(val.status_code, 200)
            self.assertEqual(val.json()["dataset"]["status"], "VALIDATED")

            srch = client.get(f"/api/datasets/{ds['id']}/search?q=SQLite")
            self.assertEqual(srch.status_code, 200)
            self.assertTrue(len(srch.json()["results"]) >= 1)

            req = bm.ChatRequest(
                provider="nexus-mock",
                model="gpt-4",
                messages=[bm.Message(role="user", content="Where is state stored?")],
                dataset_ids=[ds["id"]],
            )
            rag_prompt = asyncio.run(bm.build_system_prompt_with_rag(req))
            self.assertIn("RAG KNOWLEDGE CONTEXT", rag_prompt)
            self.assertIn("SQLite", rag_prompt)

            svc = client.get("/api/docker/status")
            self.assertEqual(svc.status_code, 200)
            ids = [c["id"] for c in svc.json()["containers"]]
            self.assertIn("bifrost-backend", ids)
            self.assertIn("ollama-engine", ids)

            caps = client.get("/api/training/capabilities").json()
            self.assertIn("lora_ready", caps)
            self.assertIn("modelfile_ready", caps)
            if not caps["lora_ready"]:
                bad = client.post(
                    "/api/training/start",
                    json={
                        "mode": "lora",
                        "model_base": "TinyLlama/TinyLlama-1.1B-Chat-v1.0",
                        "dataset_id": ds["id"],
                        "epochs": 1,
                        "learning_rate": 0.0002,
                    },
                )
                self.assertEqual(bad.status_code, 400)

            self.assertEqual(client.delete(f"/api/datasets/{ds['id']}").status_code, 200)


if __name__ == "__main__":
    unittest.main()
