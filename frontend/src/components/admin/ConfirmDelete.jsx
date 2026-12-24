import { TrashIcon } from '../../Icons.jsx'
import Modal from './Modal.jsx'

// Asks before something is deleted for good (or, with `danger={false}`, before another change that
// needs a yes). `children` says what will happen.
export default function ConfirmDelete({ title, confirmLabel, busyLabel = 'Deleting…', busy, onConfirm, onCancel, danger = true, children }) {
  return (
    <Modal title={title} titleId="confirm-title" role="alertdialog" onClose={busy ? () => {} : onCancel}>
      <p className="modal-text">{children}</p>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" data-autofocus onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-save'} onClick={onConfirm} disabled={busy}>
          {danger && <TrashIcon size={16} />}{busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
