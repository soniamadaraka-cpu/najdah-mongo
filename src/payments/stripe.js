// Stripe Checkout (card payments) over its plain HTTPS API, so no SDK is needed.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from '../config.js'
import { HttpError } from '../validate.js'

export async function createCheckout({ donationId, amount, type, email }) {
  const form = new URLSearchParams({
    mode: 'payment',
    submit_type: 'donate',
    success_url: `${config.siteUrl}/donate?status=success&id=${donationId}`,
    cancel_url: `${config.siteUrl}/donate?status=cancelled`,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': config.stripe.currency,
    'line_items[0][price_data][unit_amount]': String(amount * 100),
    'line_items[0][price_data][product_data][name]': `${type} donation to Najdah`,
    'metadata[donation_id]': String(donationId),
    client_reference_id: String(donationId),
  })
  if (email) form.set('customer_email', email)

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.stripe.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  })
  const data = await res.json()
  if (!res.ok) {
    console.error('[stripe] checkout failed:', data.error)
    throw new HttpError(502, 'Card payments are unavailable right now, please try again')
  }
  return { sessionId: data.id, url: data.url }
}

// Checks the Stripe-Signature header so only genuine Stripe events are accepted.
export function verifyWebhook(rawBody, header) {
  const parts = Object.fromEntries(
    String(header ?? '')
      .split(',')
      .map((kv) => kv.split('=')),
  )
  const t = Number(parts.t)
  if (!t || !parts.v1 || Math.abs(Date.now() / 1000 - t) > 300) return null

  const expected = createHmac('sha256', config.stripe.webhookSecret).update(`${t}.${rawBody}`).digest()
  const given = Buffer.from(parts.v1, 'hex')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  return JSON.parse(rawBody)
}
