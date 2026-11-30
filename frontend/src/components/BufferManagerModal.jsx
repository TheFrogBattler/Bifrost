export default function BufferManagerModal({
  visible,
  onClose,
  currentMessages,
  activeProject,
  onRemoveItem,
}) {
  if (!visible) return null;

  const attachedItems = currentMessages
    .map((m, idx) => ({ m, idx }))
    .filter(({ m }) => m.role === 'system' && typeof m.content === 'string' && m.content.startsWith('[SYS_INDEXER]: Attached file'));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ width: '500px', maxWidth: '90%' }}>
        <h2 style={{ marginTop: 0, color: 'var(--accent-red)' }}>Manage Context Buffer</h2>
        <p style={{ color: 'var(--text-dim)', fontSize: '0.88rem', marginBottom: '18px' }}>
          Selectively remove ingested files from the active workspace memory.
        </p>
        <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid var(--panel-border)', backgroundColor: 'var(--surface-1)', borderRadius: '4px', padding: '10px' }}>
          {attachedItems.length === 0 ? (
            <div style={{ color: 'var(--text-dim)', textAlign: 'center', padding: '20px' }}>Buffer is clear.</div>
          ) : (
            attachedItems.map(({ m, idx }) => {
              const match = m.content.match(/Attached file "(.*?)" \(([0-9]+) bytes, ([0-9]+) lines\)/);
              if (!match) return null;
              const name = match[1];
              const bytes = parseInt(match[2], 10);
              const lines = parseInt(match[3], 10);
              return (
                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px', borderBottom: '1px solid var(--panel-border)' }}>
                  <div>
                    <strong style={{ color: 'var(--terminal-green)' }}>{name}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>{bytes} bytes | {lines} lines</div>
                  </div>
                  <button
                    className="retro-btn btn-danger"
                    onClick={() => onRemoveItem(idx, bytes, lines, activeProject)}
                    style={{ fontSize: '0.78rem', padding: '3px 9px' }}
                  >
                    REMOVE
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '18px' }}>
          <button className="retro-btn" onClick={onClose}>DONE</button>
        </div>
      </div>
    </div>
  );
}
