import * as api from '../../../api.js'
import { classifyUrl } from '../../../safeUrl.js'
import { groupOf, LISTINGS } from '../../../sections.js'
import Modal from '../Modal.jsx'
import { BodyEditor, Field, ImageList, lines, MAX_DETAILS, orderProblem, Picker, SaveBar, useContentForm } from './editorParts.jsx'

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const ADDRESS_HELP = 'Start with / or use a full http:// or https:// address, without spaces.'

function startValues(item, settings, parent, section, group) {
  return {
    title: item?.title ?? '',
    slug: item?.slug ?? '',
    custom_url: item?.custom_url ?? '',
    subtitle: item?.subtitle ?? '',
    description: item?.description ?? '',
    body: item?.body ?? '',
    price: item?.price ?? '',
    details: (item?.details ?? []).join('\n'),
    images: (item?.images ?? []).map((i) => ({ image_id: i.image_id, url: i.url, caption: i.caption })),
    // a city or subcategory is always chosen: the one being managed, or the one the listing is filed under now
    attributes: { ...item?.attributes, ...(settings.group ? { [settings.group.key]: (item ? groupOf(section.id, item) : group || (section.id === 'car' ? 'Car Rental' : '')) || '' } : {}) },
    button_text: item?.button_text ?? '',
    button_url: item?.button_url ?? '',
    in_menu: item ? Boolean(item.in_menu) : settings.inMenu && Boolean(parent),
    visible: item?.visible ?? true,
    display_order: item ? String(item.display_order) : '',
  }
}

function problems(values, settings) {
  const errors = {}
  for (const f of settings.fields) if (f.required && !(values.attributes[f.key] ?? '').trim()) errors[f.key] = f.required
  if (!values.title.trim()) errors.title = 'Enter a name.'
  const slug = values.slug.trim().toLowerCase()
  if (slug && !SLUG.test(slug)) errors.slug = 'Use letters, digits and single hyphens, for example hill-station-package.'
  if (classifyUrl(values.custom_url.trim()) === 'unsafe' && values.custom_url.trim()) errors.custom_url = ADDRESS_HELP
  const url = values.button_url.trim()
  if (url && classifyUrl(url) === 'unsafe') errors.button_url = ADDRESS_HELP
  if (url && !values.button_text.trim()) errors.button_text = 'A button address needs a button label.'
  if (!url && values.button_text.trim()) errors.button_url = 'Say where the button leads, or remove its label.'
  const seats = (values.attributes.seats ?? '').trim()
  if (seats && !(/^\d+$/.test(seats) && Number(seats) >= 1 && Number(seats) <= 100)) errors.seats = 'Use a whole number from 1 to 100.'
  errors.display_order = orderProblem(values.display_order)
  if (lines(values.details).length > MAX_DETAILS) errors.details = `At most ${MAX_DETAILS} lines.`
  return errors
}

