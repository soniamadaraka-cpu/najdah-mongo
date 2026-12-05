// MongoDB (Atlas) through Mongoose. Three collections: messages, subscribers, donations.
// Najdah can browse them in the Atlas dashboard (Database → Browse Collections).
import dns from 'node:dns'
import mongoose from 'mongoose'

// Some computers' internet settings can't look up Atlas addresses ("querySrv ECONNREFUSED").
// MONGODB_DNS=8.8.8.8,1.1.1.1 in .env makes the backend use public DNS instead. Not needed on servers.
if (process.env.MONGODB_DNS) dns.setServers(process.env.MONGODB_DNS.split(',').map((s) => s.trim()))

// Every document is sent to the website with `id`, `created_at` and `updated_at`, as before.
const options = {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  toJSON: {
    virtuals: true,
    transform: (_doc, ret) => {
      delete ret._id
      return ret
    },
  },
}

const messageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    handled: { type: Boolean, default: false },
  },
  options,
)

const subscriberSchema = new mongoose.Schema(
  { email: { type: String, required: true, unique: true, lowercase: true, trim: true } },
  options,
)

const donationSchema = new mongoose.Schema(
  {
    method: { type: String, enum: ['mpesa', 'card'], required: true },
    type: { type: String, required: true }, // purpose: Zakat, Sadaqah, ...
    amount: { type: Number, required: true }, // whole units (KES or USD)
    currency: { type: String, required: true },
    name: String,
    email: String,
    phone: String,
    status: { type: String, enum: ['pending', 'paid', 'failed'], default: 'pending' },
    provider: String, // 'paystack' (empty on older gifts, made through IntaSend, Pesapal or Safaricom)
    provider_ref: { type: String, index: true }, // Paystack access code (older gifts: that provider's id)
    invoice: String, // older IntaSend gifts only
    receipt: String, // M-Pesa receipt number, or Paystack reference for cards
    note: String,
  },
  options,
)

export const Message = mongoose.model('Message', messageSchema)
export const Subscriber = mongoose.model('Subscriber', subscriberSchema)
export const Donation = mongoose.model('Donation', donationSchema)

// Connect once and reuse the connection (also between requests on Vercel).
let connecting
export function connectDb() {
  if (mongoose.connection.readyState === 1) return Promise.resolve()
  if (!process.env.MONGODB_URI) {
    return Promise.reject(new Error('MONGODB_URI is not set: add your MongoDB Atlas connection string to .env'))
  }
  connecting ??= mongoose
    .connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB || 'najdah', serverSelectionTimeoutMS: 10000 })
    .catch((err) => {
      connecting = undefined // try again on the next request
      throw err
    })
  return connecting
}

// A valid MongoDB id? (Lets routes answer "not found" instead of crashing on odd ids.)
export const isId = (id) => mongoose.isValidObjectId(id)
