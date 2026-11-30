import { ChevronLeft, Folder, Trash2, Upload } from 'lucide-react';

export default function DatasetsView({
  onBack,
  datasetFileInputRef,
  handleDatasetFileUpload,
  isUploadingDataset,
  datasets,
  selectedDatasetId,
  setSelectedDatasetId,
  activeRagDatasetIds,
  toggleRagDataset,
  handleDeleteDataset,
  isValidatingDataset,
  triggerDatasetValidate,
  datasetVectors,
}) {
  return (
    <div className="settings-page" onClick={(e) => e.stopPropagation()}>
      <div className="page-header">
        <h2 className="page-title">Dataset & RAG Manager</h2>
        <button className="retro-btn" onClick={onBack}>
          <ChevronLeft size={14} /> BACK TO WORKSPACE
        </button>
      </div>

      <div className="custom-grid">
        <div className="retro-card">
          <div className="card-title">Upload Dataset (.CSV, .JSONL, .JSON, .TXT, .MD, .PDF)</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px', alignItems: 'center', justifyContent: 'center', border: '1px dashed var(--panel-border)', borderRadius: '6px', padding: '26px', backgroundColor: 'var(--bg-dark-blue)' }}>
            <Upload size={28} style={{ color: 'var(--terminal-green)' }} />
            <span style={{ color: 'var(--text-dim)', fontSize: '0.84rem', textAlign: 'center' }}>
              Select a file to parse & index for local RAG or fine-tuning
            </span>
            <input
              type="file"
              ref={datasetFileInputRef}
              onChange={handleDatasetFileUpload}
              style={{ display: 'none' }}
              accept=".csv,.jsonl,.json,.txt,.md,.pdf"
            />
            <button
              className="retro-btn"
              onClick={() => datasetFileInputRef.current?.click()}
              disabled={isUploadingDataset}
              style={{ borderColor: 'var(--terminal-green)', color: 'var(--terminal-green)' }}
            >
              {isUploadingDataset ? 'Uploading...' : 'Upload File'}
            </button>
          </div>
        </div>

        <div className="retro-card">
          <div className="card-title">Staged Datasets</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
            {datasets.length === 0 ? (
              <div style={{ color: 'var(--text-dim)', padding: '10px' }}>No datasets found. Upload one to get started.</div>
            ) : (
              datasets.map(d => {
                const isRagActive = activeRagDatasetIds.includes(d.id);
                return (
                  <div key={d.id}
                    className={`project-nav-item ${selectedDatasetId === d.id ? 'active' : ''}`}
                    onClick={() => setSelectedDatasetId(d.id)}
                    style={{ display: 'block', padding: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, gap: '8px', alignItems: 'center' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Folder size={14} style={{ color: 'var(--terminal-amber)' }} /> {d.name} ({d.size})
                      </span>
                      <span style={{ fontSize: '0.78rem', color: d.status === 'VALIDATED' ? 'var(--terminal-green)' : (d.status === 'ERROR' ? 'var(--accent-red)' : 'var(--terminal-amber)') }}>
                        [{d.status}]
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: '4px' }}>
                      Rows: {(d.rows || 0).toLocaleString()} | Chunks: {d.chunksCount || 0} | Index: {d.embeddingModel || 'pending'}
                    </div>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }} onClick={(e) => e.stopPropagation()}>
                      <button
                        className="retro-btn"
                        onClick={() => toggleRagDataset(d.id)}
                        style={{
                          fontSize: '0.76rem',
                          padding: '3px 9px',
                          borderColor: isRagActive ? 'var(--terminal-green)' : 'var(--panel-border)',
                          color: isRagActive ? 'var(--terminal-green)' : 'var(--text-dim)'
                        }}
                      >
                        {isRagActive ? 'RAG: ON' : 'RAG: OFF'}
                      </button>
                      <button
                        className="retro-btn btn-danger"
                        onClick={() => handleDeleteDataset(d.id)}
                        style={{ fontSize: '0.76rem', padding: '3px 9px' }}
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {selectedDatasetId && (
        <div className="retro-card" style={{ marginTop: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div className="card-title" style={{ color: 'var(--terminal-green)', margin: 0 }}>
              // Inspect Chunks & Embeddings: {datasets.find(d => d.id === selectedDatasetId)?.name}
            </div>
            <button className="retro-btn"
              disabled={isValidatingDataset}
              onClick={() => triggerDatasetValidate(selectedDatasetId)}
              style={{ borderColor: 'var(--terminal-green)', color: 'var(--terminal-green)' }}>
              {isValidatingDataset ? 'Indexing...' : (datasets.find(d => d.id === selectedDatasetId)?.status === 'VALIDATED' ? 'Re-Index & Validate' : 'Validate & Index')}
            </button>
          </div>

          <div className="terminal-console">
            {datasetVectors.length === 0 ? (
              <div>Loading records...</div>
            ) : (
              datasetVectors.map((vl, idx) => (
                <div key={idx} style={{ color: 'var(--terminal-green)' }}>{vl}</div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
