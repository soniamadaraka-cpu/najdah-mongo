import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { Donation, isId } from '../db.js'
import { config, mpesaEnabled, cardEnabled } from '../config.js'
import { notify } from '../mail.js'
import * as v from '../validate.js'
import { stkPush, parseCallback } from '../payments/mpesa.js'
import { createOrder, checkOrder } from '../payments/pesapal.js'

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

// `filter` finds the donation, e.g. { _id: id } or { provider_ref: checkoutId }
async function markDonation(filter, { status, receipt, note }) {
  const row = await Donation.findOne(filter)
  if (!row || row.status === 'paid') return row // never downgrade a completed donation
  row.status = status
  if (receipt) row.receipt = receipt
  row.note = note ?? undefined
  await row.save()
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
    card: cardEnabled() ? { currency: config.pesapal.currency } : false,
  })
})

router.post('/mpesa', payLimit, async (req, res) => {
  if (!mpesaEnabled()) throw new v.HttpError(503, 'M-Pesa donations are not switched on yet')
  const type = v.oneOf(req.body.type, 'Donation type', DONATION_TYPES)
  const amount = v.wholeAmount(req.body.amount, { min: 10, max: 250000 })
  const phone = v.kenyanPhone(req.body.phone)
  const name = v.text(req.body.name, 'Name', { max: 120, required: false })

  const donation = await Donation.create({ method: 'mpesa', type, amount, currency: 'KES', phone, name: name || undefined })

  try {
    donation.provider_ref = await stkPush({ phone, amount, reference: ACCOUNTS[type], description: type })
    await donation.save()
  } catch (err) {
    await markDonation({ _id: donation._id }, { status: 'failed', note: err.message })
    throw err
  }
  res.status(201).json({ id: donation.id })
})

// Safaricom calls this with the result of the PIN prompt.
router.post('/mpesa/callback', async (req, res) => {
  if (!config.mpesa.callbackToken || req.query.token !== config.mpesa.callbackToken) {
    return res.status(403).json({ ResultCode: 1, ResultDesc: 'Rejected' })
  }
  const result = parseCallback(req.body)
  if (result) {
    await markDonation({ provider_ref: result.checkoutId }, {
      status: result.paid ? 'paid' : 'failed',
      receipt: result.receipt,
      note: result.note,
    })
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' })
})

router.post('/card', payLimit, async (req, res) => {
  if (!cardEnabled()) throw new v.HttpError(503, 'Card donations are not switched on yet')
  const currency = config.pesapal.currency
  const type = v.oneOf(req.body.type, 'Donation type', DONATION_TYPES)
  const amount = v.wholeAmount(req.body.amount, currency === 'KES' ? { min: 10, max: 250000 } : { min: 1, max: 50000 })
  const email = v.email(req.body.email) // Pesapal needs it, and sends the receipt there
  const name = v.text(req.body.name, 'Name', { max: 120, required: false })
  const lang = ['tr', 'ar'].includes(req.body.lang) ? req.body.lang : 'en' // the website's language

  const donation = await Donation.create({ method: 'card', type, amount, currency, email, name: name || undefined })

  try {
    const { trackingId, url } = await createOrder({ donationId: donation.id, amount, currency, type, email, name, lang })
    donation.provider_ref = trackingId
    await donation.save()
    res.status(201).json({ id: donation.id, url })
  } catch (err) {
    await markDonation({ _id: donation._id }, { status: 'failed', note: err.message })
    throw err
  }
})

// Asks Pesapal for the real result and records it.
async function refreshCard(trackingId) {
  const result = await checkOrder(trackingId)
  if (result.status === 'pending') return null
  return markDonation({ provider_ref: trackingId }, result)
}

// Pesapal calls this (GET) whenever a card payment changes. The query only says which order;
// the result itself is fetched from Pesapal, so a fake call can't mark anything as paid.
router.get('/pesapal/ipn', async (req, res) => {
  const { OrderTrackingId, OrderMerchantReference, OrderNotificationType } = req.query
  let status = 200
  try {
    if (OrderTrackingId) await refreshCard(String(OrderTrackingId))
  } catch (err) {
    console.error('[pesapal] IPN check failed:', err.message)
    status = 500 // Pesapal tries again later
  }
  res.json({
    orderNotificationType: OrderNotificationType,
    orderTrackingId: OrderTrackingId,
    orderMerchantReference: OrderMerchantReference,
    status,
  })
})

// The donate page polls this while the donor confirms on their phone, or after coming back
// from Pesapal. Pending card payments are checked with Pesapal directly, in case its
// notification hasn't arrived (it never reaches a computer without a public address).
router.get('/:id/status', async (req, res) => {
  let row = isId(req.params.id) ? await Donation.findById(req.params.id) : null
  if (!row) throw new v.HttpError(404, 'Donation not found')
  if (row.method === 'card' && row.status === 'pending' && row.provider_ref && cardEnabled()) {
    row = (await refreshCard(row.provider_ref).catch(() => null)) ?? row
  }
  res.json({
    status: row.status,
    note: row.status === 'failed' ? row.note : null,
    type: row.type,
    amount: row.amount,
    currency: row.currency,
  })
})

export default router
