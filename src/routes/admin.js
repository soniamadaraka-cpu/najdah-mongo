import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { Donation, Message, Subscriber, isId } from '../db.js'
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

router.get('/stats', async (_req, res) => {
  const [unreadMessages, subscribers, donationsPaid, totals] = await Promise.all([
    Message.countDocuments({ handled: false }),
    Subscriber.countDocuments(),
    Donation.countDocuments({ status: 'paid' }),
    Donation.aggregate([
      { $match: { status: 'paid' } },
      { $group: { _id: '$currency', total: { $sum: '$amount' } } },
      { $project: { _id: 0, currency: '$_id', total: 1 } },
    ]),
  ])
  res.json({ unreadMessages, subscribers, donationsPaid, totals })
})

// Odd ids answer "not found" instead of crashing
const checkId = (id, what) => {
  if (!isId(id)) throw new HttpError(404, `${what} not found`)
  return id
}

router.get('/messages', async (_req, res) => {
  res.json(await Message.find().sort({ handled: 1, created_at: -1 }).limit(500))
})

router.patch('/messages/:id', async (req, res) => {
  const found = await Message.findByIdAndUpdate(checkId(req.params.id, 'Message'), { handled: Boolean(req.body.handled) })
  if (!found) throw new HttpError(404, 'Message not found')
  res.json({ ok: true })
})

router.delete('/messages/:id', async (req, res) => {
  await Message.findByIdAndDelete(checkId(req.params.id, 'Message'))
  res.json({ ok: true })
})

router.get('/subscribers', async (_req, res) => {
  res.json(await Subscriber.find().sort({ created_at: -1 }))
})

// "2026-10-16 09:30:40", the format the spreadsheets used before
const isoDate = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 19) : '')

router.get('/subscribers.csv', async (_req, res) => {
  const rows = await Subscriber.find().sort({ created_at: 1 }).lean()
  const csv = ['email,subscribed_at', ...rows.map((r) => `"${r.email.replace(/"/g, '""')}",${isoDate(r.created_at)}`)].join('\n')
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="najdah-subscribers.csv"')
  res.send(csv)
})

router.delete('/subscribers/:id', async (req, res) => {
  await Subscriber.findByIdAndDelete(checkId(req.params.id, 'Subscriber'))
  res.json({ ok: true })
})

// Spreadsheet for the treasurer: every donation with its purpose and the M-Pesa account it was paid to,
// so it can be matched against the Paybill and bank statements.
router.get('/donations.csv', async (_req, res) => {
  const rows = await Donation.find().sort({ created_at: 1 }).lean()
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['date', 'status', 'purpose', 'mpesa_account', 'amount', 'currency', 'method', 'receipt', 'donor_name', 'phone', 'email', 'note']
  const lines = rows.map((d) =>
    [isoDate(d.created_at), d.status, d.type, ACCOUNTS[d.type] ?? '', d.amount, d.currency, d.method === 'mpesa' ? 'M-Pesa' : 'Card', d.receipt, d.name, d.phone, d.email, d.note]
      .map(cell)
      .join(','),
  )
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="najdah-donations-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send('﻿' + [head.join(','), ...lines].join('\n')) // BOM so Excel shows names correctly
})

router.get('/donations', async (_req, res) => {
  res.json(await Donation.find().sort({ created_at: -1 }).limit(1000))
})

export default router
