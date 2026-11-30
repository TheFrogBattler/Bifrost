import { ChevronLeft } from 'lucide-react';
import { getModelFriendlyName } from '../utils/models';

export default function MultiAgentView({
  onBack,
  onOpenSettings,
  visibleAvailableModels,
  selectedParallelModels,
  setSelectedParallelModels,
  multiAgentMode,
  setMultiAgentMode,
  modelPersonalities,
  setModelPersonalities,
}) {
  return (
    <div className="settings-page" onClick={(e) => e.stopPropagation()}>
      <div className="page-header">
        <h2 className="page-title" style={{ color: 'var(--terminal-amber)' }}>Multi-Agent Responders</h2>
        <button className="retro-btn" onClick={onBack}>
          <ChevronLeft size={14} /> BACK TO WORKSPACE
        </button>
      </div>
      <div style={{ fontSize: '0.88rem', color: 'var(--text-dim)', marginBottom: '20px', lineHeight: '1.5' }}>
        Select which <strong style={{ color: 'var(--terminal-green)' }}>active models</strong> respond to each message. Only enabled models from <strong style={{ color: 'var(--terminal-amber)' }}>Settings & API</strong> appear here. Use <strong style={{ color: 'var(--text-light)' }}>@mentions</strong> in chat to target specific models.
      </div>

      {visibleAvailableModels.length === 0 ? (
        <div className="retro-card" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-dim)' }}>
          No active models. Go to <strong style={{ color: 'var(--terminal-amber)', cursor: 'pointer' }} onClick={onOpenSettings}>Settings & API</strong> and enable some models.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '18px', alignItems: 'center' }}>
            <button className="retro-btn" style={{ borderColor: 'var(--terminal-green)', color: 'var(--terminal-green)' }}
              onClick={() => setSelectedParallelModels(visibleAvailableModels.map(m => m.name))}>
              SELECT ALL
            </button>
            <button className="retro-btn"
              onClick={() => setSelectedParallelModels([])}>
              CLEAR ALL
            </button>
            <select
              value={multiAgentMode}
              onChange={(e) => setMultiAgentMode(e.target.value)}
              className="project-selector"
              title="Multi-agent execution mode"
            >
              <option value="sequential">Sequential (Turn-Taking)</option>
              <option value="parallel">Parallel (Concurrent Compare)</option>
            </select>
            <div style={{ marginLeft: 'auto', fontSize: '0.85rem', color: 'var(--terminal-green)', fontWeight: 700 }}>
              {selectedParallelModels.filter(name => visibleAvailableModels.some(m => m.name === name)).length} of {visibleAvailableModels.length} responding
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {visibleAvailableModels.map((m, idx) => {
              const isSelected = selectedParallelModels.includes(m.name);
              const friendly = getModelFriendlyName(m);
              const isLocal = m.provider === 'ollama' || m.provider === 'custom';
              return (
                <div key={idx}
                  className="retro-card"
                  onClick={() => {
                    if (isSelected) {
                      setSelectedParallelModels(prev => prev.filter(n => n !== m.name));
                    } else {
                      setSelectedParallelModels(prev => [...prev, m.name]);
                    }
                  }}
                  style={{
                    margin: 0,
                    padding: '12px 16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    cursor: 'pointer',
                    borderLeft: `3px solid ${isSelected ? 'var(--terminal-green)' : 'var(--panel-border)'}`,
                    backgroundColor: isSelected ? 'rgba(57,255,20,0.04)' : undefined,
                  }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', overflow: 'hidden' }}>
                    <div style={{
                      width: '20px', height: '20px',
                      borderRadius: '3px',
                      border: `1px solid ${isSelected ? 'var(--terminal-green)' : 'var(--text-dim)'}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      backgroundColor: isSelected ? 'rgba(57,255,20,0.15)' : 'transparent',
                      flexShrink: 0
                    }}>
                      {isSelected && <span style={{ color: 'var(--terminal-green)', fontWeight: 'bold', fontSize: '0.85rem' }}>✓</span>}
                    </div>
                    <div style={{ overflow: 'hidden' }}>
                      <div style={{ fontSize: '0.92rem', fontWeight: 700, color: isSelected ? 'var(--terminal-green)' : 'var(--text-light)' }}>
                        {friendly}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.id}
                      </div>
                    </div>
                  </div>
                  <span style={{
                    fontSize: '0.75rem', padding: '2px 8px',
                    borderRadius: '3px',
                    border: '1px solid',
                    borderColor: isLocal ? 'var(--terminal-green)' : 'var(--terminal-amber)',
                    color: isLocal ? 'var(--terminal-green)' : 'var(--terminal-amber)',
                    flexShrink: 0
                  }}>
                    {isLocal ? 'LOCAL' : 'CLOUD'}
                  </span>
                </div>
              );
            })}
          </div>

          {selectedParallelModels.length > 0 && (
            <div style={{ marginTop: '26px', borderTop: '1px solid var(--panel-border)', paddingTop: '18px' }}>
              <div className="card-title">RESPONDER PERSONALITIES</div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginBottom: '12px' }}>
                Optionally assign a custom personality prompt to each responding model.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {selectedParallelModels.map((name, i) => {
                  const m = visibleAvailableModels.find(v => v.name === name);
                  if (!m) return null;
                  return (
                    <div key={i} className="retro-card" style={{ margin: 0, padding: '10px 14px' }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--terminal-green)', marginBottom: '6px' }}>
                        {getModelFriendlyName(m)} <span style={{ fontSize: '0.78rem', fontWeight: 'normal', color: 'var(--text-dim)' }}>({m.id})</span>
                      </div>
                      <textarea
                        value={modelPersonalities[m.id] || ''}
                        onChange={(e) => setModelPersonalities(prev => ({ ...prev, [m.id]: e.target.value }))}
                        className="project-selector"
                        style={{ width: '100%', maxWidth: '100%', height: '58px', fontSize: '0.84rem', resize: 'vertical' }}
                        placeholder={`Custom personality for ${getModelFriendlyName(m)}... (e.g., "Be concise and technical")`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
