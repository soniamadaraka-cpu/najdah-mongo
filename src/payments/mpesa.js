// Safaricom Daraja "Lipa na M-Pesa Online" (STK push): the donor gets a PIN prompt on their phone.
import { config } from '../config.js'
import { HttpError } from '../validate.js'

let cachedToken = { value: '', expires: 0 }

async function accessToken() {
  if (cachedToken.value && cachedToken.expires > Date.now()) return cachedToken.value
  const { consumerKey, consumerSecret, baseUrl } = config.mpesa
  const res = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}` },
  })
  if (!res.ok) throw new HttpError(502, 'Could not reach M-Pesa, please try again')
  const data = await res.json()
  cachedToken = { value: data.access_token, expires: Date.now() + (Number(data.expires_in) - 60) * 1000 }
  return cachedToken.value
}

// Nairobi time, formatted YYYYMMDDHHmmss as Daraja requires
function timestamp() {
  const d = new Date(Date.now() + 3 * 60 * 60 * 1000)
  return d.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
}

export async function stkPush({ phone, amount, reference, description }) {
  const { shortcode, passkey, baseUrl, callbackToken } = config.mpesa
  const ts = timestamp()
  const res = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: Buffer.from(`${shortcode}${passkey}${ts}`).toString('base64'),
      Timestamp: ts,
      TransactionType: 'CustomerPayBillOnline',
      Amount: amount,
      PartyA: phone,
      PartyB: shortcode,
      PhoneNumber: phone,
      CallBackURL: `${config.apiUrl}/api/donations/mpesa/callback?token=${encodeURIComponent(callbackToken)}`,
      AccountReference: reference.slice(0, 12),
      TransactionDesc: description.slice(0, 13),
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ResponseCode !== '0') {
    console.error('[mpesa] STK push failed:', data)
    throw new HttpError(502, data.errorMessage || data.CustomerMessage || 'M-Pesa request failed, please try again')
  }
  return data.CheckoutRequestID
}

// Pulls the result out of Safaricom's callback body.
export function parseCallback(body) {
  const cb = body?.Body?.stkCallback
  if (!cb?.CheckoutRequestID) return null
  const items = Object.fromEntries((cb.CallbackMetadata?.Item ?? []).map((i) => [i.Name, i.Value]))
  return {
    checkoutId: cb.CheckoutRequestID,
    paid: cb.ResultCode === 0,
    note: cb.ResultDesc,
    receipt: items.MpesaReceiptNumber ?? null,
    amount: items.Amount ?? null,
  }
}
