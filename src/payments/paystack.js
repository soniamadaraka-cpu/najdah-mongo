// Paystack checkout (M-Pesa and cards): the donor pays on Paystack's secure page, then comes back
// to the website. Plain HTTPS calls with the secret key, no SDK.
// Test or live depends only on the key: sk_test_... (no real money) or sk_live_...
import crypto from 'node:crypto'
import { config } from '../config.js'
import { HttpError } from '../validate.js'

const BASE = 'https://api.paystack.co'

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.paystack.secretKey}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json().catch(() => ({}))
}

// Creates the checkout and returns Paystack's payment page address.
// method: 'mpesa' or 'card' (the donor only sees that option on Paystack's page).
// The donation id is the Paystack reference, so every payment maps back to exactly one donation.
export async function createCheckout({ donationId, method, type, amount, currency, email, phone, name, lang }) {
  // back to the donate page in the donor's language (/tr/donate, /ar/donate)
  const donatePage = `${config.siteUrl}${lang && lang !== 'en' ? `/${lang}` : ''}/donate`
  const data = await call('/transaction/initialize', {
    method: 'POST',
    body: {
      reference: String(donationId),
      amount: amount * 100, // Paystack counts in cents
      currency,
      // Paystack needs an email; M-Pesa donors don't give one, so their receipts go to Najdah
      email: email || config.paystack.fallbackEmail,
      channels: method === 'mpesa' ? ['mobile_money'] : ['card'],
      // Paystack adds &trxref=...&reference=... to this
      callback_url: `${donatePage}?return=${donationId}`,
      metadata: {
        cancel_action: donatePage, // "Cancel payment" on Paystack's page goes back to the form
        donation_type: type,
        custom_fields: [
          { display_name: 'Donation type', variable_name: 'donation_type', value: type },
          ...(name ? [{ display_name: 'Name', variable_name: 'name', value: name }] : []),
          ...(phone ? [{ display_name: 'Phone', variable_name: 'phone', value: phone }] : []),
        ],
      },
    },
  })
  if (!data.status || !data.data?.authorization_url) {
    // Which kind of key is set (never the key itself), since "Invalid key" is the usual setup mistake
    const key = config.paystack.secretKey
    const kind = /^sk_(live|test)_/.test(key) ? key.slice(0, 8) : key.startsWith('pk_') ? 'a PUBLIC key (pk_), use the SECRET key (sk_)' : 'not a Paystack secret key'
    console.error(`[paystack] checkout failed: ${data.message || JSON.stringify(data)} (key set: ${kind}, ${key.length} characters)`)
    throw new HttpError(502, 'Online payments are unavailable right now, please try again')
  }
  return { checkoutId: data.data.access_code, url: data.data.authorization_url }
}

// Asks Paystack how a payment stands. Never trust the webhook or the return link on their own.
// `expected` is the donation as recorded, so a payment for a different amount is never accepted.
export async function checkPayment(reference, expected) {
  const res = await call(`/transaction/verify/${encodeURIComponent(reference)}`)
  const tx = res.data
  if (!res.status || !tx) return { status: 'pending' } // not started yet, or Paystack unreachable
  const state = String(tx.status || '').toLowerCase()
  if (state === 'success') {
    if (tx.amount !== expected.amount * 100 || String(tx.currency).toUpperCase() !== expected.currency) {
      console.error(`[paystack] ${reference}: paid ${tx.currency} ${tx.amount / 100}, expected ${expected.currency} ${expected.amount}`)
      return { status: 'failed', note: 'The amount paid did not match the donation. Please contact us.' }
    }
    return { status: 'paid', receipt: tx.receipt_number || tx.reference }
  }
  if (state === 'failed' || state === 'reversed') {
    return { status: 'failed', note: tx.gateway_response || 'The payment was not completed.' }
  }
  return { status: 'pending' } // abandoned (page open, not paid yet), ongoing, pending, processing, queued
}

// Paystack signs each webhook with the secret key (HMAC SHA-512 of the raw body).
export function validWebhook(rawBody, signature) {
  if (!rawBody || typeof signature !== 'string' || !config.paystack.secretKey) return false
  const expected = crypto.createHmac('sha512', config.paystack.secretKey).update(rawBody).digest('hex')
  return expected.length === signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
}
