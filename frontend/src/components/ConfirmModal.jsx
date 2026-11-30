import { AlertTriangle } from 'lucide-react';

export default function ConfirmModal({ modal, onCancel }) {
  if (!modal || !modal.visible) return null;

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-content confirm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-modal-header">
          <AlertTriangle size={18} style={{ color: 'var(--accent-red)' }} />
          <h3>{modal.title || 'Confirm Action'}</h3>
        </div>
        <p className="confirm-modal-body">{modal.message}</p>
        <div className="confirm-modal-actions">
          <button type="button" className="retro-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="retro-btn btn-danger"
            onClick={() => {
              const fn = modal.onConfirm;
              onCancel();
              if (fn) fn();
            }}
          >
            {modal.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
