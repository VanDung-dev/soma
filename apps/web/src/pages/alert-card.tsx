import { useEffect, useId, useRef, type ReactNode } from "react";
import { LineIcon } from "../icons";

type AlertAction = { label: string; onClick: () => void; primary?: boolean; disabled?: boolean };

export function AlertCard({ title, message, details, actions, onCancel, variant = "alert" }: {
  title: string;
  message: string;
  details?: ReactNode;
  actions: AlertAction[];
  onCancel: () => void;
  variant?: "alert" | "pending" | "success";
}) {
  const titleId = useId();
  const messageId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return <dialog ref={dialog} className="alert-card-dialog lesson-confirm-dialog" aria-labelledby={titleId} aria-describedby={messageId}
    onCancel={event => { event.preventDefault(); onCancel(); }}>
    <section className="hand-camera hand-camera-error" role={variant === "alert" ? "alert" : "status"}>
      <span className="hand-camera-error-symbol" data-variant={variant} aria-hidden="true">
        {variant === "pending" ? <span className="alert-card-spinner" />
          : <LineIcon name={variant === "success" ? "check-circle" : "alert-circle"} size={24} />}
      </span>
      <div className="hand-camera-error-message">
        <h2 id={titleId}>{title}</h2>
        <p id={messageId}>{message}</p>
        {details}
      </div>
      <div className="alert-card-actions lesson-confirm-actions">
        {actions.map((action, index) => <button key={index} type="button"
          className={action.primary ? "alert-card-button alert-card-primary hand-camera-error-retry" : "alert-card-button"}
          disabled={action.disabled} autoFocus={index === 0} onClick={action.onClick}>{action.label}</button>)}
      </div>
    </section>
  </dialog>;
}
