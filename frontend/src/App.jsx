import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Settings,
  Radar,
  RefreshCw,
  Cpu,
  Database,
  Server,
  Folder,
  FolderOpen,
  Paperclip,
  Download,
  ChevronLeft,
  ChevronRight,
  X,
  Plus,
  Zap,
  Square,
  Send,
  AlertTriangle,
  FileText,
} from 'lucide-react';
import {
  apiFetch,
  decryptApiConfigs,
  encryptApiConfigs,
  initBackendBaseUrl,
  isElectronApp,
} from './api/client';
import {
  getModelAlias,
  getModelBubbleClass,
  getModelFriendlyName,
  sanitizeHost,
} from './utils/models';
import MarkdownMessage from './components/MarkdownMessage';
import ToastContainer from './components/ToastContainer';
import ConfirmModal from './components/ConfirmModal';
import BufferManagerModal from './components/BufferManagerModal';
import PromptModal from './components/PromptModal';
import SettingsView from './views/SettingsView';
import MultiAgentView from './views/MultiAgentView';
import LocalScanView from './views/LocalScanView';
import TrainView from './views/TrainView';
import DatasetsView from './views/DatasetsView';
import ServicesView from './views/ServicesView';
import './App.css';

export default function App() {
  const [currentView, setCurrentView] = useState('chat');
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [activeRightTab, setActiveRightTab] = useState('context');

  const [visibleModels, setVisibleModels] = useState({});
  const [selectedParallelModels, setSelectedParallelModels] = useState([]);

  const [apiConfigs, setApiConfigs] = useState([
    { id: 'ollama_local', name: 'Ollama (Local)', provider: 'ollama', baseUrl: 'http://localhost:11434', apiKey: '', enabled: true },
    { id: 'openai_cloud', name: 'OpenAI (Cloud)', provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: '', enabled: false },
    { id: 'gemini_cloud', name: 'Google Gemini (Cloud)', provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: '', enabled: false },
  ]);

  const [projects, setProjects] = useState([
    { id: 'w_default', name: 'Default Workspace', filesIndexed: 0, contextLines: 0, messages: [], tokenUsage: 0, workingDirectory: '' },
  ]);
  const [activeProjectId, setActiveProjectId] = useState('w_default');
  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );
  const currentMessages = useMemo(
    () => (activeProject ? activeProject.messages : []),
    [activeProject]
  );

  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, projectId: null });
  const [promptModal, setPromptModal] = useState({ visible: false, title: '', value: '', type: '', data: null });
  const [showBufferManager, setShowBufferManager] = useState(false);

  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('');
  const visibleAvailableModels = useMemo(
    () => availableModels.filter((m) => visibleModels[m.name] !== false),
    [availableModels, visibleModels]
  );
  const effectiveSelectedModel = useMemo(() => {
    const visibleNames = visibleAvailableModels.map((m) => m.name);
    if (visibleNames.length === 0) return '';
    return visibleNames.includes(selectedModel) ? selectedModel : visibleNames[0];
  }, [visibleAvailableModels, selectedModel]);

  const [input, setInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const activeBufferLimitMb = activeProject ? (activeProject.bufferLimitMb || 100) : 100;
  const [showMentionList, setShowMentionList] = useState(false);
  const [mentionFilter, setMentionFilter] = useState('');
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);

  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(4096);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [modelPersonalities, setModelPersonalities] = useState({});
  const [multiAgentMode, setMultiAgentMode] = useState('sequential');
  const [scanlinesEnabled, setScanlinesEnabled] = useState(() => {
    const saved = localStorage.getItem('bifrost_scanlines');
    return saved === null ? true : saved === 'true';
  });

  const [toasts, setToasts] = useState([]);
  const [confirmModal, setConfirmModal] = useState({
    visible: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    onConfirm: null,
  });

  const [isInitialized, setIsInitialized] = useState(false);
  const [electronCloseBehavior, setElectronCloseBehavior] = useState('ask');
  const [electronDataPath, setElectronDataPath] = useState('');

  const [isScanning, setIsScanning] = useState(false);
  const [detectedEngines, setDetectedEngines] = useState([
    { name: 'Ollama', status: 'Not Checked', models: [], url: 'http://127.0.0.1:11434' },
    { name: 'LM Studio', status: 'Not Checked', models: [], url: 'http://127.0.0.1:1234' },
    { name: 'GPT4All', status: 'Not Checked', models: [], url: 'http://127.0.0.1:4891' },
  ]);
  const [ggufFilePath, setGgufFilePath] = useState('');
  const [ggufModelName, setGgufModelName] = useState('');
  const [ggufSystemPrompt, setGgufSystemPrompt] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  const fileInputRef = useRef(null);
  const datasetFileInputRef = useRef(null);
  const chatEndRef = useRef(null);
  const abortControllersRef = useRef([]);
  const historySlotsRef = useRef([]);

  const activeDir = activeProject?.workingDirectory || '';
  const [datasets, setDatasets] = useState([]);
  const [trainingJobs, setTrainingJobs] = useState([]);
  const [trainingCapabilities, setTrainingCapabilities] = useState(null);
  const [systemServices, setSystemServices] = useState([]);
  const [dockerStatusInfo, setDockerStatusInfo] = useState({ available: false, error: null });
  const [isUploadingDataset, setIsUploadingDataset] = useState(false);
  const [activeRagDatasetIds, setActiveRagDatasetIds] = useState([]);

  const [trainConfig, setTrainConfig] = useState({
    mode: 'ollama_modelfile',
    model_base: 'llama3.2',
    output_name: '',
    system_prompt: '',
    dataset_id: '',
    epochs: 3,
    lr: 0.0002,
  });
  const [toggles, setToggles] = useState({ context: true, autoSave: true, webSearch: false, codeInterpreter: false });

  const [selectedDatasetId, setSelectedDatasetId] = useState(null);
  const [datasetVectors, setDatasetVectors] = useState([]);
  const [isValidatingDataset, setIsValidatingDataset] = useState(false);

  const notify = useCallback((message, type = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = (id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const showConfirm = ({ title, message, confirmLabel, onConfirm }) => {
    setConfirmModal({ visible: true, title, message, confirmLabel, onConfirm });
  };

  useEffect(() => {
    localStorage.setItem('bifrost_scanlines', String(scanlinesEnabled));
  }, [scanlinesEnabled]);

  useEffect(() => {
    localStorage.setItem('bifrost_active_project_id', activeProjectId);
  }, [activeProjectId]);

  const syncProjectMessages = async (projectId, messages, tokenUsage, filesIndexed, contextLines, bufferLimitMb, workingDirectory) => {
    try {
      await apiFetch(`/api/chats/${projectId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages,
          tokenUsage: tokenUsage !== undefined ? tokenUsage : null,
          filesIndexed: filesIndexed !== undefined ? filesIndexed : null,
          contextLines: contextLines !== undefined ? contextLines : null,
          bufferLimitMb: bufferLimitMb !== undefined ? bufferLimitMb : null,
          workingDirectory: workingDirectory !== undefined ? workingDirectory : null,
        }),
      });
    } catch (err) {
      console.error('Failed to sync project messages to backend:', err);
    }
  };

  const syncModels = useCallback(async (configsOverride) => {
    const configsToUse = configsOverride || apiConfigs;
    const completeList = [];

    for (const config of configsToUse) {
      if (!config.enabled) continue;
      const sanitizedUrl = sanitizeHost(config.baseUrl);
      try {
        const res = await apiFetch('/api/fetch-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: config.provider,
            api_key: config.apiKey,
            local_host: config.provider === 'ollama' ? sanitizedUrl : undefined,
            custom_url: config.provider === 'custom' || config.provider === 'openai' ? sanitizedUrl : undefined,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          data.models?.forEach((m) => {
            completeList.push({
              name: `${config.name}: ${m}`,
              provider: config.provider,
              id: m,
              key: config.apiKey,
              customUrl: config.provider === 'custom' || config.provider === 'openai' ? sanitizedUrl : undefined,
            });
          });
        }
      } catch (err) {
        console.error(`Sync failed for provider "${config.name}":`, err);
      }
    }

    try {
      const res = await apiFetch('/api/models/autodetect');
      if (res.ok) {
        const data = await res.json();
        data.engines?.forEach((engine) => {
          if (engine.status === 'Connected') {
            engine.models?.forEach((m) => {
              const modelName = `${engine.name}: ${m}`;
              if (!completeList.some((existing) => existing.name === modelName)) {
                completeList.push({
                  name: modelName,
                  provider: engine.provider,
                  id: m,
                  key: null,
                  customUrl: engine.url,
                });
              }
            });
          }
        });
      }
    } catch (err) {
      console.error('Failed autodetecting local models in syncModels:', err);
    }

    setAvailableModels(completeList);
    setSelectedModel((prev) => {
      if (completeList.length === 0) return '';
      if (!prev || !completeList.some((m) => m.name === prev)) return completeList[0].name;
      return prev;
    });
  }, [apiConfigs]);

  const fetchSubsystemMetrics = useCallback(async () => {
    try {
      const dRes = await apiFetch('/api/datasets');
      if (dRes.ok) {
        const dData = await dRes.json();
        const activeDatasets = dData.datasets || [];
        setDatasets(activeDatasets);
        if (activeDatasets.length > 0) {
          setTrainConfig((prev) => (!prev.dataset_id ? { ...prev, dataset_id: activeDatasets[0].id } : prev));
        }
      }

      const tRes = await apiFetch('/api/training/jobs');
      if (tRes.ok) {
        const tData = await tRes.json();
        setTrainingJobs(tData.jobs || []);
      }

      const capRes = await apiFetch('/api/training/capabilities');
      if (capRes.ok) {
        const capData = await capRes.json();
        setTrainingCapabilities(capData);
        if (capData.ollama_models && capData.ollama_models.length > 0) {
          setTrainConfig((prev) => (
            prev.mode === 'ollama_modelfile' && !capData.ollama_models.includes(prev.model_base)
              ? { ...prev, model_base: capData.ollama_models[0] }
              : prev
          ));
        }
      }

      const docRes = await apiFetch('/api/docker/status');
      if (docRes.ok) {
        const docData = await docRes.json();
        setSystemServices(docData.containers || []);
        setDockerStatusInfo({ available: Boolean(docData.docker_available), error: docData.docker_error || null });
      }
    } catch (err) {
      console.error('Failed to fetch subsystem metrics:', err);
    }
  }, []);

  const handleAutoDetect = useCallback(async () => {
    setIsScanning(true);
    try {
      const res = await apiFetch('/api/models/autodetect');
      if (res.ok) {
        const data = await res.json();
        setDetectedEngines(data.engines);
        await syncModels();
      }
    } catch (err) {
      console.error('Failed autodetecting local models:', err);
    } finally {
      setIsScanning(false);
    }
  }, [syncModels]);

  // Initial load: resolve dynamic backend port + Electron prefs + settings + chats
  useEffect(() => {
    const initApp = async () => {
      try {
        await initBackendBaseUrl();

        if (isElectronApp()) {
          try {
            const s = await window.bifrost.getSettings();
            if (s && s.closeBehavior) setElectronCloseBehavior(s.closeBehavior);
            if (s && s.dataPath) setElectronDataPath(s.dataPath);
          } catch (err) {
            console.error('Failed loading Electron settings:', err);
          }
        }

        const settingsRes = await apiFetch('/api/settings');
        if (settingsRes.ok) {
          const settingsData = await settingsRes.json();
          if (settingsData.api_configs && settingsData.api_configs.length > 0) {
            const decrypted = await decryptApiConfigs(settingsData.api_configs);
            setApiConfigs(decrypted);
          }
          if (settingsData.general_settings) {
            const gs = settingsData.general_settings;
            if (gs.temperature !== undefined) setTemperature(gs.temperature);
            if (gs.max_tokens !== undefined) setMaxTokens(gs.max_tokens);
            if (gs.system_prompt !== undefined) setSystemPrompt(gs.system_prompt);
            if (gs.selected_model !== undefined) setSelectedModel(gs.selected_model);
            if (gs.model_personalities) {
              try {
                setModelPersonalities(JSON.parse(gs.model_personalities));
              } catch (err) {
                console.error('Failed to parse model_personalities:', err);
              }
            }
            if (gs.visible_models) {
              try {
                setVisibleModels(JSON.parse(gs.visible_models));
              } catch (err) {
                console.error('Failed to parse visible_models:', err);
              }
            }
            if (gs.selected_parallel_models) {
              try {
                setSelectedParallelModels(JSON.parse(gs.selected_parallel_models));
              } catch (err) {
                console.error('Failed to parse selected_parallel_models:', err);
              }
            }
            if (gs.multi_agent_mode === 'parallel' || gs.multi_agent_mode === 'sequential') {
              setMultiAgentMode(gs.multi_agent_mode);
            }
          }
        }

        const chatsRes = await apiFetch('/api/chats');
        if (chatsRes.ok) {
          const chatsData = await chatsRes.json();
          if (chatsData && chatsData.length > 0) {
            setProjects(chatsData);
            const savedActiveId = localStorage.getItem('bifrost_active_project_id') || 'w_default';
            if (chatsData.some((p) => p.id === savedActiveId)) {
              setActiveProjectId(savedActiveId);
            } else {
              setActiveProjectId(chatsData[0].id);
            }
          }
        }

        await fetchSubsystemMetrics();
        await handleAutoDetect();
      } catch (err) {
        console.error('Failed to initialize app from backend:', err);
      } finally {
        setIsInitialized(true);
      }
    };
    initApp();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isInitialized) return undefined;
    const interval = setInterval(fetchSubsystemMetrics, 3000);
    return () => clearInterval(interval);
  }, [isInitialized, fetchSubsystemMetrics]);

  // Debounced API config persistence (with OS encryption via Electron safeStorage)
  useEffect(() => {
    if (!isInitialized) return undefined;
    const timer = setTimeout(async () => {
      try {
        const encrypted = await encryptApiConfigs(apiConfigs);
        await apiFetch('/api/settings/configs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(encrypted),
        });
      } catch (err) {
        console.error('Failed to sync api configs to backend:', err);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [apiConfigs, isInitialized]);

  // Debounced general settings persistence
  useEffect(() => {
    if (!isInitialized) return undefined;
    const timer = setTimeout(async () => {
      try {
        await apiFetch('/api/settings/general', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            temperature: String(temperature !== undefined ? temperature : 0.7),
            max_tokens: String(maxTokens !== undefined ? maxTokens : 4096),
            system_prompt: String(systemPrompt || ''),
            selected_model: String(selectedModel || ''),
            model_personalities: JSON.stringify(modelPersonalities),
            visible_models: JSON.stringify(visibleModels),
            selected_parallel_models: JSON.stringify(selectedParallelModels),
            multi_agent_mode: multiAgentMode,
          }),
        });
      } catch (err) {
        console.error('Failed to sync general settings to backend:', err);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [temperature, maxTokens, systemPrompt, selectedModel, modelPersonalities, visibleModels, selectedParallelModels, multiAgentMode, isInitialized]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages]);

  useEffect(() => {
    if (!isInitialized) return undefined;
    const timer = setTimeout(() => {
      syncModels();
    }, 250);
    return () => clearTimeout(timer);
  }, [apiConfigs, isInitialized, syncModels]);

  useEffect(() => {
    const fetchVectors = async () => {
      if (!selectedDatasetId) return;
      try {
        const res = await apiFetch(`/api/datasets/${selectedDatasetId}/vectors`);
        if (res.ok) {
          const data = await res.json();
          setDatasetVectors(data.lines || []);
        } else {
          setDatasetVectors(['[ERROR] Failed to fetch chunk previews for this dataset.']);
        }
      } catch (err) {
        console.error('Failed to fetch dataset vectors:', err);
        setDatasetVectors(['[ERROR] Network error fetching chunks.']);
      }
    };
    fetchVectors();
  }, [selectedDatasetId]);

  useEffect(() => {
    const handleClick = () => {
      setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    };
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, []);

  const handleCloseBehaviorChange = async (behavior) => {
    setElectronCloseBehavior(behavior);
    if (isElectronApp()) {
      try {
        const s = await window.bifrost.getSettings();
        window.bifrost.saveSettings({ ...s, closeBehavior: behavior });
      } catch (err) {
        console.error('Failed to save close behavior:', err);
      }
    }
  };

  const handleSelectDataPath = async () => {
    if (!isElectronApp()) return;
    try {
      const selectedPath = await window.bifrost.selectDirectory();
      if (selectedPath) {
        setElectronDataPath(selectedPath);
        const s = await window.bifrost.getSettings();
        window.bifrost.saveSettings({ ...s, dataPath: selectedPath });
        notify('Data path updated. Please restart Bifrost for changes to take effect.', 'info');
      }
    } catch {
      notify('Failed to update data storage path.', 'error');
    }
  };

  const handleImportGguf = async (e) => {
    if (e) e.preventDefault();
    if (!ggufFilePath.trim() || !ggufModelName.trim()) {
      notify('Please provide both the GGUF file path and a custom model name.', 'error');
      return;
    }

    setIsImporting(true);
    try {
      const res = await apiFetch('/api/models/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_path: ggufFilePath.trim(),
          model_name: ggufModelName.trim(),
          system_prompt: ggufSystemPrompt.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        notify(data.message || 'Model imported successfully!', 'success');
        setGgufFilePath('');
        setGgufModelName('');
        setGgufSystemPrompt('');
        await syncModels();
        await handleAutoDetect();
      } else {
        notify(`Import Failed: ${data.detail || data?.error?.actionable_suggestion || 'Unknown error'}`, 'error');
      }
    } catch (err) {
      console.error(err);
      notify('Error contacting import service.', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleToggle = (key) => {
    setToggles((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCreateProject = () => {
    setPromptModal({ visible: true, title: 'Name Workspace:', value: '', type: 'create_workspace', data: null });
  };

  const handleRenameProject = (id) => {
    const proj = projects.find((p) => p.id === id);
    if (!proj) return;
    setPromptModal({ visible: true, title: 'Rename Workspace:', value: proj.name, type: 'rename_workspace', data: { id, oldName: proj.name } });
  };

  const applyWorkingDirectory = async (dirPath) => {
    const res = await apiFetch('/api/workspace/directory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: dirPath, chat_id: activeProjectId }),
    });
    if (res.ok) {
      const resData = await res.json();
      const systemMsg = {
        role: 'system',
        content: `[SYS_EVENT]: Active working directory updated to: "${resData.directory}". Found ${resData.files_count} files.`,
      };
      const targetProj = projects.find((p) => p.id === activeProjectId);
      if (targetProj) {
        const updatedMsg = [...targetProj.messages, systemMsg];
        setProjects((prev) => prev.map((p) => (
          p.id === activeProjectId
            ? { ...p, filesIndexed: resData.files_count, workingDirectory: resData.directory, messages: updatedMsg }
            : p
        )));
        await syncProjectMessages(activeProjectId, updatedMsg, undefined, resData.files_count, undefined, undefined, resData.directory);
      }
    } else {
      const err = await res.json();
      notify(`Failed to change directory: ${err.detail || err?.error?.actionable_suggestion || 'Directory unreachable'}`, 'error');
    }
  };

  const handlePromptSubmit = async () => {
    const { type, value, data } = promptModal;
    setPromptModal({ visible: false, title: '', value: '', type: '', data: null });
    if (!value.trim()) return;

    if (type === 'create_workspace') {
      const newId = `w_${Date.now()}`;
      const newProj = {
        id: newId,
        name: value.trim(),
        filesIndexed: 0,
        contextLines: 0,
        messages: [],
        tokenUsage: 0,
        workingDirectory: '',
      };
      setProjects((prev) => [...prev, newProj]);
      setActiveProjectId(newId);
      setCurrentView('chat');
      try {
        await apiFetch('/api/chats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newProj),
        });
      } catch (err) {
        console.error('Failed to create workspace on backend:', err);
      }
    } else if (type === 'rename_workspace') {
      if (value.trim() === data.oldName) return;
      setProjects((prev) => prev.map((p) => (p.id === data.id ? { ...p, name: value.trim() } : p)));
      try {
        await apiFetch(`/api/chats/${data.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: value.trim() }),
        });
      } catch (err) {
        console.error('Failed to rename workspace on backend:', err);
      }
    } else if (type === 'change_dir') {
      try {
        await applyWorkingDirectory(value.trim());
      } catch (err) {
        console.error(err);
        notify('Connection error setting system directory.', 'error');
      }
    }
  };

  const handleDeleteProject = (id) => {
    if (projects.length <= 1) {
      notify('Cannot delete the last remaining workspace.', 'error');
      return;
    }
    showConfirm({
      title: 'Delete Workspace',
      message: 'Permanently delete this workspace and all of its conversation logs?',
      confirmLabel: 'Delete Workspace',
      onConfirm: async () => {
        setProjects((prev) => prev.filter((p) => p.id !== id));
        if (activeProjectId === id) {
          const remaining = projects.filter((p) => p.id !== id);
          if (remaining.length > 0) setActiveProjectId(remaining[0].id);
        }
        try {
          await apiFetch(`/api/chats/${id}`, { method: 'DELETE' });
          notify('Workspace deleted.', 'success');
        } catch (err) {
          console.error('Failed to delete workspace on backend:', err);
        }
      },
    });
  };

  const handleExportLogs = () => {
    if (currentMessages.length === 0) {
      notify('Session log buffer is empty. Nothing to export.', 'info');
      return;
    }
    const logHeader = `==================================================\nBIFROST SESSION LOG\nWORKSPACE: ${activeProject.name}\nEXPORTED : ${new Date().toLocaleString()}\n==================================================\n\n`;
    const logBody = currentMessages.map((m) => {
      const roleStr = m.role === 'user' ? '[USER_INPUT]' : (m.role === 'system' ? '[SYS_INDEXER]' : `[BIFROST: ${(m.model || 'ASSISTANT').toUpperCase()}]`);
      const contentStr = Array.isArray(m.content)
        ? m.content.map((part) => (part.type === 'text' ? part.text : `[IMAGE: ${part.name || 'attachment'}]`)).join('\n')
        : (m.content || '');
      return `${roleStr}\n--------------------------------------------------\n${contentStr}\n\n`;
    }).join('');

    const blob = new Blob([logHeader + logBody], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeProject.name.toLowerCase().replace(/\s+/g, '_')}_run.log`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleResetBuffer = () => {
    showConfirm({
      title: 'Reset Context Buffer',
      message: 'Clear the active workspace conversation logs and reset buffer byte usage to 0?',
      confirmLabel: 'Reset Buffer',
      onConfirm: () => {
        setProjects((prev) => prev.map((p) => (
          p.id === activeProjectId ? { ...p, messages: [], tokenUsage: 0 } : p
        )));
        syncProjectMessages(activeProjectId, [], 0);
        notify('Workspace buffer reset.', 'success');
      },
    });
  };

  const handleFileAttachment = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    if (file.type.startsWith('image/')) {
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        setAttachedFiles((prev) => [...prev, { type: 'image', url: event.target.result, name: file.name }]);
      };
    } else {
      reader.readAsText(file);
      reader.onload = (event) => {
        setAttachedFiles((prev) => [...prev, { type: 'text', content: event.target.result, name: file.name }]);
      };
    }
    e.target.value = '';
  };

  const handleSetDirectory = async () => {
    if (isElectronApp()) {
      try {
        const selectedPath = await window.bifrost.selectDirectory();
        if (selectedPath) {
          await applyWorkingDirectory(selectedPath);
        }
      } catch (err) {
        console.error('Failed to set directory via IPC:', err);
      }
      return;
    }

    try {
      const pickRes = await apiFetch('/api/workspace/pick-directory');
      if (pickRes.ok) {
        const pickData = await pickRes.json();
        if (pickData.directory) {
          await applyWorkingDirectory(pickData.directory);
          return;
        }
      }
      setPromptModal({ visible: true, title: 'Set Working Directory', value: activeDir || '', type: 'change_dir', data: null });
    } catch {
      setPromptModal({ visible: true, title: 'Set Working Directory', value: activeDir || '', type: 'change_dir', data: null });
    }
  };

  const parseTerminalText = (text) => {
    if (Array.isArray(text)) {
      return text.map((item, index) => {
        if (item.type === 'text') return <div key={index} style={{ marginBottom: '10px' }}>{parseTerminalText(item.text)}</div>;
        if (item.type === 'image_url') return <img key={index} src={item.image_url.url} alt="User attachment" style={{ maxWidth: '100%', maxHeight: '400px', borderRadius: '5px', marginTop: '10px' }} />;
        return null;
      });
    }

    if (!text || typeof text !== 'string') return '';

    if (text.includes('[ERROR]:') || text.includes('HTTP Error') || text.includes('[CRITICAL ROUTING FAILURE]') || text.includes('429')) {
      try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        let errorData = null;
        if (jsonMatch) {
          try {
            const parsedObj = JSON.parse(jsonMatch[0]);
            errorData = parsedObj.error || parsedObj;
          } catch (e) {
            console.error('Failed to parse inner JSON error:', e);
          }
        }

        const title = errorData?.title || 'Operation Failed';
        const suggestion = errorData?.actionable_suggestion || 'Something went wrong on our end. Please try again or restart the local server.';
        const category = errorData?.category || 'unknown';

        return (
          <div className="soft-error-alert" style={{
            margin: '10px 0',
            padding: '14px',
            borderRadius: '6px',
            backgroundColor: '#2d1a22',
            border: '1px solid #ff4a75',
            color: '#ffd0dc',
            textAlign: 'left',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <AlertTriangle size={18} style={{ color: '#ff4a75' }} />
              <strong style={{ fontSize: '0.95rem', color: '#ff4a75' }}>{title}</strong>
            </div>
            <p style={{ margin: '0 0 12px 0', fontSize: '0.85rem', lineHeight: '1.45', color: '#fca5a5' }}>
              {suggestion}
            </p>
            <div style={{ display: 'flex', gap: '8px' }}>
              {category === 'authentication' && (
                <button className="retro-btn" onClick={(e) => { e.stopPropagation(); setCurrentView('settings'); }} style={{ borderColor: 'var(--accent-red)', color: 'var(--accent-red)' }}>
                  Open Setup
                </button>
              )}
              {category === 'context_limit' && (
                <button className="retro-btn" onClick={(e) => { e.stopPropagation(); handleResetBuffer(); }} style={{ borderColor: 'var(--accent-red)', color: 'var(--accent-red)' }}>
                  Reset Context
                </button>
              )}
              {category === 'connection' && (
                <button className="retro-btn" onClick={(e) => { e.stopPropagation(); handleAutoDetect(); }} style={{ borderColor: 'var(--accent-red)', color: 'var(--accent-red)' }}>
                  Retry Connections
                </button>
              )}
            </div>
          </div>
        );
      } catch (err) {
        console.error('Failed to parse and render error alert:', err);
      }
    }

    return <MarkdownMessage content={text} />;
  };

  const handleInputChange = (val) => {
    setInput(val);
    const lastWordMatch = val.match(/@([a-zA-Z0-9_.-]*)$/);
    if (lastWordMatch) {
      setShowMentionList(true);
      setMentionFilter(lastWordMatch[1]);
      setSelectedMentionIndex(0);
    } else {
      setShowMentionList(false);
    }
  };

  const getFilteredMentions = () => visibleAvailableModels.filter((m) => {
    const friendly = getModelFriendlyName(m).toLowerCase();
    const id = m.id.toLowerCase();
    const filter = mentionFilter.toLowerCase();
    return friendly.includes(filter) || id.includes(filter);
  });

  const insertMention = (model) => {
    const alias = getModelAlias(model);
    setInput((prev) => prev.replace(/@([a-zA-Z0-9_.-]*)$/, `@${alias} `));
    setShowMentionList(false);
  };

  const findModelForAlias = (alias) => {
    const aliasLower = alias.toLowerCase();
    const currentSelectedModelObj = availableModels.find((m) => m.name === effectiveSelectedModel);
    if (currentSelectedModelObj && getModelAlias(currentSelectedModelObj) === aliasLower) return currentSelectedModelObj;

    const matchedVisible = visibleAvailableModels.find((m) => getModelAlias(m) === aliasLower);
    if (matchedVisible) return matchedVisible;

    const matchedAvailable = availableModels.find((m) => getModelAlias(m) === aliasLower);
    if (matchedAvailable) return matchedAvailable;

    return availableModels.find((m) => m.id.toLowerCase() === aliasLower || m.name.toLowerCase().includes(aliasLower)) || null;
  };

  const configForProvider = (provider) => apiConfigs.find((c) => c.provider === provider && c.enabled);

  const handleStopGeneration = () => {
    abortControllersRef.current.forEach((ctrl) => ctrl.abort());
    abortControllersRef.current = [];
  };

  const handleSendMessage = async () => {
    if ((!input.trim() && attachedFiles.length === 0) || isGenerating || visibleAvailableModels.length === 0) return;

    const rawInput = input;
    const currentFiles = [...attachedFiles];
    setInput('');
    setAttachedFiles([]);
    setShowMentionList(false);
    setIsGenerating(true);

    const mentionRegex = /@([a-zA-Z0-9_.:-]+)/g;
    const mentions = [];
    let match;
    while ((match = mentionRegex.exec(rawInput)) !== null) {
      const matchedModel = findModelForAlias(match[1]);
      if (matchedModel && !mentions.some((m) => m.id === matchedModel.id)) {
        mentions.push(matchedModel);
      }
    }

    let messageContent;
    if (currentFiles.length > 0) {
      messageContent = [];
      if (rawInput.trim()) messageContent.push({ type: 'text', text: rawInput });
      currentFiles.forEach((f) => {
        if (f.type === 'image') messageContent.push({ type: 'image_url', image_url: { url: f.url } });
        else messageContent.push({ type: 'text', text: `[FILE: ${f.name}]\n${f.content}` });
      });
    } else {
      messageContent = rawInput;
    }

    const userMsg = { role: 'user', content: messageContent };
    const baseHistory = [...currentMessages, userMsg];
    setProjects((prev) => prev.map((p) => (p.id === activeProjectId ? { ...p, messages: baseHistory } : p)));
    await syncProjectMessages(activeProjectId, baseHistory);

    let targetModels = [];
    if (mentions.length > 0) {
      targetModels = mentions;
    } else if (selectedParallelModels.length > 0) {
      targetModels = selectedParallelModels
        .map((name) => visibleAvailableModels.find((m) => m.name === name))
        .filter(Boolean);
    }

    if (targetModels.length === 0) {
      const selectedModelObj = availableModels.find((m) => m.name === effectiveSelectedModel);
      targetModels = selectedModelObj ? [selectedModelObj] : (visibleAvailableModels.length > 0 ? [visibleAvailableModels[0]] : []);
    }

    historySlotsRef.current = [...baseHistory];
    let sharedTokenUsage = activeProject ? (activeProject.tokenUsage || 0) : 0;
    const maxBytes = activeBufferLimitMb * 1024 * 1024;
    abortControllersRef.current = [];

    const streamModelIntoSlot = async (activeModelObj, aiIndex, promptMessages) => {
      const controller = new AbortController();
      abortControllersRef.current.push(controller);

      const updateSlot = (contentText) => {
        historySlotsRef.current[aiIndex] = {
          role: 'assistant',
          content: contentText,
          model: activeModelObj.id,
          provider: activeModelObj.provider,
        };
        const snapshot = [...historySlotsRef.current];
        setProjects((prev) => prev.map((p) => (
          p.id === activeProjectId ? { ...p, messages: snapshot, tokenUsage: sharedTokenUsage } : p
        )));
      };

      try {
        const baseSysPrompt = modelPersonalities[activeModelObj.id] || systemPrompt || '';
        const injectedSysPrompt = (toggles.context && activeDir)
          ? `[SYSTEM CONTEXT]\nCurrent Active Directory: ${activeDir}\n\n${baseSysPrompt}`
          : baseSysPrompt;

        const response = await apiFetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            provider: activeModelObj.provider,
            model: activeModelObj.id,
            messages: promptMessages,
            api_key: activeModelObj.key,
            local_host: configForProvider(activeModelObj.provider)?.baseUrl || '',
            custom_url: activeModelObj.customUrl ? sanitizeHost(activeModelObj.customUrl) : undefined,
            temperature: parseFloat(temperature) || 0.7,
            max_tokens: parseInt(maxTokens, 10) || 4096,
            system_prompt: injectedSysPrompt || undefined,
            capabilities: toggles,
            files_indexed: activeProject ? activeProject.filesIndexed : 0,
            context_lines: activeProject ? activeProject.contextLines : 0,
            dataset_ids: activeRagDatasetIds,
            chat_id: activeProjectId,
          }),
        });

        if (!response.body) throw new Error('Unable to read response stream.');
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let cumulativeText = '';
        let sseBuffer = '';

        const processSseLine = (rawLine) => {
          const line = rawLine.trimEnd();
          if (!line.startsWith('data: ')) return;
          try {
            const parsed = JSON.parse(line.slice(6));
            let usageInc = 0;
            if (parsed.error) {
              cumulativeText += `\n[ERROR]: ${JSON.stringify(parsed.error)}`;
            } else if (parsed.content) {
              cumulativeText += parsed.content;
              usageInc = parsed.usage_increment || parsed.content.length;
            }
            sharedTokenUsage = Math.min(maxBytes, sharedTokenUsage + usageInc);
            updateSlot(cumulativeText);
          } catch (e) {
            console.warn('Failed to parse SSE line:', line, e);
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() ?? '';
          for (const line of lines) processSseLine(line);
        }

        sseBuffer += decoder.decode();
        if (sseBuffer.trim()) processSseLine(sseBuffer);

        await syncProjectMessages(activeProjectId, [...historySlotsRef.current], sharedTokenUsage);
        return { aborted: false };
      } catch (err) {
        if (err.name === 'AbortError') {
          const existingText = historySlotsRef.current[aiIndex]?.content || '';
          updateSlot(existingText ? `${existingText}\n\n[Generation stopped]` : '[Generation stopped]');
          await syncProjectMessages(activeProjectId, [...historySlotsRef.current], sharedTokenUsage);
          return { aborted: true };
        }
        const errorObj = { code: '500', status: 'CONNECTION_FAILURE', message: err.message };
        updateSlot(`[ERROR]: ${JSON.stringify(errorObj)}`);
        await syncProjectMessages(activeProjectId, [...historySlotsRef.current], sharedTokenUsage);
        return { aborted: false };
      }
    };

    if (multiAgentMode === 'parallel' && targetModels.length > 1) {
      const jobs = targetModels.map((activeModelObj) => {
        const aiIndex = historySlotsRef.current.length;
        historySlotsRef.current.push({ role: 'assistant', content: '', model: activeModelObj.id, provider: activeModelObj.provider });
        return { activeModelObj, aiIndex };
      });
      setProjects((prev) => prev.map((p) => (p.id === activeProjectId ? { ...p, messages: [...historySlotsRef.current] } : p)));
      await syncProjectMessages(activeProjectId, [...historySlotsRef.current]);
      await Promise.all(jobs.map(({ activeModelObj, aiIndex }) => streamModelIntoSlot(activeModelObj, aiIndex, baseHistory)));
    } else {
      for (let i = 0; i < targetModels.length; i += 1) {
        const activeModelObj = targetModels[i];
        const aiIndex = historySlotsRef.current.length;
        const promptSlice = [...historySlotsRef.current];
        historySlotsRef.current.push({ role: 'assistant', content: '', model: activeModelObj.id, provider: activeModelObj.provider });
        setProjects((prev) => prev.map((p) => (p.id === activeProjectId ? { ...p, messages: [...historySlotsRef.current] } : p)));
        await syncProjectMessages(activeProjectId, [...historySlotsRef.current]);
        const result = await streamModelIntoSlot(activeModelObj, aiIndex, promptSlice);
        if (result.aborted) break;
      }
    }

    abortControllersRef.current = [];
    setIsGenerating(false);
  };

  const handleDatasetFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    setIsUploadingDataset(true);
    try {
      const res = await apiFetch('/api/datasets/upload', { method: 'POST', body: formData });
      if (res.ok) {
        const data = await res.json();
        notify(`Staged "${data.dataset.name}" (${data.dataset.chunksCount} chunks).`, 'success');
        fetchSubsystemMetrics();
        setTrainConfig((prev) => ({ ...prev, dataset_id: data.dataset.id }));
      } else {
        const err = await res.json();
        notify(`Staging Failed: ${err.detail || err?.error?.actionable_suggestion || 'Ingestion error.'}`, 'error');
      }
    } catch (err) {
      console.error(err);
      notify('Network connection failed staging dataset.', 'error');
    } finally {
      setIsUploadingDataset(false);
      e.target.value = '';
    }
  };

  const triggerDatasetValidate = async (id) => {
    if (!id) return;
    setIsValidatingDataset(true);
    try {
      const ollamaHost = apiConfigs.find((c) => c.provider === 'ollama' && c.enabled)?.baseUrl || 'http://127.0.0.1:11434';
      const res = await apiFetch('/api/datasets/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataset_id: id, local_host: ollamaHost }),
      });
      if (res.ok) {
        await fetchSubsystemMetrics();
        const vecRes = await apiFetch(`/api/datasets/${id}/vectors`);
        if (vecRes.ok) {
          const vecData = await vecRes.json();
          setDatasetVectors(vecData.lines || []);
        }
      }
    } catch (err) {
      console.error('Failed validating dataset:', err);
    } finally {
      setIsValidatingDataset(false);
    }
  };

  const handleDeleteDataset = async (id) => {
    try {
      const res = await apiFetch(`/api/datasets/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setActiveRagDatasetIds((prev) => prev.filter((x) => x !== id));
        if (selectedDatasetId === id) {
          setSelectedDatasetId(null);
          setDatasetVectors([]);
        }
        fetchSubsystemMetrics();
      }
    } catch (err) {
      console.error('Failed deleting dataset:', err);
    }
  };

  const toggleRagDataset = (id) => {
    setActiveRagDatasetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const triggerTrainingJob = async () => {
    try {
      const ollamaHost = apiConfigs.find((c) => c.provider === 'ollama' && c.enabled)?.baseUrl || 'http://127.0.0.1:11434';
      const res = await apiFetch('/api/training/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: trainConfig.mode,
          model_base: trainConfig.model_base,
          output_name: trainConfig.output_name,
          system_prompt: trainConfig.system_prompt,
          temperature: parseFloat(temperature) || 0.7,
          local_host: ollamaHost,
          dataset_id: trainConfig.dataset_id,
          epochs: parseInt(trainConfig.epochs, 10) || 3,
          learning_rate: parseFloat(trainConfig.lr) || 0.0002,
        }),
      });
      if (res.ok) {
        fetchSubsystemMetrics();
        setCurrentView('train');
        notify('Training job launched.', 'success');
      } else {
        const err = await res.json();
        const detail = err?.error?.actionable_suggestion || err.detail || 'Training launch failed';
        notify(`Training Launch Failed: ${detail}`, 'error');
      }
    } catch (err) {
      console.error('Failed starting training job:', err);
    }
  };

  const cancelTrainingJob = async (jobId) => {
    try {
      await apiFetch(`/api/training/jobs/${jobId}/cancel`, { method: 'POST' });
      fetchSubsystemMetrics();
    } catch (err) {
      console.error('Failed cancelling training job:', err);
    }
  };

  const toggleDockerContainer = async (cid) => {
    setSystemServices((prev) => prev.map((c) => {
      if (c.id === cid) {
        const nextStatus = c.status === 'RUNNING' ? 'EXITED' : 'RUNNING';
        return { ...c, status: nextStatus, cpu: nextStatus === 'RUNNING' ? '0.5%' : '0.0%' };
      }
      return c;
    }));
    try {
      const res = await apiFetch(`/api/docker/toggle?container_id=${encodeURIComponent(cid)}`, { method: 'POST' });
      if (res.ok) fetchSubsystemMetrics();
    } catch (err) {
      console.error('Failed service toggle:', err);
      fetchSubsystemMetrics();
    }
  };

  const updateApiConfig = (id, fields) => {
    setApiConfigs((prev) => prev.map((c) => (c.id === id ? { ...c, ...fields } : c)));
  };

  const addApiConfig = () => {
    setApiConfigs((prev) => [...prev, {
      id: `api_${Date.now()}`,
      name: 'Custom Endpoint',
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:8000',
      apiKey: '',
      enabled: true,
    }]);
  };

  const deleteApiConfig = async (id) => {
    setApiConfigs((prev) => prev.filter((c) => c.id !== id));
    try {
      await apiFetch(`/api/settings/configs/${id}`, { method: 'DELETE' });
    } catch (err) {
      console.error('Failed to delete API config on backend:', err);
    }
  };

  const localModels = visibleAvailableModels.filter((m) => m.provider === 'ollama' || m.provider === 'custom');
  const cloudModels = visibleAvailableModels.filter((m) => m.provider === 'openai' || m.provider === 'gemini');

  return (
    <div className="workspace">
      {scanlinesEnabled && <div className="scanlines"></div>}

      {/* LEFT SIDEBAR */}
      {leftOpen && (
        <div className="left-sidebar" onClick={(e) => e.stopPropagation()}>
          <div className="brand-header">
            <h1 className="brand-title" onClick={() => setCurrentView('chat')}>BIFROST</h1>
            <button className="retro-btn" onClick={() => setLeftOpen(false)} style={{ padding: '4px 6px' }} title="Collapse sidebar">
              <ChevronLeft size={16} />
            </button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            <div className="nav-section">// SERVICES</div>
            <div className={`nav-item ${currentView === 'settings' ? 'active' : ''}`} onClick={() => setCurrentView('settings')}>
              <Settings size={15} /> SETTINGS & API
            </div>
            <div className={`nav-item ${currentView === 'model-setup' ? 'active' : ''}`} onClick={() => setCurrentView('model-setup')}>
              <Radar size={15} /> LOCAL SCAN
            </div>
            <div className="nav-item" style={{ color: 'var(--terminal-green)' }} onClick={() => { syncModels(); notify('Model list refreshed.', 'info'); }}>
              <RefreshCw size={15} /> RE-SYNC
            </div>

            <div className="nav-section">// TRAINING</div>
            <div className={`nav-item ${currentView === 'train' ? 'active' : ''}`} onClick={() => setCurrentView('train')}>
              <Cpu size={15} /> TRAIN
            </div>
            <div className={`nav-item ${currentView === 'datasets' ? 'active' : ''}`} onClick={() => setCurrentView('datasets')}>
              <Database size={15} /> DATASETS
            </div>

            <div className="nav-section">// WORKSPACES</div>
            {projects.map((p) => (
              <div
                key={p.id}
                className={`project-nav-item ${activeProjectId === p.id && currentView === 'chat' ? 'active' : ''}`}
                onClick={() => { setActiveProjectId(p.id); setCurrentView('chat'); }}
                onContextMenu={(e) => { e.preventDefault(); setContextMenu({ visible: true, x: e.clientX, y: e.clientY, projectId: p.id }); }}
              >
                <span style={{ color: activeProjectId === p.id ? 'var(--terminal-green)' : 'var(--text-dim)', fontSize: '0.7rem', marginTop: '3px' }}>●</span>
                <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                  <div className="project-name">{p.name}</div>
                  <div className="project-meta">{p.filesIndexed} files | {(p.tokenUsage || 0).toLocaleString()} bytes</div>
                </div>
              </div>
            ))}
            <button className="retro-btn" onClick={handleCreateProject} style={{ width: '100%', marginTop: '8px', justifyContent: 'center' }}>
              <Plus size={14} /> CREATE WORKSPACE
            </button>

            {contextMenu.visible && (
              <div
                className="context-menu"
                style={{
                  position: 'fixed',
                  top: contextMenu.y,
                  left: contextMenu.x,
                  backgroundColor: 'var(--panel-blue)',
                  border: '1px solid var(--panel-border)',
                  borderRadius: '4px',
                  zIndex: 9999,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.85)',
                }}
              >
                <div className="mention-item" onClick={() => handleRenameProject(contextMenu.projectId)}>
                  Rename Workspace
                </div>
                <div className="mention-item" onClick={() => handleDeleteProject(contextMenu.projectId)} style={{ color: 'var(--accent-red)' }}>
                  Delete Workspace
                </div>
              </div>
            )}

            <div className="nav-section">// SYSTEM STATUS</div>
            <div className={`nav-item ${currentView === 'docker' ? 'active' : ''}`} onClick={() => setCurrentView('docker')}>
              <Server size={15} /> SERVICES
            </div>
          </div>

          <div style={{ paddingTop: '12px', borderTop: '1px solid var(--panel-border)', marginTop: '10px' }}>
            <div className="retro-card" style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0, padding: '10px 12px' }}>
              <div style={{ width: '9px', height: '9px', backgroundColor: availableModels.length > 0 ? 'var(--terminal-green)' : 'var(--terminal-amber)', borderRadius: '50%', boxShadow: `0 0 8px ${availableModels.length > 0 ? 'var(--terminal-green)' : 'var(--terminal-amber)'}` }}></div>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>CONNECTIONS</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>{availableModels.length} active models</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CENTER PANE */}
      <div className="center-pane">
        <div className="top-bar">
          <div className="top-bar-left">
            {!leftOpen && (
              <button className="retro-btn" onClick={() => setLeftOpen(true)} title="Expand sidebar">
                <ChevronRight size={15} /> MENU
              </button>
            )}

            {currentView === 'chat' ? (
              <>
                <select className="project-selector" value={effectiveSelectedModel} onChange={(e) => setSelectedModel(e.target.value)} style={{ color: 'var(--terminal-green)', borderColor: 'var(--terminal-green)' }}>
                  {visibleAvailableModels.length === 0 ? (
                    <option value="">NO ACTIVE MODELS (CONNECT IN SETTINGS)</option>
                  ) : (
                    <>
                      {localModels.length > 0 && (
                        <optgroup label="Local Models">
                          {localModels.map((m, i) => <option key={i} value={m.name}>{m.name}</option>)}
                        </optgroup>
                      )}
                      {cloudModels.length > 0 && (
                        <optgroup label="Cloud Models">
                          {cloudModels.map((m, i) => <option key={i} value={m.name}>{m.name}</option>)}
                        </optgroup>
                      )}
                    </>
                  )}
                </select>

                <select className="project-selector" value={activeProjectId} onChange={(e) => setActiveProjectId(e.target.value)}>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </>
            ) : (
              <span style={{ color: 'var(--accent-red)', fontSize: '0.9rem', fontWeight: 700 }}>
                BIFROST // {currentView.toUpperCase()}
              </span>
            )}
          </div>

          <div className="top-bar-right">
            {currentView === 'chat' ? (
              <>
                <button className="retro-btn" onClick={handleExportLogs} title="Export message history">
                  <Download size={14} /> EXPORT LOGS
                </button>
                <button
                  className="retro-btn"
                  onClick={() => setRightOpen(!rightOpen)}
                  style={{ backgroundColor: rightOpen ? 'var(--accent-red)' : undefined, color: rightOpen ? '#05060a' : undefined, borderColor: rightOpen ? 'var(--accent-red)' : undefined }}
                  title="Toggle right panel"
                >
                  <Settings size={14} /> PANEL
                </button>
              </>
            ) : (
              <button className="retro-btn btn-danger" onClick={() => setCurrentView('chat')}>
                <X size={14} /> CLOSE
              </button>
            )}
          </div>
        </div>

        {currentView === 'settings' && (
          <SettingsView
            onBack={() => setCurrentView('chat')}
            scanlinesEnabled={scanlinesEnabled}
            setScanlinesEnabled={setScanlinesEnabled}
            electronCloseBehavior={electronCloseBehavior}
            onCloseBehaviorChange={handleCloseBehaviorChange}
            electronDataPath={electronDataPath}
            onSelectDataPath={handleSelectDataPath}
            apiConfigs={apiConfigs}
            addApiConfig={addApiConfig}
            updateApiConfig={updateApiConfig}
            deleteApiConfig={deleteApiConfig}
            availableModels={availableModels}
            visibleModels={visibleModels}
            setVisibleModels={setVisibleModels}
          />
        )}

        {currentView === 'multi-agent' && (
          <MultiAgentView
            onBack={() => setCurrentView('chat')}
            onOpenSettings={() => setCurrentView('settings')}
            visibleAvailableModels={visibleAvailableModels}
            selectedParallelModels={selectedParallelModels}
            setSelectedParallelModels={setSelectedParallelModels}
            multiAgentMode={multiAgentMode}
            setMultiAgentMode={setMultiAgentMode}
            modelPersonalities={modelPersonalities}
            setModelPersonalities={setModelPersonalities}
          />
        )}

        {currentView === 'model-setup' && (
          <LocalScanView
            onBack={() => setCurrentView('chat')}
            isScanning={isScanning}
            handleAutoDetect={handleAutoDetect}
            detectedEngines={detectedEngines}
            ggufFilePath={ggufFilePath}
            setGgufFilePath={setGgufFilePath}
            ggufModelName={ggufModelName}
            setGgufModelName={setGgufModelName}
            ggufSystemPrompt={ggufSystemPrompt}
            setGgufSystemPrompt={setGgufSystemPrompt}
            isImporting={isImporting}
            handleImportGguf={handleImportGguf}
          />
        )}

        {currentView === 'train' && (
          <TrainView
            onBack={() => setCurrentView('chat')}
            onGoDatasets={() => setCurrentView('datasets')}
            trainingCapabilities={trainingCapabilities}
            datasets={datasets}
            trainConfig={trainConfig}
            setTrainConfig={setTrainConfig}
            triggerTrainingJob={triggerTrainingJob}
            trainingJobs={trainingJobs}
            cancelTrainingJob={cancelTrainingJob}
          />
        )}

        {currentView === 'datasets' && (
          <DatasetsView
            onBack={() => setCurrentView('chat')}
            datasetFileInputRef={datasetFileInputRef}
            handleDatasetFileUpload={handleDatasetFileUpload}
            isUploadingDataset={isUploadingDataset}
            datasets={datasets}
            selectedDatasetId={selectedDatasetId}
            setSelectedDatasetId={setSelectedDatasetId}
            activeRagDatasetIds={activeRagDatasetIds}
            toggleRagDataset={toggleRagDataset}
            handleDeleteDataset={handleDeleteDataset}
            isValidatingDataset={isValidatingDataset}
            triggerDatasetValidate={triggerDatasetValidate}
            datasetVectors={datasetVectors}
          />
        )}

        {currentView === 'docker' && (
          <ServicesView
            onBack={() => setCurrentView('chat')}
            systemServices={systemServices}
            dockerStatusInfo={dockerStatusInfo}
            toggleDockerContainer={toggleDockerContainer}
          />
        )}

        {currentView === 'chat' && (
          <>
            <div className="chat-feed">
              {currentMessages.length === 0 ? (
                <div className="empty-chat-hero">
                  <div className="empty-chat-title">SYSTEM READY</div>
                  <div className="empty-chat-sub">Awaiting input for {activeProject ? activeProject.name : 'workspace'}</div>
                </div>
              ) : (
                currentMessages.map((msg, index) => (
                  <div
                    key={index}
                    className={`message-bubble ${msg.role} ${msg.role === 'assistant' ? getModelBubbleClass(msg.model) : ''}`}
                  >
                    <div className="message-header">
                      <span style={{ color: msg.role === 'user' ? 'var(--text-dim)' : 'var(--terminal-green)' }}>
                        {msg.role === 'user' ? 'USER' : (msg.role === 'system' ? 'SYSTEM' : (msg.model || 'ASSISTANT').toUpperCase())}
                      </span>
                      {msg.role === 'assistant' && msg.provider && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                          {msg.provider.toUpperCase()}
                        </span>
                      )}
                    </div>
                    {msg.content ? parseTerminalText(msg.content) : '▉'}
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {showMentionList && getFilteredMentions().length > 0 && (
              <div className="mention-dropdown">
                {getFilteredMentions().map((m, idx) => (
                  <div
                    key={idx}
                    className={`mention-item ${idx === selectedMentionIndex ? 'selected' : ''}`}
                    onClick={() => insertMention(m)}
                    style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start', padding: '8px 12px' }}
                  >
                    <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>@{getModelFriendlyName(m)}</span>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>{m.id} ({m.provider.toUpperCase()})</span>
                  </div>
                ))}
              </div>
            )}

            <div className="input-area" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {attachedFiles.length > 0 && (
                <div style={{ display: 'flex', gap: '10px', width: '100%', overflowX: 'auto', paddingBottom: '4px' }}>
                  {attachedFiles.map((f, i) => (
                    <div key={i} style={{ position: 'relative', border: '1px solid var(--terminal-green)', borderRadius: '4px', padding: '6px 10px', backgroundColor: 'var(--panel-blue)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {f.type === 'image' ? (
                        <img src={f.url} alt="attached" style={{ height: '36px', maxWidth: '72px', objectFit: 'contain', borderRadius: '2px' }} />
                      ) : (
                        <FileText size={18} style={{ color: 'var(--terminal-green)' }} />
                      )}
                      <div style={{ fontSize: '0.78rem', maxWidth: '120px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{f.name}</div>
                      <button
                        style={{ background: 'transparent', color: 'var(--accent-red)', border: 'none', cursor: 'pointer', display: 'inline-flex', padding: '2px' }}
                        onClick={() => setAttachedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                        title="Remove attachment"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="input-box" style={{ width: '100%' }}>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: 'none' }}
                  onChange={handleFileAttachment}
                  accept=".txt,.csv,.json,.py,.js,.html,.css,.md,image/*"
                />
                <div className="input-icons">
                  <button type="button" className="icon-btn" onClick={() => fileInputRef.current?.click()} title="Attach file or image">
                    <Paperclip size={15} />
                  </button>
                  <div className="directory-indicator" onClick={handleSetDirectory} title={`Active Directory: ${activeDir || 'None'}. Click to change.`}>
                    <FolderOpen size={13} />
                    <span>{activeDir ? activeDir.split(/[/\\]/).pop() || 'DIR' : 'DIR'}</span>
                  </div>
                </div>
                <textarea
                  rows={1}
                  className="composer-textarea"
                  placeholder="Type a message... (Shift+Enter for newline, @ to mention models)"
                  value={input}
                  onChange={(e) => {
                    handleInputChange(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (showMentionList && getFilteredMentions().length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setSelectedMentionIndex((prev) => (prev + 1) % getFilteredMentions().length);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setSelectedMentionIndex((prev) => (prev - 1 + getFilteredMentions().length) % getFilteredMentions().length);
                      } else if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        insertMention(getFilteredMentions()[selectedMentionIndex]);
                      }
                    } else if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.target.style.height = 'auto';
                      handleSendMessage();
                    }
                  }}
                  disabled={isGenerating}
                />
                {isGenerating ? (
                  <button className="send-btn stop-btn" onClick={handleStopGeneration} title="Stop generating">
                    <Square size={13} />
                    <span>STOP</span>
                  </button>
                ) : (
                  <button className="send-btn" onClick={handleSendMessage} title="Send message">
                    <Send size={14} />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <BufferManagerModal
        visible={showBufferManager}
        onClose={() => setShowBufferManager(false)}
        currentMessages={currentMessages}
        activeProject={activeProject}
        onRemoveItem={(idx, bytes, lines, proj) => {
          const updatedMsg = currentMessages.filter((_, msgIdx) => msgIdx !== idx);
          const newFilesIndexed = Math.max(0, proj.filesIndexed - 1);
          const newContextLines = Math.max(0, proj.contextLines - lines);
          const newTokenUsage = Math.max(0, proj.tokenUsage - bytes);
          setProjects((prev) => prev.map((p) => (
            p.id === activeProjectId
              ? { ...p, filesIndexed: newFilesIndexed, contextLines: newContextLines, tokenUsage: newTokenUsage, messages: updatedMsg }
              : p
          )));
          syncProjectMessages(activeProjectId, updatedMsg, newTokenUsage, newFilesIndexed, newContextLines, proj.bufferLimitMb);
        }}
      />

      {/* RIGHT SIDEBAR */}
      {rightOpen && currentView === 'chat' && (
        <div className="right-sidebar" onClick={(e) => e.stopPropagation()}>
          <div className="right-tabs">
            <div className={`right-tab ${activeRightTab === 'context' ? 'active' : ''}`} onClick={() => setActiveRightTab('context')}>WORKSPACE</div>
            <div className={`right-tab ${activeRightTab === 'params' ? 'active' : ''}`} onClick={() => setActiveRightTab('params')}>SETTINGS</div>
          </div>

          <div className="right-content">
            {activeRightTab === 'context' ? (
              <>
                <div>
                  <div className="card-title">Workspace Info</div>
                  <div className="retro-card">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                      <Folder size={16} style={{ color: 'var(--terminal-amber)' }} />
                      <span style={{ fontSize: '0.95rem', fontWeight: 700 }}>{activeProject ? activeProject.name : 'Workspace'}</span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ wordBreak: 'break-all' }}>
                        <strong>Active Dir:</strong> {activeDir || 'None'}
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button className="retro-btn" onClick={handleSetDirectory} style={{ fontSize: '0.74rem', padding: '4px 8px' }}>
                          SET PATH
                        </button>
                        <button className="retro-btn" onClick={() => document.getElementById('context-file-upload').click()} style={{ fontSize: '0.74rem', padding: '4px 8px' }}>
                          + ADD FILE TO CONTEXT
                        </button>
                        <input
                          type="file"
                          id="context-file-upload"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const file = e.target.files[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = (event) => {
                              const textContent = event.target.result || '';
                              const lineCount = textContent.split('\n').length;
                              const fileSize = file.size;
                              const systemMsg = {
                                role: 'system',
                                content: `[SYS_INDEXER]: Attached file "${file.name}" (${fileSize} bytes, ${lineCount} lines) mounted into workspace context.`,
                              };
                              const targetProj = projects.find((p) => p.id === activeProjectId);
                              if (targetProj) {
                                const updatedMsg = [...targetProj.messages, systemMsg];
                                const newFilesIndexed = targetProj.filesIndexed + 1;
                                const newContextLines = targetProj.contextLines + lineCount;
                                const newTokenUsage = Math.min(activeBufferLimitMb * 1024 * 1024, targetProj.tokenUsage + fileSize);
                                setProjects((prev) => prev.map((p) => (
                                  p.id === activeProjectId
                                    ? { ...p, filesIndexed: newFilesIndexed, contextLines: newContextLines, tokenUsage: newTokenUsage, messages: updatedMsg }
                                    : p
                                )));
                                syncProjectMessages(activeProjectId, updatedMsg, newTokenUsage, newFilesIndexed, newContextLines);
                              }
                              notify(`Added "${file.name}" to context buffer.`, 'success');
                            };
                            reader.readAsText(file);
                          }}
                        />
                      </div>
                      <div style={{ marginTop: '4px' }}>Files Indexed: {activeProject ? activeProject.filesIndexed : 0}</div>
                      <div>Reference Lines: {activeProject ? activeProject.contextLines : 0}</div>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="card-title">Buffer Usage</div>
                  <div className="retro-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                      <span>{((activeProject && activeProject.tokenUsage) || 0).toLocaleString()} / {(activeBufferLimitMb * 1024 * 1024).toLocaleString()} bytes</span>
                      <span style={{ color: 'var(--accent-red)' }}>{Math.min(100, Math.round((((activeProject && activeProject.tokenUsage) || 0) / (activeBufferLimitMb * 1024 * 1024)) * 100))}%</span>
                    </div>
                    <div className="progress-bg">
                      <div className="progress-fill" style={{ width: `${Math.min(100, (((activeProject && activeProject.tokenUsage) || 0) / (activeBufferLimitMb * 1024 * 1024)) * 100)}%` }}></div>
                    </div>

                    <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Workspace Buffer Limit (MB):</label>
                      <input
                        type="number"
                        min="1"
                        max="1024"
                        value={activeBufferLimitMb}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val > 0) {
                            setProjects((prev) => prev.map((p) => (p.id === activeProjectId ? { ...p, bufferLimitMb: val } : p)));
                            syncProjectMessages(activeProjectId, currentMessages, activeProject.tokenUsage, activeProject.filesIndexed, activeProject.contextLines, val);
                          }
                        }}
                        className="project-selector"
                        style={{ width: '100%', maxWidth: '100%' }}
                      />
                    </div>
                    <button className="retro-btn" onClick={() => setShowBufferManager(true)} style={{ marginTop: '12px', width: '100%' }}>
                      MANAGE BUFFER CONTENT
                    </button>
                  </div>
                </div>

                <div>
                  <div className="card-title">RAG Knowledge Datasets</div>
                  <div className="retro-card">
                    {datasets.length === 0 ? (
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                        No datasets uploaded. <span style={{ color: 'var(--terminal-amber)', cursor: 'pointer' }} onClick={() => setCurrentView('datasets')}>Upload in Datasets</span>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {datasets.map((d) => {
                          const enabled = activeRagDatasetIds.includes(d.id);
                          return (
                            <div key={d.id} className="toggle-row" style={{ marginBottom: 0 }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '185px' }} title={d.name}>{d.name}</span>
                              <div className={`toggle-switch ${enabled ? 'on' : ''}`} onClick={() => toggleRagDataset(d.id)}></div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div>
                <div className="card-title">Workspace Features</div>
                <div className="retro-card" style={{ marginBottom: '15px' }}>
                  <div className="toggle-row" style={{ marginBottom: 0 }}>
                    <span>Include Workspace Files</span>
                    <div className={`toggle-switch ${toggles.context ? 'on' : ''}`} onClick={() => handleToggle('context')}></div>
                  </div>
                </div>

                <div className="card-title">Multi-Agent Chat</div>
                <div className="retro-card" style={{ marginBottom: '15px' }}>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', marginBottom: '10px', lineHeight: '1.45' }}>
                    {selectedParallelModels.length > 0
                      ? `${selectedParallelModels.length} model${selectedParallelModels.length !== 1 ? 's' : ''} (${multiAgentMode}) responding.`
                      : 'Single model mode. Configure responders to get replies from multiple models.'}
                  </div>
                  {selectedParallelModels.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '10px' }}>
                      {selectedParallelModels.map((name, i) => {
                        const m = visibleAvailableModels.find((v) => v.name === name);
                        return m ? (
                          <span key={i} style={{ fontSize: '0.76rem', padding: '2px 7px', borderRadius: '3px', border: '1px solid var(--terminal-green)', color: 'var(--terminal-green)', backgroundColor: 'rgba(57,255,20,0.05)' }}>
                            {getModelFriendlyName(m)}
                          </span>
                        ) : null;
                      })}
                    </div>
                  )}
                  <button
                    className="retro-btn"
                    onClick={() => setCurrentView('multi-agent')}
                    style={{ width: '100%', borderColor: 'var(--terminal-amber)', color: 'var(--terminal-amber)' }}
                  >
                    <Zap size={14} /> Configure Responders ({multiAgentMode})
                  </button>
                </div>

                <div className="card-title">Model Settings</div>
                <div className="retro-card" style={{ marginBottom: '15px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                      <span>Temperature</span>
                      <span style={{ color: 'var(--terminal-green)', fontWeight: 700 }}>{Number(temperature).toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.0"
                      max="1.2"
                      step="0.1"
                      value={temperature}
                      onChange={(e) => setTemperature(parseFloat(e.target.value))}
                      style={{ width: '100%', accentColor: 'var(--accent-red)', cursor: 'pointer' }}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                      <span>Max Tokens</span>
                      <span style={{ color: 'var(--terminal-green)', fontWeight: 700 }}>{maxTokens}</span>
                    </div>
                    <select
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(parseInt(e.target.value, 10) || 4096)}
                      className="project-selector"
                      style={{ width: '100%', maxWidth: '100%' }}
                    >
                      <option value={256}>256 (Short)</option>
                      <option value={512}>512 (Medium)</option>
                      <option value={1024}>1024 (Standard)</option>
                      <option value={2048}>2048 (High)</option>
                      <option value={4096}>4096 (Large)</option>
                      <option value={8192}>8192 (Max)</option>
                    </select>
                  </div>
                </div>

                <div className="card-title">System Prompt Override</div>
                <div className="retro-card" style={{ padding: '8px' }}>
                  <textarea
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    className="project-selector"
                    style={{ width: '100%', maxWidth: '100%', height: '85px', fontSize: '0.82rem', resize: 'vertical', border: 'none', backgroundColor: 'transparent' }}
                    placeholder="Enter custom prompt directives..."
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <PromptModal promptModal={promptModal} setPromptModal={setPromptModal} onSubmit={handlePromptSubmit} />
      <ConfirmModal modal={confirmModal} onCancel={() => setConfirmModal((prev) => ({ ...prev, visible: false }))} />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
