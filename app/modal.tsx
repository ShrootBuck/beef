import { X } from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

export function Modal({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector("input")?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      closedby="any"
      onClose={close}
      aria-labelledby="modal-title"
    >
      <button
        type="button"
        aria-label="Close"
        className="icon dismiss"
        onClick={() => ref.current?.close()}
      >
        <X />
      </button>
      {children}
    </dialog>
  );
}

export function ConfirmAction({
  question,
  description,
  actionLabel,
  onConfirm,
  ...button
}: Omit<ComponentProps<"button">, "type" | "onClick"> & {
  question: string;
  description: string;
  actionLabel: string;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" {...button} onClick={() => setOpen(true)} />
      {open && (
        <Modal close={() => setOpen(false)}>
          <h2 id="modal-title">{question}</h2>
          <p>{description}</p>
          <form method="dialog" className="actions confirm-actions">
            <button type="submit" className="secondary">
              Cancel
            </button>
            <button
              type="submit"
              className="primary"
              disabled={button.disabled}
              onClick={onConfirm}
            >
              {actionLabel}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
