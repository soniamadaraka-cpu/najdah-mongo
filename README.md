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
    donations.js    /api/donations/... (Paystack checkout, webhook, status)
    admin.js        /api/admin/... (login, messages, subscribers, donations)
  payments/
    paystack.js     Paystack checkout for M-Pesa and cards (create, status check, webhook signature)
All saved data lives in MongoDB Atlas (backups: Atlas → your cluster → Backup).
```

## Settings (.env)
| Setting | What it is |
| --- | --- |
| `SITE_URL` | The website's public address (Paystack sends donors back here) |
| `API_URL` | This backend's public address |
| `CORS_ORIGINS` | Website address(es) allowed to use this API |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | Staff dashboard login |
| `SMTP_*`, `MAIL_TO` | Email account for notifications (without it, emails are printed in the log) |
| `PAYSTACK_*` | Paystack secret key, card currency and the email used for M-Pesa receipts |

**Payments (Paystack):** donors pay by M-Pesa or card on Paystack's secure checkout page and
come back to the donate page. Online donations switch on once `PAYSTACK_SECRET_KEY` is set
(Paystack → Settings → API Keys & Webhooks). A `sk_test_...` key takes test payments only (no
real money); the `sk_live_...` key takes real donations. The secret key stays on the server and is
never sent to the website.

Card gifts are in `PAYSTACK_CARD_CURRENCY` (KES by default; set USD only after Paystack has
switched USD on for the account). Paystack needs an email for every payment, so M-Pesa gifts use
`PAYSTACK_FALLBACK_EMAIL` (default: `MAIL_TO`) and their Paystack receipts go to Najdah.

In Paystack → Settings → API Keys & Webhooks, set the Webhook URL to
`<API_URL>/api/donations/paystack/webhook` (in both test and live mode). Webhooks are checked
against Paystack's signature, and every result is confirmed with Paystack (amount and currency
included) before a donation is marked paid, so the webhook is a speed-up, not a source of truth.

## Deploying
Host it on any service that runs Node.js (a VPS, Render, Railway, cPanel "Setup Node.js
App"), ideally at a subdomain like `https://api.najdah.org` so the admin login cookie
works with the website at `https://najdah.org`.

```bash
npm install --omit=dev
NODE_ENV=production npm start
```

Then set `VITE_API_URL=https://api.najdah.org` in the website's `.env` and rebuild it.
