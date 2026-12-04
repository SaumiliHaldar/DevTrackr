import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ClerkProvider } from '@clerk/clerk-react'
import { Analytics } from '@vercel/analytics/react'
import './index.css'
import App from './App.tsx'

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY

if (!PUBLISHABLE_KEY) {
  throw new Error("Missing Publishable Key")
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ClerkProvider
      publishableKey={PUBLISHABLE_KEY}
      appearance={{
        variables: {
          colorPrimary: '#000000',
          colorText: '#000000',
          borderRadius: '0',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        },
        elements: {
          cardBox: { boxShadow: '6px 6px 0 0 #000', border: '1px solid #000' },
          formButtonPrimary: { textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 900 },
        },
      }}
    >
      <App />
      <Analytics />
    </ClerkProvider>
  </StrictMode>,
)
