// A labelled form field of the public website, with its hint or error message.
export default function Field({ id, label, error, hint, wide, children }) {
  return (
    <div className={wide ? 'site-field site-field-wide' : 'site-field'}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <span className="site-field-hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="site-field-error" id={`${id}-err`} role="alert">{error}</span>}
    </div>
  )
}
