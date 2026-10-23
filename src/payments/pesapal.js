// Pesapal API 3.0 (card payments): the donor pays on Pesapal's secure page, then comes back
// to the website. Plain HTTPS calls, so no SDK is needed.
import { config } from '../config.js'
import { HttpError } from '../validate.js'

let cachedToken = { value: '', expires: 0 }
let cachedIpnId = ''

async function call(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = `Bearer ${await accessToken()}`
  const res = await fetch(`${config.pesapal.baseUrl}/api/${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json().catch(() => ({}))
}

async function accessToken() {
  if (cachedToken.value && cachedToken.expires > Date.now()) return cachedToken.value
  const { consumerKey, consumerSecret } = config.pesapal
  const data = await call('Auth/RequestToken', {
    method: 'POST',
    auth: false,
    body: { consumer_key: consumerKey, consumer_secret: consumerSecret },
  })
  if (!data.token) {
    console.error('[pesapal] token failed:', data.error || data)
    throw new HttpError(502, 'Card payments are unavailable right now, please try again')
  }
  // Tokens last 5 minutes; renew a little early
  cachedToken = { value: data.token, expires: Date.now() + 4 * 60 * 1000 }
  return cachedToken.value
}

// Pesapal tells us about payment changes at this address. Set PESAPAL_IPN_ID once it is known,
// otherwise the address is registered when the first card donation comes in.
async function ipnId() {
  if (config.pesapal.ipnId) return config.pesapal.ipnId
  if (cachedIpnId) return cachedIpnId
  const url = `${config.apiUrl}/api/donations/pesapal/ipn`
  const data = await call('URLSetup/RegisterIPN', { method: 'POST', body: { url, ipn_notification_type: 'GET' } })
  if (!data.ipn_id) {
    console.error('[pesapal] IPN registration failed:', data.error || data)
    throw new HttpError(502, 'Card payments are unavailable right now, please try again')
  }
  console.log(`[pesapal] registered ${url} as IPN ${data.ipn_id} (set PESAPAL_IPN_ID=${data.ipn_id} to reuse it)`)
  cachedIpnId = data.ipn_id
  return cachedIpnId
}

// Creates the order and returns Pesapal's payment page address.
export async function createOrder({ donationId, amount, currency, type, email, name, lang }) {
  const [first, ...rest] = (name || '').trim().split(/\s+/)
  // back to the donate page in the donor's language (/tr/donate, /ar/donate)
  const donatePage = `${config.siteUrl}${lang && lang !== 'en' ? `/${lang}` : ''}/donate`
  const data = await call('Transactions/SubmitOrderRequest', {
    method: 'POST',
    body: {
      id: String(donationId),
      currency,
      amount,
      description: `${type} donation to Najdah`.slice(0, 100),
      callback_url: `${donatePage}?status=return&id=${donationId}`,
      cancellation_url: `${donatePage}?status=cancelled`,
      notification_id: await ipnId(),
      billing_address: {
        email_address: email,
        first_name: first || undefined,
        last_name: rest.join(' ') || undefined,
      },
    },
  })
  if (!data.order_tracking_id || !data.redirect_url) {
    console.error('[pesapal] order failed:', data.error || data)
    throw new HttpError(502, data.error?.message || 'Card payments are unavailable right now, please try again')
  }
  return { trackingId: data.order_tracking_id, url: data.redirect_url }
}

// Asks Pesapal how a payment stands. Never trust the IPN or the return link on their own.
// status_code: 0 not paid yet, 1 completed, 2 failed, 3 reversed
export async function checkOrder(trackingId) {
  const data = await call(`Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(trackingId)}`)
  const code = Number(data.status_code)
  if (code === 1) return { status: 'paid', receipt: data.confirmation_code || null, note: data.payment_method || null }
  if (code === 2) return { status: 'failed', note: data.description || 'The card payment was not completed.' }
  if (code === 3) return { status: 'failed', note: 'The card payment was reversed.' }
  return { status: 'pending' }
}
