import { useRef, useState } from 'react'
import { CODE_LENGTH, digitsOf } from '../../passwordResetValidation.js'

// Six boxes for the verification code. Typing a digit moves on to the next box, Backspace moves back,
// the arrow keys move around, and pasting (or a phone's one-time-code suggestion) fills all of them.
// onChange(digits) gets the digits entered so far, in order, without gaps. Remount (change `key`) to clear it.
export default function OtpInput({ onChange, disabled, invalid, labelId, describedBy }) {
  const [chars, setChars] = useState(() => Array(CODE_LENGTH).fill(''))
  const boxes = useRef([])

  const apply = (next, focus) => {
    setChars(next)
    onChange(next.join(''))
    if (focus !== undefined) boxes.current[Math.min(focus, CODE_LENGTH - 1)]?.focus()
  }
  // put `digits` into the boxes starting at `from`; the cursor goes after the last one placed
  const fill = (from, digits) => {
    const next = [...chars]
    for (let i = 0; i < digits.length && from + i < CODE_LENGTH; i += 1) next[from + i] = digits[i]
    apply(next, from + digits.length)
  }

  const change = (index) => (event) => {
    const digits = digitsOf(event.target.value)
    if (!digits) { // erased, or something that is not a digit
      const next = [...chars]
      next[index] = ''
      apply(next)
    } else if (digits.length === 1) {
      fill(index, digits)
    } else {
      fill(digits.length >= CODE_LENGTH ? 0 : index, digits) // a whole code (autofill) starts at the first box
    }
  }

  const keyDown = (index) => (event) => {
    if (event.key === 'Backspace' && !chars[index] && index > 0) {
      event.preventDefault()
      const next = [...chars]
      next[index - 1] = ''
      apply(next, index - 1)
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      boxes.current[index - 1]?.focus()
    } else if (event.key === 'ArrowRight' && index < CODE_LENGTH - 1) {
      event.preventDefault()
      boxes.current[index + 1]?.focus()
    }
  }

  const paste = (index) => (event) => {
    event.preventDefault()
    const digits = digitsOf(event.clipboardData.getData('text'))
    if (digits) fill(digits.length >= CODE_LENGTH ? 0 : index, digits)
  }

  return (
    <div className="otp" role="group" aria-labelledby={labelId} aria-describedby={describedBy}>
      {chars.map((char, index) => (
        <input key={index} ref={(el) => { boxes.current[index] = el }} className="otp-box" type="text"
          inputMode="numeric" pattern="[0-9]*" autoComplete={index === 0 ? 'one-time-code' : 'off'}
          value={char} disabled={disabled} aria-label={`Digit ${index + 1} of ${CODE_LENGTH}`}
          aria-invalid={invalid || undefined} data-autofocus={index === 0 || undefined}
          onChange={change(index)} onKeyDown={keyDown(index)} onPaste={paste(index)}
          onFocus={(event) => event.target.select()} />
      ))}
    </div>
  )
}
