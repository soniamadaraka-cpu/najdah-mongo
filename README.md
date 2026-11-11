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
    donations.js    /api/donations/... (IntaSend checkout, webhook, status)
    admin.js        /api/admin/... (login, messages, subscribers, donations)
  payments/
    intasend.js     IntaSend checkout for M-Pesa and cards (create, status check)
All saved data lives in MongoDB Atlas (backups: Atlas → your cluster → Backup).
```

## Settings (.env)
| Setting | What it is |
| --- | --- |
| `SITE_URL` | The website's public address (IntaSend sends donors back here) |
| `API_URL` | This backend's public address |
| `CORS_ORIGINS` | Website address(es) allowed to use this API |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | Staff dashboard login |
| `SMTP_*`, `MAIL_TO` | Email account for notifications (without it, emails are printed in the log) |
| `INTASEND_*` | IntaSend publishable key, webhook challenge and card currency |

**Payments (IntaSend):** donors pay by M-Pesa or card on IntaSend's secure checkout page and
come back to the donate page. Online donations switch on once `INTASEND_PUBLISHABLE_KEY` is set;
only the publishable key is used, never the secret key. Test with `INTASEND_ENV=sandbox` and keys
from https://sandbox.intasend.com; for real donations use the live publishable key from Najdah's
IntaSend account and set `INTASEND_ENV=production`.

In IntaSend → Developers → Webhooks, add `<API_URL>/api/donations/intasend/webhook` with the
same challenge as `INTASEND_WEBHOOK_CHALLENGE`. Every result is confirmed with IntaSend before a
donation is marked paid, so the webhook is a speed-up, not a source of truth.

## Deploying
Host it on any service that runs Node.js (a VPS, Render, Railway, cPanel "Setup Node.js
App"), ideally at a subdomain like `https://api.najdah.org` so the admin login cookie
works with the website at `https://najdah.org`.

```bash
npm install --omit=dev
NODE_ENV=production npm start
```

Then set `VITE_API_URL=https://api.najdah.org` in the website's `.env` and rebuild it.
