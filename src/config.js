const env = process.env

export const config = {
  port: Number(env.PORT) || 3001,
  // Public address of the website (Pesapal sends card donors back here)
  siteUrl: (env.SITE_URL || 'http://localhost:5173').replace(/\/$/, ''),
  // Public address of this API (Safaricom sends payment results here)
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

  mpesa: {
    baseUrl:
      env.MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke',
    consumerKey: env.MPESA_CONSUMER_KEY || '',
    consumerSecret: env.MPESA_CONSUMER_SECRET || '',
    shortcode: env.MPESA_SHORTCODE || '',
    passkey: env.MPESA_PASSKEY || '',
    callbackToken: env.MPESA_CALLBACK_TOKEN || '',
  },

  pesapal: {
    baseUrl:
      env.PESAPAL_ENV === 'production' ? 'https://pay.pesapal.com/v3' : 'https://cybqa.pesapal.com/pesapalv3',
    consumerKey: env.PESAPAL_CONSUMER_KEY || '',
    consumerSecret: env.PESAPAL_CONSUMER_SECRET || '',
    currency: (env.PESAPAL_CURRENCY || 'USD').toUpperCase(),
    ipnId: env.PESAPAL_IPN_ID || '',
  },
}

export const mpesaEnabled = () =>
  Boolean(config.mpesa.consumerKey && config.mpesa.consumerSecret && config.mpesa.shortcode && config.mpesa.passkey)

export const cardEnabled = () => Boolean(config.pesapal.consumerKey && config.pesapal.consumerSecret)

if (config.isProd && (!config.adminPassword || !config.sessionSecret)) {
  throw new Error('ADMIN_PASSWORD and SESSION_SECRET must be set in production')
}
