// Runs the API on this computer (npm run dev) or on an always-on server (npm start).
import app from './app.js'
import { config, paymentsEnabled } from './config.js'
import { connectDb } from './db.js'

app.listen(config.port, () => {
  console.log(`Najdah API on http://localhost:${config.port}`)
  console.log(`  Accepting requests from: ${config.corsOrigins.join(', ')}`)
  if (!config.adminPassword) console.warn('  ! ADMIN_PASSWORD not set: admin login is disabled')
  console.log(`  Payments (IntaSend, ${config.intasend.baseUrl}): ${paymentsEnabled() ? 'on' : 'off'}`)
  connectDb()
    .then(() => console.log('  Database: connected to MongoDB'))
    .catch((err) => console.warn(`  ! Database not connected: ${err.message}`))
})
