import { ChevronLeft } from 'lucide-react';

export default function ServicesView({
  onBack,
  systemServices,
  dockerStatusInfo,
  toggleDockerContainer,
}) {
  return (
    <div className="settings-page" onClick={(e) => e.stopPropagation()}>
      <div className="page-header">
        <h2 className="page-title">System Services & Containers</h2>
        <button className="retro-btn" onClick={onBack}>
          <ChevronLeft size={14} /> BACK TO WORKSPACE
        </button>
      </div>

      <div className="retro-card" style={{ maxWidth: '1080px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div className="card-title" style={{ margin: 0 }}>Live Local Engines & Docker</div>
          <span style={{ fontSize: '0.82rem', color: dockerStatusInfo.available ? 'var(--terminal-green)' : 'var(--text-dim)' }}>
            Docker: {dockerStatusInfo.available ? 'Connected' : (dockerStatusInfo.error || 'Unavailable')}
          </span>
        </div>

        <table style={{ width: '100%', textAlign: 'left', fontSize: '0.86rem', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ color: 'var(--text-dim)', borderBottom: '1px solid var(--panel-border)' }}>
              <th style={{ padding: '10px' }}>Service</th>
              <th style={{ padding: '10px' }}>Runtime</th>
              <th style={{ padding: '10px' }}>Port</th>
              <th style={{ padding: '10px' }}>CPU / Mem</th>
              <th style={{ padding: '10px' }}>Detail</th>
              <th style={{ padding: '10px' }}>Status</th>
              <th style={{ padding: '10px', textAlign: 'center' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {systemServices.map(c => (
              <tr key={c.id} style={{ borderBottom: '1px solid var(--panel-border)', backgroundColor: c.status === 'RUNNING' ? 'transparent' : 'rgba(255, 0, 85, 0.03)' }}>
                <td style={{ padding: '10px', fontWeight: 700 }}>{c.id}</td>
                <td style={{ padding: '10px', color: 'var(--text-dim)' }}>{c.image}</td>
                <td style={{ padding: '10px' }}>{c.ports}</td>
                <td style={{ padding: '10px', color: c.status === 'RUNNING' ? 'var(--terminal-green)' : 'var(--text-dim)' }}>
                  {c.cpu}{c.memory && c.memory !== '-' ? ` / ${c.memory}` : ''}
                </td>
                <td style={{ padding: '10px', color: 'var(--text-dim)', fontSize: '0.82rem' }}>{c.detail || '-'}</td>
                <td style={{ padding: '10px', color: c.status === 'RUNNING' ? 'var(--terminal-green)' : 'var(--accent-red)', fontWeight: 700 }}>
                  [{c.status}]
                </td>
                <td style={{ padding: '10px', textAlign: 'center' }}>
                  {c.controllable ? (
                    <button className="retro-btn"
                      onClick={() => toggleDockerContainer(c.id)}
                      style={{ margin: '0 auto', fontSize: '0.78rem', padding: '4px 10px', borderColor: c.status === 'RUNNING' ? 'var(--accent-red)' : 'var(--terminal-green)', color: c.status === 'RUNNING' ? 'var(--accent-red)' : 'var(--terminal-green)' }}>
                      {c.status === 'RUNNING' ? 'Stop' : 'Start'}
                    </button>
                  ) : (
                    <span style={{ color: 'var(--text-dim)', fontSize: '0.78rem' }}>Auto</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
