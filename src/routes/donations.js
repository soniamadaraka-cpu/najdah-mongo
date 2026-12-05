import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { Donation, isId } from '../db.js'
import { config, paymentsEnabled } from '../config.js'
import { notify } from '../mail.js'
import * as v from '../validate.js'
import { createCheckout, checkPayment, validWebhook } from '../payments/paystack.js'

// Each type has the account name donors type when paying to the Paybill by hand (max 12 characters).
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

// `filter` finds the donation, e.g. { _id: id }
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
  const on = paymentsEnabled()
  res.json({ types: DONATION_TYPES, mpesa: on, card: on ? { currency: config.paystack.cardCurrency } : false })
})

// Highest single gift: Safaricom's M-Pesa limit is KES 250,000 per payment; cards are capped the same.
const LIMITS = { KES: { min: 10, max: 250000 }, USD: { min: 1, max: 2000 } }

// Starts a donation and returns Paystack's payment page, where the donor pays by M-Pesa or card.
router.post('/checkout', payLimit, async (req, res) => {
  if (!paymentsEnabled()) throw new v.HttpError(503, 'Online donations are not switched on yet')
  const method = v.oneOf(req.body.method, 'Payment method', ['mpesa', 'card'])
  const currency = method === 'mpesa' ? 'KES' : config.paystack.cardCurrency
  const type = v.oneOf(req.body.type, 'Donation type', DONATION_TYPES)
  const amount = v.wholeAmount(req.body.amount, LIMITS[currency] ?? LIMITS.KES)
  // M-Pesa: the phone is kept with the gift; cards need an email for the receipt
  const phone = method === 'mpesa' ? v.kenyanPhone(req.body.phone) : undefined
  const email = method === 'card' ? v.email(req.body.email) : undefined
  const name = v.text(req.body.name, 'Name', { max: 120, required: false })
  const lang = ['tr', 'ar'].includes(req.body.lang) ? req.body.lang : 'en' // the website's language

  const donation = await Donation.create({
    method, type, amount, currency, phone, email, name: name || undefined, provider: 'paystack',
  })

  try {
    const { checkoutId, url } = await createCheckout({
      donationId: donation.id, method, type, amount, currency, email, phone, name, lang,
    })
    donation.provider_ref = checkoutId
    await donation.save()
    res.status(201).json({ id: donation.id, url })
  } catch (err) {
    await markDonation({ _id: donation._id }, { status: 'failed', note: err.message })
    throw err
  }
})

// Asks Paystack for the real result and records it. (The donation id is the Paystack reference.)
async function refresh(row) {
  const result = await checkPayment(row.id, { amount: row.amount, currency: row.currency })
  if (result.status === 'pending') return row
  return markDonation({ _id: row._id }, result)
}

// Paystack posts here whenever a payment changes (Paystack → Settings → API Keys & Webhooks).
// The signature proves it came from Paystack; the result itself is still fetched from Paystack.
router.post('/paystack/webhook', async (req, res) => {
  if (!validWebhook(req.rawBody, req.get('x-paystack-signature'))) return res.status(401).json({ ok: false })
  const ref = req.body?.data?.reference
  const row = isId(ref) ? await Donation.findById(ref) : null
  if (row && row.provider === 'paystack' && row.status === 'pending') {
    try {
      await refresh(row)
    } catch (err) {
      console.error('[paystack] webhook check failed:', err.message)
      return res.status(500).json({ ok: false }) // Paystack tries again later
    }
  }
  res.json({ ok: true })
})

// The donate page polls this after the donor comes back from Paystack. Pending payments are checked
// with Paystack directly, in case the webhook hasn't arrived (it never reaches a computer without a
// public address).
router.get('/:id/status', async (req, res) => {
  let row = isId(req.params.id) ? await Donation.findById(req.params.id) : null
  if (!row) throw new v.HttpError(404, 'Donation not found')
  if (row.status === 'pending' && row.provider === 'paystack' && paymentsEnabled()) {
    row = (await refresh(row).catch(() => null)) ?? row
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
