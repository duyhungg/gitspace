import React, { useEffect } from "react";

export interface ContextMenuEntry {
  id: string;
  label?: string;
  shortcut?: string;
  danger?: boolean;
  separator?: boolean;
  onClick?: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuEntry[];
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  items,
  onClose,
}) => {
  useEffect(() => {
    const handleDismiss = () => onClose();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("click", handleDismiss);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("click", handleDismiss);
      window.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  const clampedX = Math.min(x, Math.max(12, window.innerWidth - 245));
  const clampedY = Math.min(
    y,
    Math.max(12, window.innerHeight - items.length * 30 - 20)
  );

  return (
    <div
      className="context-menu"
      style={{ left: clampedX, top: clampedY }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) =>
        item.separator ? (
          <div key={item.id} className="context-menu-sep" />
        ) : (
          <button
            key={item.id}
            type="button"
            className={`context-menu-item ${item.danger ? "danger" : ""}`}
            onClick={() => {
              item.onClick?.();
              onClose();
            }}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: 10.5,
                  opacity: 0.65,
                }}
              >
                {item.shortcut}
              </span>
            )}
          </button>
        )
      )}
    </div>
  );
};
