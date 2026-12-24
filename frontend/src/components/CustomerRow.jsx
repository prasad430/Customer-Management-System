import { EditIcon, MailFilledIcon, PhoneIcon, TrashIcon } from '../Icons.jsx'
import { displayId, isGeneratedId } from '../displayId.js'
import { classifyUrl } from '../safeUrl.js'

export default function CustomerRow({ customer: c, number, onEdit, onDelete }) {
  return (
    <tr>
      <td className="num-cell">{number}</td>
      <td className="id-cell">
        <span className={isGeneratedId(c.id) ? 'id-pill' : 'id-pill id-pill-own'} title={c.id}>
          {displayId(c.id)}
        </span>
      </td>
      <td>
        {/* the server sends an https link to the private bucket; anything else is never linked or loaded */}
        {classifyUrl(c.image_url) === 'external' ? (
          <a className="thumb-link" href={c.image_url} target="_blank" rel="noopener noreferrer">
            <img className="thumb" src={c.image_url} alt={`${c.name} avatar`} loading="lazy" />
          </a>
        ) : (
          <span className="no-image">—</span>
        )}
      </td>
      <td className="name-cell">{c.name}</td>
      <td>
        <span className="contact"><MailFilledIcon size={18} /><span>{c.email}</span></span>
      </td>
      <td>
        <span className="contact"><PhoneIcon size={18} /><span>{c.mobile}</span></span>
      </td>
      <td>
        <div className="actions">
          <button type="button" className="btn btn-edit" onClick={() => onEdit(c)}>
            <EditIcon size={16} />Edit
          </button>
          <button type="button" className="btn btn-danger" onClick={() => onDelete(c.id)}>
            <TrashIcon size={16} />Delete
          </button>
        </div>
      </td>
    </tr>
  )
}
