import { ChevronLeft, Database } from 'lucide-react';

export default function TrainView({
  onBack,
  onGoDatasets,
  trainingCapabilities,
  datasets,
  trainConfig,
  setTrainConfig,
  triggerTrainingJob,
  trainingJobs,
  cancelTrainingJob,
}) {
  return (
    <div className="settings-page" onClick={(e) => e.stopPropagation()}>
      <div className="page-header">
        <h2 className="page-title">Model Fine-Tuning & Customization</h2>
        <button className="retro-btn" onClick={onBack}>
          <ChevronLeft size={14} /> BACK TO WORKSPACE
        </button>
      </div>

      <div className="retro-card" style={{ marginBottom: '20px', padding: '14px 18px' }}>
        <div className="card-title" style={{ marginBottom: '8px' }}>RUNTIME CAPABILITIES</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '0.84rem' }}>
          <span style={{ color: trainingCapabilities?.modelfile_ready ? 'var(--terminal-green)' : 'var(--terminal-amber)' }}>
            ● Ollama Builder: {trainingCapabilities?.modelfile_ready ? `READY (${trainingCapabilities.ollama_models?.length || 0} base models)` : 'OFFLINE'}
          </span>
          <span style={{ color: trainingCapabilities?.lora_ready ? 'var(--terminal-green)' : 'var(--terminal-amber)' }}>
            ● PyTorch LoRA: {trainingCapabilities?.lora_ready ? 'READY' : `MISSING (${(trainingCapabilities?.missing_lora_packages || []).join(', ') || 'checking...'})`}
          </span>
          <span style={{ color: trainingCapabilities?.gpus?.length ? 'var(--terminal-green)' : 'var(--text-dim)' }}>
            ● Accelerator: {trainingCapabilities?.gpus?.length ? trainingCapabilities.gpus.map(g => `${g.name} (${g.memory})`).join(', ') : 'CPU only'}
          </span>
        </div>
      </div>

      {datasets.length === 0 ? (
        <div className="retro-card" style={{ padding: '40px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
          <Database size={36} style={{ color: 'var(--terminal-amber)' }} />
          <span style={{ fontSize: '0.95rem', color: 'var(--text-dim)' }}>Upload a dataset in the Datasets tab to begin training or model customization.</span>
          <button className="retro-btn" onClick={onGoDatasets}>GO TO DATASETS</button>
        </div>
      ) : (
        <div className="custom-grid">
          <div className="retro-card">
            <div className="card-title">Launch Training / Custom Build</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '10px' }}>
              <div>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>MODE</label>
                <select
                  value={trainConfig.mode}
                  onChange={(e) => setTrainConfig({ ...trainConfig, mode: e.target.value })}
                  className="project-selector"
                  style={{ width: '100%', maxWidth: '100%' }}
                >
                  <option value="ollama_modelfile">Ollama Custom Model (Modelfile + Few-Shot/RAG)</option>
                  <option value="lora">LoRA Fine-Tuning (PyTorch / PEFT)</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>
                  {trainConfig.mode === 'ollama_modelfile' ? 'BASE OLLAMA MODEL' : 'HUGGINGFACE BASE MODEL ID'}
                </label>
                {trainConfig.mode === 'ollama_modelfile' && trainingCapabilities?.ollama_models?.length > 0 ? (
                  <select
                    value={trainConfig.model_base}
                    onChange={(e) => setTrainConfig({ ...trainConfig, model_base: e.target.value })}
                    className="project-selector"
                    style={{ width: '100%', maxWidth: '100%' }}
                  >
                    {trainingCapabilities.ollama_models.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={trainConfig.model_base}
                    onChange={(e) => setTrainConfig({ ...trainConfig, model_base: e.target.value })}
                    placeholder={trainConfig.mode === 'lora' ? 'e.g. TinyLlama/TinyLlama-1.1B-Chat-v1.0' : 'e.g. llama3.2'}
                    className="project-selector"
                    style={{ width: '100%', maxWidth: '100%' }}
                  />
                )}
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>OUTPUT MODEL NAME (OPTIONAL)</label>
                <input
                  type="text"
                  value={trainConfig.output_name}
                  onChange={(e) => setTrainConfig({ ...trainConfig, output_name: e.target.value })}
                  placeholder="e.g. bifrost-support-bot"
                  className="project-selector"
                  style={{ width: '100%', maxWidth: '100%' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>DATASET</label>
                <select value={trainConfig.dataset_id} onChange={(e) => setTrainConfig({ ...trainConfig, dataset_id: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }}>
                  {datasets.map(d => <option key={d.id} value={d.id}>{d.name} ({d.status}, {d.chunksCount || d.rows} chunks)</option>)}
                </select>
              </div>

              {trainConfig.mode === 'ollama_modelfile' ? (
                <div>
                  <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>SYSTEM DIRECTIVES (OPTIONAL)</label>
                  <textarea
                    value={trainConfig.system_prompt}
                    onChange={(e) => setTrainConfig({ ...trainConfig, system_prompt: e.target.value })}
                    placeholder="Custom persona or instructions baked into the Modelfile..."
                    className="project-selector"
                    style={{ width: '100%', maxWidth: '100%', height: '70px', resize: 'vertical' }}
                  />
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>EPOCHS</label>
                    <input type="number" min="1" max="100" value={trainConfig.epochs} onChange={(e) => setTrainConfig({ ...trainConfig, epochs: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>LEARNING RATE</label>
                    <input type="number" step="0.00001" min="0.00001" max="0.1" value={trainConfig.lr} onChange={(e) => setTrainConfig({ ...trainConfig, lr: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }} />
                  </div>
                </div>
              )}

              <button className="new-chat-btn" onClick={triggerTrainingJob} style={{ marginTop: '6px' }}>
                {trainConfig.mode === 'ollama_modelfile' ? 'Build Custom Ollama Model' : 'Start LoRA Fine-Tuning'}
              </button>
            </div>
          </div>

          <div className="retro-card">
            <div className="card-title">Training Jobs & Logs</div>
            <div style={{ maxHeight: '460px', overflowY: 'auto' }}>
              {trainingJobs.length === 0 ? (
                <div style={{ color: 'var(--text-dim)', padding: '10px' }}>No training runs started yet.</div>
              ) : (
                trainingJobs.map(j => (
                  <div key={j.id} style={{ borderBottom: '1px solid var(--panel-border)', padding: '10px 0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.88rem', gap: '8px' }}>
                      <span style={{ fontWeight: 700 }}>{j.model} <span style={{ color: 'var(--text-dim)', fontWeight: 'normal' }}>({j.mode})</span></span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ color: j.status === 'COMPLETED' ? 'var(--terminal-green)' : (j.status === 'FAILED' || j.status === 'CANCELLED' ? 'var(--accent-red)' : 'var(--terminal-amber)') }}>[{j.status}]</span>
                        {(j.status === 'TRAINING' || j.status === 'STARTING') && (
                          <button className="retro-btn btn-danger" onClick={() => cancelTrainingJob(j.id)} style={{ fontSize: '0.75rem', padding: '2px 8px' }}>
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Progress: {j.progress}%</span>
                        <span>Loss: {j.loss}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Epoch: {j.epoch}</span>
                        <span>Base: {j.base_model || '-'}</span>
                      </div>
                      {j.error && <div style={{ color: 'var(--accent-red)', marginTop: '4px' }}>Error: {j.error}</div>}
                    </div>
                    <div className="progress-bg" style={{ marginBottom: '8px' }}>
                      <div className={`progress-fill ${j.status === 'COMPLETED' ? 'green' : ''}`} style={{ width: `${j.progress}%` }}></div>
                    </div>

                    {j.logs && j.logs.length > 0 && (
                      <div className="loss-log-box">
                        <div style={{ color: 'var(--text-dim)', borderBottom: '1px solid var(--panel-border)', paddingBottom: '2px', marginBottom: '4px' }}>// Worker Output</div>
                        {j.logs.slice(-12).map((line, idx) => (
                          <div key={idx}>{line}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
