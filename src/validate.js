export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function text(value, field, { max = 200, required = true } = {}) {
  const v = typeof value === 'string' ? value.trim() : ''
  if (required && !v) throw new HttpError(400, `${field} is required`)
  if (v.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters)`)
  return v
}

export function email(value, { required = true } = {}) {
  const v = text(value, 'Email', { max: 254, required })
  if (v && !EMAIL.test(v)) throw new HttpError(400, 'Please enter a valid email address')
  return v.toLowerCase()
}

export function oneOf(value, field, options) {
  if (!options.includes(value)) throw new HttpError(400, `${field} must be one of: ${options.join(', ')}`)
  return value
}

export function wholeAmount(value, { min, max }) {
  const n = Number(value)
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `Amount must be a whole number between ${min} and ${max.toLocaleString()}`)
  }
  return n
}

// Accepts 07XXXXXXXX, 01XXXXXXXX, 7XXXXXXXX, +2547XXXXXXXX, 2547XXXXXXXX → 2547XXXXXXXX
export function kenyanPhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  const local = digits.replace(/^(254|0)/, '')
  if (!/^[17]\d{8}$/.test(local)) throw new HttpError(400, 'Please enter a valid Safaricom number, e.g. 0712 345 678')
  return `254${local}`
}
