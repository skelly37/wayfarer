import { useEffect } from "react";
import type { ReactNode } from "react";
import { t } from "../i18n";

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Desktop/tablet: centered dialog with backdrop (max-width 800px), ✕, Esc and backdrop click close.
 * Mobile (<768px, via CSS): full-screen sheet with sticky top bar and "← Back".
 * Closing is delegated to `onClose` (pages tie it to the `?detail=` URL param so browser Back works).
 */
export function Modal({ title, onClose, children }: Props) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="modal-bar">
          <button className="modal-back" onClick={onClose}>
            ← {t("nav.back")}
          </button>
          <h2>{title}</h2>
          <button className="modal-close" onClick={onClose} aria-label={t("common.close")}>
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
