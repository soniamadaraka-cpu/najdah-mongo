const env = process.env

export const config = {
  port: Number(env.PORT) || 3001,
  // Public address of the website (Paystack sends donors back here)
  siteUrl: (env.SITE_URL || 'http://localhost:5173').replace(/\/$/, ''),
  // Public address of this API
  apiUrl: (env.API_URL || `http://localhost:${Number(env.PORT) || 3001}`).replace(/\/$/, ''),
  isProd: env.NODE_ENV === 'production',
  // Website address(es) allowed to call the API, comma-separated. Defaults to SITE_URL.
  corsOrigins: (env.CORS_ORIGINS || env.SITE_URL || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean),

  adminPassword: env.ADMIN_PASSWORD || '',
  sessionSecret: env.SESSION_SECRET || '',

  mail: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 587,
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Najdah Website <no-reply@najdah.org>',
    to: env.MAIL_TO || 'info@najdah.org',
  },

  paystack: {
    // sk_test_... (test mode, no real money) or sk_live_... from Paystack → Settings → API Keys & Webhooks
    // (spaces, line breaks and quotes copied along with the key are ignored)
    secretKey: (env.PAYSTACK_SECRET_KEY || '').replace(/[\s"']/g, ''),
    // Currency of card gifts (KES, or USD once Paystack has switched USD on for the account).
    // M-Pesa gifts are always KES.
    cardCurrency: (env.PAYSTACK_CARD_CURRENCY || 'KES').toUpperCase(),
    // Paystack needs an email for every payment; M-Pesa donors don't give one, so this is used
    fallbackEmail: env.PAYSTACK_FALLBACK_EMAIL || env.MAIL_TO || 'info@najdah.org',
  },
}

export const paymentsEnabled = () => Boolean(config.paystack.secretKey)
export const paymentsTestMode = () => config.paystack.secretKey.startsWith('sk_test_')

if (config.isProd && (!config.adminPassword || !config.sessionSecret)) {
  throw new Error('ADMIN_PASSWORD and SESSION_SECRET must be set in production')
}
