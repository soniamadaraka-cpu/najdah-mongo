import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { db } from '../db.js'
import { notify } from '../mail.js'
import * as v from '../validate.js'

export const SUBJECTS = ['Donations', 'Partnerships', 'Volunteering', 'Media', 'General']

const router = Router()

// Forms are public, so cap how often one visitor can submit.
const formLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false })

router.post('/contact', formLimit, async (req, res) => {
  // `website` is a hidden honeypot field: people never fill it, spam bots do.
  if (req.body.website) return res.json({ ok: true })

  const msg = {
    name: v.text(req.body.name, 'Name', { max: 120 }),
    email: v.email(req.body.email),
    subject: v.oneOf(req.body.subject, 'Subject', SUBJECTS),
    message: v.text(req.body.message, 'Message', { max: 5000 }),
  }
  db.prepare('INSERT INTO messages (name, email, subject, message) VALUES (?, ?, ?, ?)').run(
    msg.name,
    msg.email,
    msg.subject,
    msg.message,
  )

  await notify({
    subject: `[Website] ${msg.subject} — ${msg.name}`,
    replyTo: msg.email,
    text: `New message from the website contact form\n\nName: ${msg.name}\nEmail: ${msg.email}\nSubject: ${msg.subject}\n\n${msg.message}`,
  })
  res.status(201).json({ ok: true })
})

router.post('/newsletter', formLimit, (req, res) => {
  if (req.body.website) return res.json({ ok: true })
  const address = v.email(req.body.email)
  db.prepare('INSERT OR IGNORE INTO subscribers (email) VALUES (?)').run(address)
  res.status(201).json({ ok: true })
})

// Anyone can remove an address from the list. The reply is the same whether or not the address
// was subscribed, so this can't be used to find out who is on the list.
router.post('/newsletter/unsubscribe', formLimit, (req, res) => {
  const address = v.email(req.body.email)
  db.prepare('DELETE FROM subscribers WHERE email = ?').run(address)
  res.json({ ok: true })
})

export default router
