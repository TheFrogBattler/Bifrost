import { ChevronLeft } from 'lucide-react';

export default function LocalScanView({
  onBack,
  isScanning,
  handleAutoDetect,
  detectedEngines,
  ggufFilePath,
  setGgufFilePath,
  ggufModelName,
  setGgufModelName,
  ggufSystemPrompt,
  setGgufSystemPrompt,
  isImporting,
  handleImportGguf,
}) {
  return (
    <div className="settings-page" onClick={(e) => e.stopPropagation()}>
      <div className="page-header">
        <h2 className="page-title">Model Setup</h2>
        <button className="retro-btn" onClick={onBack}>
          <ChevronLeft size={14} /> BACK TO WORKSPACE
        </button>
      </div>

      <div className="custom-grid">
        <div className="retro-card">
          <div className="card-title">Local Service Discovery</div>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-dim)', marginBottom: '15px', lineHeight: '1.5' }}>
            Auto-detect active local AI services running on loopback ports.
          </p>

          <button
            className="new-chat-btn"
            onClick={handleAutoDetect}
            disabled={isScanning}
            style={{ width: '100%', marginBottom: '18px' }}
          >
            {isScanning ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="spinner"></span> Scanning Services...
              </span>
            ) : 'Scan for Local Models'}
          </button>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {detectedEngines.map((engine, idx) => (
              <div key={idx} className="retro-card" style={{ margin: 0, padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: engine.status === 'Connected' ? 'var(--terminal-green)' : 'var(--panel-border)' }}>
                <div>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{engine.name}</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginLeft: '10px' }}>({engine.url})</span>
                </div>
                <span style={{
                  color: engine.status === 'Connected' ? 'var(--terminal-green)' : 'var(--text-dim)',
                  fontWeight: 700,
                  fontSize: '0.82rem'
                }}>
                  {engine.status === 'Connected' ? 'Connected' : 'Not Running'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="retro-card">
          <div className="card-title">Register Custom Weight File (.gguf)</div>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-dim)', marginBottom: '15px', lineHeight: '1.5' }}>
            Import standalone GGUF weights into local Ollama storage.
          </p>

          <form onSubmit={handleImportGguf} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '5px' }}>
                GGUF FILE ABSOLUTE PATH
              </label>
              <input
                type="text"
                value={ggufFilePath}
                onChange={(e) => setGgufFilePath(e.target.value)}
                placeholder="e.g. C:\models\llama3.gguf"
                className="project-selector"
                style={{ width: '100%', maxWidth: '100%' }}
                required
              />
            </div>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '5px' }}>
                CUSTOM MODEL NAME
              </label>
              <input
                type="text"
                value={ggufModelName}
                onChange={(e) => setGgufModelName(e.target.value)}
                placeholder="e.g. custom-llama3"
                className="project-selector"
                style={{ width: '100%', maxWidth: '100%' }}
                required
              />
            </div>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'block', marginBottom: '5px' }}>
                SYSTEM PROMPT / PERSONA (OPTIONAL)
              </label>
              <textarea
                value={ggufSystemPrompt}
                onChange={(e) => setGgufSystemPrompt(e.target.value)}
                placeholder="Enter system prompt directives for this custom model..."
                className="project-selector"
                style={{ width: '100%', maxWidth: '100%', height: '80px', resize: 'vertical' }}
              />
            </div>

            <button type="submit" className="new-chat-btn" disabled={isImporting} style={{ width: '100%', marginTop: '6px' }}>
              {isImporting ? (
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="spinner"></span> Importing & Registering...
                </span>
              ) : 'Import & Register'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
