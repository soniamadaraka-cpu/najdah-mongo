import nodemailer from 'nodemailer'
import { config } from './config.js'

const transport = config.mail.host
  ? nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.port === 465,
      auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
    })
  : null

// Sends an email to the Najdah inbox; without SMTP settings it only logs it.
// Never throws: a mail outage must not lose a message that is already saved.
export async function notify({ subject, text, replyTo }) {
  if (!transport) {
    console.log(`[mail disabled] ${subject}\n${text}\n`)
    return
  }
  try {
    await transport.sendMail({ from: config.mail.from, to: config.mail.to, replyTo, subject, text })
  } catch (err) {
    console.error('[mail] failed to send:', err.message)
  }
}
