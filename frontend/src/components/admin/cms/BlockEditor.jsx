import * as api from '../../../api.js'
import { BLOCK_TYPES } from '../../../sections.js'
import { classifyUrl } from '../../../safeUrl.js'
import Modal from '../Modal.jsx'
import { BodyEditor, Field, ImageList, lines, MAX_DETAILS, orderProblem, Picker, SaveBar, useContentForm } from './editorParts.jsx'

const startValues = (block, defaultType) => ({
  section_type: block?.section_type ?? defaultType,
  title: block?.title ?? '',
  subtitle: block?.subtitle ?? '',
  description: block?.description ?? '',
  body: block?.body ?? '',
  button_text: block?.button_text ?? '',
  button_url: block?.button_url ?? '',
  price: block?.price ?? '',
  details: (block?.details ?? []).join('\n'),
  // { image_id, url, caption }
  images: (block?.images ?? []).map((i) => ({ image_id: i.image_id, url: i.url, caption: i.caption })),
  background: block?.background_image ?? null,
  visible: block?.visible ?? true,
  display_order: block ? String(block.display_order) : '',
})

// What is sent to the server.
function payload(values) {
  const data = {
    section_type: values.section_type,
    title: values.title,
    subtitle: values.subtitle,
    description: values.description,
    body: values.body,
    button_text: values.button_text,
    button_url: values.button_url.trim(),
    price: values.price,
    details: lines(values.details),
    images: values.images.map((i) => ({ image_id: i.image_id, caption: i.caption })),
    background_image_id: values.background?.image_id ?? '',
    visible: values.visible,
  }
  if (values.display_order.trim()) data.display_order = Number(values.display_order)
  return data
}

function problems(values, formButton) {
  const errors = {}
  const url = values.button_url.trim()
  if (url && classifyUrl(url) === 'unsafe') {
    errors.button_url = 'Start with / (for example /book-now) or use a full http:// or https:// address, without spaces.'
  }
  if (url && !values.button_text.trim()) errors.button_text = 'A button address needs a button label.'
  if (!url && values.button_text.trim() && !formButton) errors.button_url = 'Say where the button leads, or remove its label.'
  errors.display_order = orderProblem(values.display_order)
  if (lines(values.details).length > MAX_DETAILS) errors.details = `At most ${MAX_DETAILS} lines.`
  return errors
}

// Add a block to a page (`block` null) or edit one. onSaved(block, what) with what: 'draft' | 'publish' | 'preview'.
export default function BlockEditor({ block, section, pageKey, pageName, defaultType = 'text', notify, onUnauthorized, onSaved, onClose }) {
  // on the booking and quote pages the page heading's button label names the form's send button
  const isFormButton = (v) => v.section_type === 'hero' && (section === 'book' || section === 'quote') && !pageKey
  const form = useContentForm({
    stored: block, start: () => startValues(block, defaultType), problems: (v) => problems(v, isFormButton(v)), payload,
    create: (data) => api.createContent({ ...data, section_name: section, page_key: pageKey }),
    update: api.updateContent, publish: api.publishContent, onSaved, onClose, onUnauthorized,
  })
  const { values, errors, set, bind, close, picking, openPicker } = form
  const formButton = isFormButton(values)
  const type = BLOCK_TYPES.find((t) => t.value === values.section_type)

  const title = picking ? 'Choose images' : `${block ? 'Edit' : 'Add'} content: ${pageName}`

  return (
    <Modal title={title} titleId="cms-editor-title" onClose={close} className="cms-modal">
      <Picker form={form} notify={notify} onUnauthorized={onUnauthorized} />
      <form className="menu-form cms-editor" hidden={Boolean(picking)} noValidate
        onSubmit={(e) => { e.preventDefault(); form.save('draft') }}>
        <Field id="cms-type" label="Kind of content" hint={type?.hint}>
          <select {...bind('cms-type', 'section_type')} data-autofocus>
            {BLOCK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Field>
        <Field id="cms-heading" label="Heading">
          <input type="text" maxLength={150} {...bind('cms-heading', 'title')} />
        </Field>
        <Field id="cms-subtitle" label="Subheading">
          <input type="text" maxLength={250} {...bind('cms-subtitle', 'subtitle')} />
        </Field>
        <Field id="cms-description" label="Description" hint="Leave an empty line to start a new paragraph.">
          <textarea rows={4} maxLength={2000} {...bind('cms-description', 'description')} />
        </Field>
        <BodyEditor value={values.body} onChange={(v) => set('body', v)} />

        <div className="menu-form-row cms-two">
          <Field id="cms-button-text" label="Button label" error={errors.button_text}
            hint={formButton ? 'Without an address, this names the form’s send button.' : undefined}>
            <input type="text" maxLength={60} {...bind('cms-button-text', 'button_text')} />
          </Field>
          <Field id="cms-button-url" label="Button address" error={errors.button_url} hint="/book-now or a full https:// address">
            <input type="text" maxLength={500} autoCapitalize="off" spellCheck={false} {...bind('cms-button-url', 'button_url')} />
          </Field>
        </div>
        <div className="menu-form-row cms-two">
          <Field id="cms-price" label="Price (optional)" hint="Shown as written, for example “From ₹2,500 a day”.">
            <input type="text" maxLength={60} {...bind('cms-price', 'price')} />
          </Field>
          <Field id="cms-details" label="Details (one per line)" error={errors.details} hint="Package contents, features…">
            <textarea rows={3} {...bind('cms-details', 'details')} />
          </Field>
        </div>

        <ImageList form={form} />

        <fieldset className="cms-fieldset">
          <legend>Background image</legend>
          {values.background && <img className="cms-background" src={values.background.url} alt="Chosen background" />}
          <span className="cms-row-actions">
            <button type="button" className="btn btn-ghost" onClick={() => openPicker({ kind: 'background' })}>
              {values.background ? 'Replace background' : 'Choose background'}
            </button>
            {values.background && <button type="button" className="btn btn-danger" onClick={() => set('background', null)}>Remove background</button>}
          </span>
        </fieldset>

        <div className="menu-form-row cms-two">
          <label className="cms-check">
            <input type="checkbox" checked={values.visible} onChange={(e) => set('visible', e.target.checked)} />
            Visible on the website
          </label>
          <Field id="cms-order" label="Display order" error={errors.display_order} hint="Smaller numbers come first. Empty puts it last.">
            <input type="number" min="0" max="9999" step="1" {...bind('cms-order', 'display_order')} />
          </Field>
        </div>

        <SaveBar form={form} />
      </form>
    </Modal>
  )
}
