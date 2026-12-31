import {CheckCircle2, AlertCircle} from 'lucide-react';
import {useEffect} from 'react';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'success' | 'error';
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({toast, onDismiss}: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, 3200);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const isError = toast.tone === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 left-1/2 z-50 w-[calc(100%-2.5rem)] max-w-sm -translate-x-1/2 lg:bottom-8"
    >
      <div
        className={`flex items-center gap-2.5 rounded-[14px] px-4 py-3 text-[14px] font-semibold ${
          isError
            ? 'bg-late-bg text-late-fg border border-late-fg/20'
            : 'bg-plum text-white'
        }`}
      >
        {isError ? (
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span className="leading-snug">{toast.text}</span>
      </div>
    </div>
  );
}
