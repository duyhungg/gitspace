import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, Info, Terminal, X } from "lucide-react";

export interface ToastAction {
  label: string;
  variant?: "default" | "primary" | "danger";
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  kind: "success" | "error" | "info";
  message: string;
  actions?: ToastAction[];
}

const ToastCard: React.FC<{
  item: ToastItem;
  onDismiss: (id: number) => void;
  onOpenConsole?: () => void;
}> = ({ item, onDismiss, onOpenConsole }) => {
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (item.kind === "error" || hovered) return;
    const ms = item.actions && item.actions.length > 0 ? 5500 : 3400;
    const timer = window.setTimeout(() => onDismiss(item.id), ms);
    return () => window.clearTimeout(timer);
  }, [item, hovered, onDismiss]);

  return (
    <div
      className={`toast-card toast-card-${item.kind}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="toast-card-row">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, flex: 1, minWidth: 0 }}>
          {item.kind === "success" ? (
            <CheckCircle2 size={15} color="var(--green)" style={{ flexShrink: 0, marginTop: 1 }} />
          ) : item.kind === "error" ? (
            <AlertCircle size={15} color="var(--red)" style={{ flexShrink: 0, marginTop: 1 }} />
          ) : (
            <Info size={15} color="var(--accent)" style={{ flexShrink: 0, marginTop: 1 }} />
          )}
          <span className="toast-card-msg">{item.message}</span>
        </div>
        <button
          type="button"
          className="btn btn-xs btn-icon"
          title="Dismiss"
          onClick={() => onDismiss(item.id)}
        >
          <X size={11} />
        </button>
      </div>

      {(item.kind === "error" || (item.actions && item.actions.length > 0)) && (
        <div className="toast-card-actions">
          {item.actions?.map((act, idx) => (
            <button
              key={idx}
              type="button"
              className={`btn btn-xs ${
                act.variant === "primary"
                  ? "btn-primary"
                  : act.variant === "danger"
                  ? "btn-danger"
                  : ""
              }`}
              onClick={() => {
                act.onClick();
                onDismiss(item.id);
              }}
            >
              {act.label}
            </button>
          ))}
          {item.kind === "error" && (
            <>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => void navigator.clipboard?.writeText(item.message)}
              >
                <Copy size={10} />
                <span>Copy</span>
              </button>
              {onOpenConsole && (
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    onOpenConsole();
                    onDismiss(item.id);
                  }}
                >
                  <Terminal size={10} />
                  <span>Open Log</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const ToastStack: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  onOpenConsole?: () => void;
}> = ({ toasts, onDismiss, onOpenConsole }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-viewport" role="status" aria-live="polite">
      {toasts.map((item) => (
        <ToastCard
          key={item.id}
          item={item}
          onDismiss={onDismiss}
          onOpenConsole={onOpenConsole}
        />
      ))}
    </div>
  );
};
