import { CloudUpIcon, HashIcon, MailFilledIcon, PhoneIcon, UserIcon } from '../Icons.jsx'
import { displayId } from '../displayId.js'
import { ALLOWED_TYPES } from '../validation.js'

export const TEXT_FIELDS = [
  { id: 'name', label: 'Customer Name', type: 'text', placeholder: 'Enter name', Icon: UserIcon },
  { id: 'email', label: 'Email', type: 'email', placeholder: 'Enter email', Icon: MailFilledIcon },
  { id: 'mobile', label: 'Mobile', type: 'tel', placeholder: 'Enter mobile number', Icon: PhoneIcon },
]

// Typed by the user for a new customer, or left empty to have one generated.
// Locked while editing: the id is the record's key and cannot be changed.
export function IdField({ customer, value, error, onChange }) {
  const locked = Boolean(customer)
  return (
    <div className="field">
      <label htmlFor="customer-id">ID</label>
      <div className="input-wrap">
        <span className="input-icon"><HashIcon /></span>
        <input
          id="customer-id" type="text" readOnly={locked}
          value={locked ? displayId(customer.id) : value}
          onChange={onChange}
          placeholder="Auto if empty"
          title={locked ? `${customer.id} (an ID cannot be changed)` : 'Type your own ID, or leave empty'}
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'customer-id-err' : undefined}
        />
      </div>
      {error && <span className="field-error" id="customer-id-err" role="alert">{error}</span>}
    </div>
  )
}

export function TextField({ id, label, type, placeholder, Icon, value, error, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <span className="input-icon"><Icon /></span>
        <input
          id={id} type={type} value={value} onChange={onChange}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-err` : undefined}
          required
        />
      </div>
      {error && <span className="field-error" id={`${id}-err`} role="alert">{error}</span>}
    </div>
  )
}

export function ImageField({ file, fileError, fileInput, onChange }) {
  return (
    <div className="field">
      <label htmlFor="image">Choose Image</label>
      <div className="file-wrap">
        <input
          id="image" ref={fileInput} type="file"
          accept={ALLOWED_TYPES.join(',')} onChange={onChange}
          aria-describedby={fileError ? 'image-err' : undefined}
          className="sr-only"
        />
        <label htmlFor="image" className="file-button">
          <span className="file-button-icon"><CloudUpIcon size={20} /></span>
          Choose File
        </label>
        <span className="file-name" title={file?.name}>
          {file ? file.name : 'No file chosen'}
        </span>
      </div>
      {fileError && <span className="field-error" id="image-err" role="alert">{fileError}</span>}
    </div>
  )
}
