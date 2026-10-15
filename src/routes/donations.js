import express, { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { db } from '../db.js'
import { config, mpesaEnabled, stripeEnabled } from '../config.js'
import { notify } from '../mail.js'
import * as v from '../validate.js'
import { stkPush, parseCallback } from '../payments/mpesa.js'
import { createCheckout, verifyWebhook } from '../payments/stripe.js'

// Each type has the M-Pesa account name Najdah sees on the payment (max 12 characters).
// Keep in step with GIVING_TYPES in the website (najdah-website/src/data/giving.js).
export const ACCOUNTS = {
  Sadaqah: 'SADAQAH',
  Zakat: 'ZAKAT',
  Qurbani: 'QURBANI',
  'Humanitarian Relief': 'RELIEF',
  'Orphan Support': 'ORPHANS',
  General: 'GENERAL',
}
export const DONATION_TYPES = Object.keys(ACCOUNTS)

const router = Router()
const payLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false })

function markDonation(where, value, { status, receipt, note }) {
  const row = db.prepare(`SELECT * FROM donations WHERE ${where} = ?`).get(value)
  if (!row || row.status === 'paid') return row // never downgrade a completed donation
  db.prepare(
    "UPDATE donations SET status = ?, receipt = COALESCE(?, receipt), note = ?, updated_at = datetime('now') WHERE id = ?",
  ).run(status, receipt ?? null, note ?? null, row.id)
  if (status === 'paid') {
    notify({
      subject: `[Website] New donation: ${row.currency} ${row.amount} (${row.type})`,
      text: `A donation was completed.\n\nMethod: ${row.method}\nType: ${row.type}\nAmount: ${row.currency} ${row.amount}\nName: ${row.name || '—'}\nEmail: ${row.email || '—'}\nPhone: ${row.phone || '—'}\nReceipt: ${receipt || '—'}`,
    })
  }
  return row
}

// Tells the donate page which payment methods are switched on.
router.get('/options', (_req, res) => {
  res.json({
    types: DONATION_TYPES,
    mpesa: mpesaEnabled(),
    card: stripeEnabled() ? { currency: config.stripe.currency.toUpperCase() } : false,
  })
})

router.post('/mpesa', payLimit, async (req, res) => {
  if (!mpesaEnabled()) throw new v.HttpError(503, 'M-Pesa donations are not switched on yet')
  const type = v.oneOf(req.body.type, 'Donation type', DONATION_TYPES)
  const amount = v.wholeAmount(req.body.amount, { min: 10, max: 250000 })
  const phone = v.kenyanPhone(req.body.phone)
  const name = v.text(req.body.name, 'Name', { max: 120, required: false })

  const { lastInsertRowid: id } = db
    .prepare("INSERT INTO donations (method, type, amount, currency, phone, name) VALUES ('mpesa', ?, ?, 'KES', ?, ?)")
    .run(type, amount, phone, name || null)

  try {
    const checkoutId = await stkPush({ phone, amount, reference: ACCOUNTS[type], description: type })
    db.prepare('UPDATE donations SET provider_ref = ? WHERE id = ?').run(checkoutId, id)
  } catch (err) {
    markDonation('id', id, { status: 'failed', note: err.message })
    throw err
  }
  res.status(201).json({ id: Number(id) })
})

// Safaricom calls this with the result of the PIN prompt.
router.post('/mpesa/callback', (req, res) => {
  if (!config.mpesa.callbackToken || req.query.token !== config.mpesa.callbackToken) {
    return res.status(403).json({ ResultCode: 1, ResultDesc: 'Rejected' })
  }
  const result = parseCallback(req.body)
  if (result) {
    markDonation('provider_ref', result.checkoutId, {
      status: result.paid ? 'paid' : 'failed',
      receipt: result.receipt,
      note: result.note,
    })
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' })
})

router.post('/card', payLimit, async (req, res) => {
  if (!stripeEnabled()) throw new v.HttpError(503, 'Card donations are not switched on yet')
  const type = v.oneOf(req.body.type, 'Donation type', DONATION_TYPES)
  const amount = v.wholeAmount(req.body.amount, { min: 1, max: 50000 })
  const email = v.email(req.body.email, { required: false })
  const name = v.text(req.body.name, 'Name', { max: 120, required: false })

  const { lastInsertRowid: id } = db
    .prepare("INSERT INTO donations (method, type, amount, currency, email, name) VALUES ('card', ?, ?, ?, ?, ?)")
    .run(type, amount, config.stripe.currency.toUpperCase(), email || null, name || null)

  try {
    const { sessionId, url } = await createCheckout({ donationId: Number(id), amount, type, email })
    db.prepare('UPDATE donations SET provider_ref = ? WHERE id = ?').run(sessionId, id)
    res.status(201).json({ id: Number(id), url })
  } catch (err) {
    markDonation('id', id, { status: 'failed', note: err.message })
    throw err
  }
})

// Stripe calls this when a checkout completes. Needs the raw body to verify the signature.
router.post('/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const event = config.stripe.webhookSecret && verifyWebhook(req.body.toString('utf8'), req.headers['stripe-signature'])
  if (!event) return res.status(400).send('Invalid signature')

  const session = event.data?.object
  if (event.type === 'checkout.session.completed' && session?.payment_status === 'paid') {
    markDonation('provider_ref', session.id, { status: 'paid', receipt: session.payment_intent })
  } else if (event.type === 'checkout.session.expired') {
    markDonation('provider_ref', session.id, { status: 'failed', note: 'Checkout expired' })
  }
  res.json({ received: true })
})

// The donate page polls this while the donor confirms on their phone.
router.get('/:id/status', (req, res) => {
  const row = db.prepare('SELECT status, note FROM donations WHERE id = ?').get(Number(req.params.id))
  if (!row) throw new v.HttpError(404, 'Donation not found')
  res.json({ status: row.status, note: row.status === 'failed' ? row.note : null })
})

export default router
