import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { config } from './config.js'

const COOKIE = 'najdah_admin'
const MAX_AGE_MS = 12 * 60 * 60 * 1000 // 12 hours

// In development without a SESSION_SECRET, use a throwaway one (logins reset on restart).
const secret = config.sessionSecret || randomBytes(32).toString('hex')

const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url')

const safeEqual = (a, b) => {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function checkPassword(password) {
  if (!config.adminPassword) return false
  return safeEqual(String(password ?? ''), config.adminPassword)
}

export function setSession(res) {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE_MS })).toString('base64url')
  res.cookie(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.isProd,
    maxAge: MAX_AGE_MS,
    path: '/',
  })
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' })
}

function readCookie(req) {
  const header = req.headers.cookie || ''
  const match = header.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))
  return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : ''
}

export function isLoggedIn(req) {
  const [payload, signature] = readCookie(req).split('.')
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return false
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now()
  } catch {
    return false
  }
}

export function requireAdmin(req, res, next) {
  if (isLoggedIn(req)) return next()
  res.status(401).json({ error: 'Please log in' })
}
