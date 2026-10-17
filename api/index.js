// Vercel runs this as a serverless function: every request goes to the same Express app
// that `npm run dev` runs locally (src/app.js). See vercel.json.
import app from '../src/app.js'

export default app
