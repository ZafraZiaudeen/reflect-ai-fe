import { ClerkProvider } from '@clerk/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { BrowserRouter } from 'react-router-dom'
import { store } from './app/store'
import './index.css'
import App from './App.tsx'

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim()

function MissingConfiguration() {
  return (
    <div className="ambient-shell">
      <div className="mx-auto flex min-h-screen max-w-5xl items-center justify-center px-6 py-10 lg:px-10">
        <div className="glass-panel max-w-2xl p-8 text-center">
          <p className="section-kicker">Configuration</p>
          <h1 className="mt-4 text-3xl font-semibold">Clerk is not configured in the frontend.</h1>
          <p className="mt-4 text-sm leading-7 text-[var(--muted)]">
            Add <code>VITE_CLERK_PUBLISHABLE_KEY</code> to <code>reflect-ai/.env</code>, then restart
            the frontend so sign-in routes can mount correctly. In Vite, the variable must start
            with <code>VITE_</code> to be available in the browser.
          </p>
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {clerkPublishableKey ? (
      <ClerkProvider publishableKey={clerkPublishableKey} afterSignOutUrl="/">
        <Provider store={store}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </Provider>
      </ClerkProvider>
    ) : (
      <MissingConfiguration />
    )}
  </StrictMode>,
)
