import { useId, useRef } from 'react';
import { useSubmit } from '../hooks/useSubmit.js';
import { ErrorNotice } from './Feedback.jsx';

/** A button that asks before doing something that cannot be undone. */
export default function ConfirmButton({
  label,
  title,
  message,
  onConfirm,
  className = 'button button-danger',
}) {
  const dialog = useRef(null);
  const titleId = useId();
  const { submit, busy, error } = useSubmit(async () => {
    await onConfirm();
    // The whole component may be gone by now, along with the deleted item.
    dialog.current?.close();
  });

  return (
    <>
      <button type="button" className={className} onClick={() => dialog.current.showModal()}>
        {label}
      </button>
      <dialog ref={dialog} aria-labelledby={titleId}>
        <form onSubmit={submit}>
          <h2 id={titleId}>{title}</h2>
          <p>{message}</p>
          <ErrorNotice error={error} />
          <div className="actions actions-end">
            <button type="button" className="button" onClick={() => dialog.current.close()}>
              Cancel
            </button>
            <button type="submit" className="button button-danger" disabled={busy}>
              {label}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
