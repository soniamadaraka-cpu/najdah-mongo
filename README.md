# Najdah Website Backend

The API behind the Najdah website (`../najdah-website`): contact form, newsletter,
donations (M-Pesa and card) and the staff dashboard at `/admin` on the website.

Node.js + Express, with **MongoDB** (Atlas) through Mongoose. Najdah can browse the data in the Atlas dashboard
(Database → Browse Collections: `messages`, `subscribers`, `donations`).

The last SQLite version is saved as the git tag `sqlite-version`.

## Getting started

Needs Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env     # then edit .env (at least ADMIN_PASSWORD and SESSION_SECRET)
npm run dev              # API on http://localhost:3001 (restarts on file changes)
```

Run the website (`npm run dev` in `../najdah-website`) at the same time; it forwards
`/api` calls here.

## Folder layout
```
src/
  index.js          server setup, security, error handling
  config.js         reads settings from .env
  app.js            the Express app (security, routes, error handling)
  index.js          starts the app on this computer or a server
  db.js             MongoDB connection and the Message, Subscriber, Donation models
  auth.js           admin login cookie
  mail.js           email notifications
  validate.js       input checks
  routes/
    public.js       POST /api/contact, POST /api/newsletter, POST /api/newsletter/unsubscribe
    donations.js    /api/donations/... (M-Pesa, Pesapal cards, status)
    admin.js        /api/admin/... (login, messages, subscribers, donations)
  payments/
    mpesa.js        Safaricom Daraja STK push
    pesapal.js      Pesapal card payments (order, status check)
All saved data lives in MongoDB Atlas (backups: Atlas → your cluster → Backup).
```

## Settings (.env)
| Setting | What it is |
| --- | --- |
| `SITE_URL` | The website's public address (Pesapal sends card donors back here) |
| `API_URL` | This backend's public address (Safaricom sends M-Pesa results here) |
| `CORS_ORIGINS` | Website address(es) allowed to use this API |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | Staff dashboard login |
| `SMTP_*`, `MAIL_TO` | Email account for notifications (without it, emails are printed in the log) |
| `MPESA_*` | Safaricom Daraja keys |
| `PESAPAL_*` | Pesapal keys and card currency |

Each payment method switches on by itself once its keys are filled in.

**M-Pesa:** create an app at https://developer.safaricom.co.ke and test with
`MPESA_ENV=sandbox`. Then apply for "Go Live" with Najdah's paybill/till number and set
`MPESA_ENV=production`. `API_URL` must be a public https address Safaricom can reach.

**Cards (Pesapal):** test with `PESAPAL_ENV=sandbox` and the sandbox keys from
https://developer.pesapal.com (Pesapal's test cards, no real money). For real donations, put the
keys from Najdah's Pesapal merchant account in `PESAPAL_CONSUMER_KEY` / `PESAPAL_CONSUMER_SECRET`
and set `PESAPAL_ENV=production`. The backend registers `<API_URL>/api/donations/pesapal/ipn` with
Pesapal by itself; it logs the IPN id, which can be saved as `PESAPAL_IPN_ID`. Every result is
confirmed with Pesapal before a donation is marked paid.

## Deploying
Host it on any service that runs Node.js (a VPS, Render, Railway, cPanel "Setup Node.js
App"), ideally at a subdomain like `https://api.najdah.org` so the admin login cookie
works with the website at `https://najdah.org`.

```bash
npm install --omit=dev
NODE_ENV=production npm start
```

Then set `VITE_API_URL=https://api.najdah.org` in the website's `.env` and rebuild it.
