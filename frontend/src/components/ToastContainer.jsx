import { X, CheckCircle2, AlertTriangle, Info } from 'lucide-react';

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => {
        const Icon = t.type === 'error' ? AlertTriangle : (t.type === 'success' ? CheckCircle2 : Info);
        return (
          <div key={t.id} className={`toast-item toast-${t.type || 'info'}`}>
            <Icon size={16} className="toast-icon" />
            <span className="toast-msg">{t.message}</span>
            <button type="button" className="toast-close" onClick={() => onDismiss(t.id)} aria-label="Dismiss notification">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
