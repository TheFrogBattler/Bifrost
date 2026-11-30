import { ChevronLeft } from 'lucide-react';
import { isElectronApp } from '../api/client';

export default function SettingsView({
  onBack,
  scanlinesEnabled,
  setScanlinesEnabled,
  electronCloseBehavior,
  onCloseBehaviorChange,
  electronDataPath,
  onSelectDataPath,
  apiConfigs,
  addApiConfig,
  updateApiConfig,
  deleteApiConfig,
  availableModels,
  visibleModels,
  setVisibleModels,
}) {
  return (
    <div className="settings-page" onClick={(e) => e.stopPropagation()}>
      <div className="page-header">
        <h2 className="page-title">SETTINGS & API</h2>
        <button className="retro-btn" onClick={onBack}>
          <ChevronLeft size={14} /> BACK TO WORKSPACE
        </button>
      </div>

      <div style={{ marginBottom: '26px' }}>
        <div className="card-title">INTERFACE PREFERENCES</div>
        <div className="retro-card">
          <div className="toggle-row" style={{ marginBottom: 0 }}>
            <span>Subtle CRT Scanline Overlay</span>
            <div className={`toggle-switch ${scanlinesEnabled ? 'on' : ''}`} onClick={() => setScanlinesEnabled(prev => !prev)}></div>
          </div>
        </div>
      </div>

      {isElectronApp() && (
        <div style={{ marginBottom: '30px' }}>
          <div className="card-title">APP BEHAVIOR</div>
          <div className="retro-card">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>WHEN CLOSING THE WINDOW:</label>
                <select
                  value={electronCloseBehavior}
                  onChange={(e) => onCloseBehaviorChange(e.target.value)}
                  className="project-selector"
                  style={{ width: '100%', maxWidth: '300px' }}
                >
                  <option value="ask">Ask every time</option>
                  <option value="background">Run in background (Tray)</option>
                  <option value="quit">Close completely</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>DATA STORAGE PATH:</label>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', maxWidth: '520px' }}>
                  <input
                    type="text"
                    value={electronDataPath || 'Default (AppData)'}
                    readOnly
                    className="project-selector"
                    style={{ flex: 1, maxWidth: '100%', cursor: 'default' }}
                  />
                  <button className="retro-btn" onClick={onSelectDataPath}>CHANGE</button>
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--accent-red)' }}>* Restart required after changing</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card-title">API PROVIDERS</div>
      <button className="new-chat-btn" onClick={addApiConfig} style={{ marginBottom: '15px' }}>
        + ADD API PROVIDER
      </button>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '30px' }}>
        {apiConfigs.map(config => (
          <div key={config.id} className="retro-card" style={{ marginBottom: 0, borderLeft: config.enabled ? '3px solid var(--terminal-green)' : '3px solid var(--text-dim)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1.8fr 1.8fr auto auto', gap: '12px', alignItems: 'end' }}>
              <div>
                <label style={{ fontSize: '0.76rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>NAME</label>
                <input type="text" value={config.name} onChange={(e) => updateApiConfig(config.id, { name: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.76rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>PROVIDER</label>
                <select value={config.provider} onChange={(e) => updateApiConfig(config.id, { provider: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }}>
                  <option value="ollama">Ollama</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Gemini</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.76rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>URL</label>
                <input type="text" value={config.baseUrl} onChange={(e) => updateApiConfig(config.id, { baseUrl: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }} placeholder="http://localhost:11434" />
              </div>
              <div>
                <label style={{ fontSize: '0.76rem', color: 'var(--text-dim)', display: 'block', marginBottom: '4px' }}>API KEY</label>
                <input type="password" value={config.apiKey} onChange={(e) => updateApiConfig(config.id, { apiKey: e.target.value })} className="project-selector" style={{ width: '100%', maxWidth: '100%' }} placeholder="sk-..." disabled={config.provider === 'ollama'} />
              </div>
              <div>
                <button className="retro-btn" onClick={() => updateApiConfig(config.id, { enabled: !config.enabled })} style={{ borderColor: config.enabled ? 'var(--terminal-green)' : 'var(--text-dim)', color: config.enabled ? 'var(--terminal-green)' : 'var(--text-dim)' }}>
                  {config.enabled ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>
              <div>
                <button className="retro-btn btn-danger" onClick={() => deleteApiConfig(config.id)}>
                  DELETE
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: '22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
          <div>
            <div className="card-title" style={{ margin: 0 }}>ACTIVE MODELS</div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginTop: '4px' }}>
              Toggle which discovered models appear in chat and @mentions.
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
            <button className="retro-btn" style={{ borderColor: 'var(--terminal-green)', color: 'var(--terminal-green)' }}
              onClick={() => {
                const all = {};
                availableModels.forEach(m => { all[m.name] = true; });
                setVisibleModels(all);
              }}>
              ALL ON
            </button>
            <button className="retro-btn"
              onClick={() => {
                const none = {};
                availableModels.forEach(m => { none[m.name] = false; });
                setVisibleModels(none);
              }}>
              ALL OFF
            </button>
          </div>
        </div>

        {availableModels.length === 0 ? (
          <div className="retro-card" style={{ padding: '30px', textAlign: 'center', color: 'var(--text-dim)' }}>
            No models discovered yet. Enable an API provider above and click <strong style={{ color: 'var(--terminal-green)' }}>RE-SYNC</strong> in the sidebar.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {availableModels.map((m, idx) => {
              const isActive = visibleModels[m.name] !== false;
              const isLocal = m.provider === 'ollama' || m.provider === 'custom';
              return (
                <div key={idx}
                  className="retro-card"
                  style={{
                    margin: 0,
                    padding: '10px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    borderLeft: `3px solid ${isActive ? 'var(--terminal-green)' : 'var(--text-dim)'}`,
                    opacity: isActive ? 1 : 0.5,
                  }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', overflow: 'hidden' }}>
                    <span style={{
                      fontSize: '0.75rem',
                      padding: '2px 7px',
                      borderRadius: '3px',
                      border: '1px solid',
                      borderColor: isLocal ? 'var(--terminal-green)' : 'var(--terminal-amber)',
                      color: isLocal ? 'var(--terminal-green)' : 'var(--terminal-amber)',
                      flexShrink: 0
                    }}>{m.provider.toUpperCase()}</span>
                    <span style={{ fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.id}</span>
                  </div>
                  <div
                    className={`toggle-switch ${isActive ? 'on' : ''}`}
                    onClick={() => setVisibleModels(prev => ({ ...prev, [m.name]: !isActive }))}
                  ></div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
