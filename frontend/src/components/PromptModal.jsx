export default function PromptModal({ promptModal, setPromptModal, onSubmit }) {
  if (!promptModal.visible) return null;

  return (
    <div className="modal-overlay" onClick={() => setPromptModal(prev => ({ ...prev, visible: false }))}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ width: '420px', maxWidth: '100%', borderColor: 'var(--terminal-green)' }}>
        <h3 style={{ color: 'var(--terminal-green)', marginTop: 0 }}>{promptModal.title}</h3>
        <input
          type="text"
          value={promptModal.value}
          onChange={(e) => setPromptModal(prev => ({ ...prev, value: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSubmit();
            if (e.key === 'Escape') setPromptModal(prev => ({ ...prev, visible: false }));
          }}
          className="project-selector"
          style={{ width: '100%', maxWidth: '100%', marginBottom: '15px' }}
          autoFocus
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button className="retro-btn" onClick={() => setPromptModal(prev => ({ ...prev, visible: false }))}>CANCEL</button>
          <button className="retro-btn" style={{ borderColor: 'var(--terminal-green)', color: 'var(--terminal-green)' }} onClick={onSubmit}>OK</button>
        </div>
      </div>
    </div>
  );
}
