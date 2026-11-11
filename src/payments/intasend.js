// IntaSend checkout (M-Pesa and cards): the donor pays on IntaSend's secure page, then comes back
// to the website. Only the publishable key is needed, so plain HTTPS calls and no SDK.
import { config } from '../config.js'
import { HttpError } from '../validate.js'

async function call(path, body) {
  const res = await fetch(`${config.intasend.baseUrl}/api/v1/${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, public_key: config.intasend.publishableKey }),
  })
  return res.json().catch(() => ({}))
}

// Creates the checkout and returns IntaSend's payment page address.
// method: 'mpesa' or 'card' (the donor only sees that option on IntaSend's page)
export async function createCheckout({ donationId, method, amount, currency, email, phone, name, lang }) {
  const [first, ...rest] = (name || '').trim().split(/\s+/)
  // back to the donate page in the donor's language (/tr/donate, /ar/donate)
  const donatePage = `${config.siteUrl}${lang && lang !== 'en' ? `/${lang}` : ''}/donate`
  const data = await call('checkout/', {
    method: method === 'mpesa' ? 'M-PESA' : 'CARD-PAYMENT',
    amount,
    currency,
    api_ref: String(donationId),
    email: email || undefined,
    phone_number: phone || undefined,
    first_name: first || undefined,
    last_name: rest.join(' ') || undefined,
    country: 'KE',
    // IntaSend refuses return links with "&" in them, so the donation id is the only parameter
    redirect_url: `${donatePage}?return=${donationId}`,
  })
  if (!data.id || !data.url) {
    console.error('[intasend] checkout failed:', data)
    throw new HttpError(502, 'Online payments are unavailable right now, please try again')
  }
  return { checkoutId: data.id, url: data.url }
}

// Asks IntaSend how a payment stands. Never trust the webhook or the return link on their own.
// States: PENDING, PROCESSING, COMPLETE(D), FAILED
export async function checkPayment(invoiceId) {
  const { invoice } = await call('payment/status/', { invoice_id: invoiceId })
  const state = String(invoice?.state || '').toUpperCase()
  if (state.startsWith('COMPLETE')) {
    return { status: 'paid', receipt: invoice.mpesa_reference || invoice.invoice_id || invoiceId }
  }
  if (state === 'FAILED') return { status: 'failed', note: invoice.failed_reason || 'The payment was not completed.' }
  return { status: 'pending' }
}
