import { PlusIcon, ChevronIcon, PersonArt, UserPlusIcon } from '../Icons.jsx'
import { displayId } from '../displayId.js'
import { IdField, ImageField, TextField, TEXT_FIELDS } from './FormFields.jsx'
import { useCustomerForm } from './useCustomerForm.js'

export default function AddCustomer({ onSubmit, onUpdate, editing, onCancelEdit, panelRef }) {
  const form = useCustomerForm({ editing, onSubmit, onUpdate })
  const isEditing = Boolean(editing)
  const label = form.submitting ? 'Saving…' : isEditing ? 'Update Customer' : 'Add Customer'

  const cancelEdit = () => {
    form.reset()
    onCancelEdit()
  }

  return (
    <section ref={panelRef} tabIndex={-1} className="glass panel form-panel" aria-labelledby="form-title">
      <div className="form-panel-body">
        <div className="form-left">
          <div className="gradient-bar add-bar">
            <span className="gradient-bar-icon"><UserPlusIcon size={36} /></span>
            <h2 className="gradient-bar-text" id="form-title">{isEditing ? 'Edit Customer' : 'Add Customer'}</h2>
          </div>

          <form onSubmit={form.handleSubmit} noValidate>
            <div className="form-grid">
              <IdField
                customer={editing}
                value={form.values.id}
                error={form.errors.id}
                onChange={form.setField('id')}
              />
              {TEXT_FIELDS.map((field) => (
                <TextField
                  key={field.id}
                  {...field}
                  value={form.values[field.id]}
                  error={form.errors[field.id]}
                  onChange={form.setField(field.id)}
                />
              ))}
              <ImageField
                file={form.image.file}
                fileError={form.image.fileError}
                fileInput={form.image.fileInput}
                onChange={form.image.handleFile}
              />
            </div>

            <div className="form-actions">
              <button type="submit" className="gradient-bar submit-bar" disabled={form.submitting}>
                <PlusIcon size={22} />
                <span className="submit-text">{label}</span>
                <span className="submit-arrow"><ChevronIcon size={14} /></span>
              </button>
              {isEditing && (
                <button type="button" className="cancel-edit" onClick={cancelEdit}>
                  Cancel editing · {displayId(editing.id)}
                </button>
              )}
              {form.image.preview && (
                <img className="preview" src={form.image.preview} alt="Image preview" />
              )}
            </div>
          </form>
        </div>

        <div className="form-right" aria-hidden="true">
          <PersonArt size={192} />
        </div>
      </div>
    </section>
  )
}