// Add a location, car, tour or service (`item` null), or edit one.
// `parent`: the section's menu in the navigation bar, if there is one.
export default function ItemEditor({ item, section, parent, group = '', notify, onUnauthorized, onSaved, onClose }) {
  const settings = LISTINGS[section.id]
  const payload = (values) => {
    const data = {
      section_type: 'item',
      title: values.title,
      slug: values.slug.trim().toLowerCase(),
      custom_url: values.custom_url.trim(),
      subtitle: values.subtitle,
      description: values.description,
      body: values.body,
      price: values.price,
      details: lines(values.details),
      images: values.images.map((i) => ({ image_id: i.image_id, caption: i.caption })),
      attributes: Object.fromEntries(settings.fields.map((f) => [f.key, (values.attributes[f.key] ?? '').trim()])),
      button_text: values.button_text,
      button_url: values.button_url.trim(),
      in_menu: Boolean(parent) && values.in_menu,
      visible: values.visible,
    }
    if (values.display_order.trim()) data.display_order = Number(values.display_order)
    return data
  }
  const form = useContentForm({
    stored: item, start: () => startValues(item, settings, parent, section, group), problems: (v) => problems(v, settings), payload,
    create: (data) => api.createContent({ ...data, section_name: section.id, page_key: '' }),
    update: api.updateContent, publish: api.publishContent, onSaved, onClose, onUnauthorized,
  })
  const { values, errors, set, bind, close, picking } = form
  const setDetail = (key, value) => set('attributes', { ...values.attributes, [key]: value })
  const title = picking ? 'Choose images' : item ? `Edit ${item.title}` : settings.add

  return (
    <Modal title={title} titleId="cms-editor-title" onClose={close} className="cms-modal">
      <Picker form={form} notify={notify} onUnauthorized={onUnauthorized} />
      <form className="menu-form cms-editor" hidden={Boolean(picking)} noValidate
        onSubmit={(e) => { e.preventDefault(); form.save('draft') }}>
        <Field id="cms-item-name" label="Name" error={errors.title}>
          <input type="text" maxLength={150} required data-autofocus {...bind('cms-item-name', 'title')} />
        </Field>
        <Field id="cms-subtitle" label="Heading (optional)" hint="A short line under the name.">
          <input type="text" maxLength={250} {...bind('cms-subtitle', 'subtitle')} />
        </Field>
        <Field id="cms-description" label="Short description" hint="Shown on its card and at the top of its page.">
          <textarea rows={3} maxLength={2000} {...bind('cms-description', 'description')} />
        </Field>
        <BodyEditor label="Full description" value={values.body} onChange={(v) => set('body', v)} />

        <ImageList form={form} featured />

        <div className="menu-form-row cms-two">
          <Field id="cms-price" label={section.id === 'car' ? 'Rental price' : 'Starting price'}
            hint="Shown as written, for example “From ₹2,500 a day”.">
            <input type="text" maxLength={60} {...bind('cms-price', 'price')} />
          </Field>
          <Field id="cms-details" label="Features (one per line)" error={errors.details} hint="Package contents, what is included…">
            <textarea rows={3} {...bind('cms-details', 'details')} />
          </Field>
        </div>

        {settings.fields.length > 0 && (
          <div className="menu-form-row cms-two">
            {settings.fields.map((f) => (
              <Field key={f.key} id={`cms-detail-${f.key}`} label={f.label} error={errors[f.key]}>
                {f.options
                  ? (
                    <select id={`cms-detail-${f.key}`} className="cms-input" aria-invalid={Boolean(errors[f.key])} value={values.attributes[f.key] ?? ''}
                      onChange={(e) => setDetail(f.key, e.target.value)}>
                      {/* a value written before this list existed stays selectable */}
                      {[...f.options, ...((values.attributes[f.key] ?? '') && !f.options.some(([v]) => v === values.attributes[f.key]) ? [[values.attributes[f.key], values.attributes[f.key]]] : [])]
                        .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  )
                  : (
                    <input id={`cms-detail-${f.key}`} type={f.type ?? 'text'} min={f.type ? 1 : undefined} max={f.type ? 100 : undefined}
                      maxLength={200} className="cms-input" value={values.attributes[f.key] ?? ''}
                      aria-invalid={Boolean(errors[f.key])} onChange={(e) => setDetail(f.key, e.target.value)} />
                  )}
              </Field>
            ))}
          </div>
        )}

        <div className="menu-form-row cms-two">
          <Field id="cms-slug" label="URL name (slug)" error={errors.slug}
            hint={`Its page is /${settings.prefix}/name. Empty makes one from the name.`}>
            <input type="text" maxLength={80} autoCapitalize="off" spellCheck={false} {...bind('cms-slug', 'slug')} />
          </Field>
          <Field id="cms-custom-url" label="Custom URL (optional)" error={errors.custom_url}
            hint="Another address for its page, or a full https:// link that “View Details” opens.">
            <input type="text" maxLength={500} autoCapitalize="off" spellCheck={false} {...bind('cms-custom-url', 'custom_url')} />
          </Field>
        </div>
        <div className="menu-form-row cms-two">
          <Field id="cms-button-text" label="Extra button label (optional)" error={errors.button_text}
            hint="The booking and quote buttons are on its page already.">
            <input type="text" maxLength={60} {...bind('cms-button-text', 'button_text')} />
          </Field>
          <Field id="cms-button-url" label="Extra button address" error={errors.button_url}>
            <input type="text" maxLength={500} autoCapitalize="off" spellCheck={false} {...bind('cms-button-url', 'button_url')} />
          </Field>
        </div>

        {parent && (
          <label className="cms-check">
            <input type="checkbox" checked={values.in_menu} onChange={(e) => set('in_menu', e.target.checked)} />
            {['car', 'location'].includes(section.id)
              ? 'Give it a page of its own in Menu Management (never an entry of the navigation bar)'
              : `Show in the ${parent.menu_name} menu of the navigation bar`}
          </label>
        )}
        <div className="menu-form-row cms-two">
          <label className="cms-check">
            <input type="checkbox" checked={values.visible} onChange={(e) => set('visible', e.target.checked)} />
            Active (visitors can see it once published)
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
