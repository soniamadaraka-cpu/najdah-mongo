import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { db } from '../db.js'
import { ACCOUNTS } from './donations.js'
import { checkPassword, setSession, clearSession, isLoggedIn, requireAdmin } from '../auth.js'
import { HttpError } from '../validate.js'

const router = Router()

// Slow down password guessing: 10 attempts per 15 minutes per visitor.
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false })

router.post('/login', loginLimit, (req, res) => {
  if (!checkPassword(req.body.password)) throw new HttpError(401, 'Wrong password')
  setSession(res)
  res.json({ ok: true })
})

router.post('/logout', (_req, res) => {
  clearSession(res)
  res.json({ ok: true })
})

router.get('/me', (req, res) => res.json({ loggedIn: isLoggedIn(req) }))

router.use(requireAdmin)

router.get('/stats', (_req, res) => {
  const one = (sql) => Object.values(db.prepare(sql).get())[0]
  res.json({
    unreadMessages: one('SELECT COUNT(*) FROM messages WHERE handled = 0'),
    subscribers: one('SELECT COUNT(*) FROM subscribers'),
    donationsPaid: one("SELECT COUNT(*) FROM donations WHERE status = 'paid'"),
    totals: db
      .prepare("SELECT currency, SUM(amount) AS total FROM donations WHERE status = 'paid' GROUP BY currency")
      .all(),
  })
})

router.get('/messages', (_req, res) => {
  res.json(db.prepare('SELECT * FROM messages ORDER BY handled ASC, created_at DESC LIMIT 500').all())
})

router.patch('/messages/:id', (req, res) => {
  const { changes } = db
    .prepare('UPDATE messages SET handled = ? WHERE id = ?')
    .run(req.body.handled ? 1 : 0, Number(req.params.id))
  if (!changes) throw new HttpError(404, 'Message not found')
  res.json({ ok: true })
})

router.delete('/messages/:id', (req, res) => {
  db.prepare('DELETE FROM messages WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true })
})

router.get('/subscribers', (_req, res) => {
  res.json(db.prepare('SELECT * FROM subscribers ORDER BY created_at DESC').all())
})

router.get('/subscribers.csv', (_req, res) => {
  const rows = db.prepare('SELECT email, created_at FROM subscribers ORDER BY created_at').all()
  const csv = ['email,subscribed_at', ...rows.map((r) => `"${r.email.replace(/"/g, '""')}",${r.created_at}`)].join('\n')
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="najdah-subscribers.csv"')
  res.send(csv)
})

router.delete('/subscribers/:id', (req, res) => {
  db.prepare('DELETE FROM subscribers WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true })
})

// Spreadsheet for the treasurer: every donation with its purpose and the M-Pesa account it was paid to,
// so it can be matched against the Paybill and bank statements.
router.get('/donations.csv', (_req, res) => {
  const rows = db.prepare('SELECT * FROM donations ORDER BY created_at').all()
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['date', 'status', 'purpose', 'mpesa_account', 'amount', 'currency', 'method', 'receipt', 'donor_name', 'phone', 'email', 'note']
  const lines = rows.map((d) =>
    [d.created_at, d.status, d.type, ACCOUNTS[d.type] ?? '', d.amount, d.currency, d.method === 'mpesa' ? 'M-Pesa' : 'Card', d.receipt, d.name, d.phone, d.email, d.note]
      .map(cell)
      .join(','),
  )
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="najdah-donations-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send('﻿' + [head.join(','), ...lines].join('\n')) // BOM so Excel shows names correctly
})

router.get('/donations', (_req, res) => {
  res.json(db.prepare('SELECT * FROM donations ORDER BY created_at DESC LIMIT 1000').all())
})

export default router
