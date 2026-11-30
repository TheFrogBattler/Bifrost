from typing import Any, Dict, List, Optional
from pydantic import BaseModel


class Message(BaseModel):
    role: str
    content: Any
    model: Optional[str] = None
    provider: Optional[str] = None


class Capabilities(BaseModel):
    context: bool
    autoSave: bool
    webSearch: bool
    codeInterpreter: bool


class ChatRequest(BaseModel):
    provider: str
    model: str
    messages: List[Message]
    api_key: Optional[str] = None
    temperature: float = 0.7
    max_tokens: int = 4096
    system_prompt: Optional[str] = None
    local_host: Optional[str] = "http://localhost:11434"
    custom_url: Optional[str] = None
    capabilities: Optional[Capabilities] = None
    files_indexed: Optional[int] = 0
    context_lines: Optional[int] = 0
    dataset_ids: Optional[List[str]] = None
    chat_id: Optional[str] = None


class FetchModelsRequest(BaseModel):
    provider: str
    api_key: Optional[str] = None
    local_host: Optional[str] = None
    custom_url: Optional[str] = None


class StartTrainingRequest(BaseModel):
    model_base: str
    dataset_id: str
    epochs: int = 3
    learning_rate: float = 0.0002
    mode: str = "ollama_modelfile"
    output_name: Optional[str] = ""
    system_prompt: Optional[str] = ""
    temperature: float = 0.7
    local_host: Optional[str] = "http://127.0.0.1:11434"


class ValidateDatasetRequest(BaseModel):
    dataset_id: str
    local_host: Optional[str] = "http://127.0.0.1:11434"


class DirectoryRequest(BaseModel):
    path: str
    chat_id: Optional[str] = None


class ImportModelRequest(BaseModel):
    file_path: str
    model_name: str
    system_prompt: Optional[str] = None


class ApiConfigSchema(BaseModel):
    id: str
    name: str
    provider: str
    baseUrl: Optional[str] = ""
    apiKey: Optional[str] = ""
    enabled: bool


class ChatSessionSchema(BaseModel):
    id: str
    name: str
    filesIndexed: Optional[int] = 0
    contextLines: Optional[int] = 0
    tokenUsage: Optional[int] = 0
    bufferLimitMb: Optional[int] = 100
    workingDirectory: Optional[str] = ""
    messages: Optional[List[Dict]] = []


class MessagesUpdateSchema(BaseModel):
    messages: List[Dict]
    tokenUsage: Optional[int] = None
    filesIndexed: Optional[int] = None
    contextLines: Optional[int] = None
    bufferLimitMb: Optional[int] = None
    workingDirectory: Optional[str] = None


class ChatRenameSchema(BaseModel):
    name: str
