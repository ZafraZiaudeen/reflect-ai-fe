import { SignIn, SignUp } from '@clerk/react'

interface AuthPageProps {
  mode: 'sign-in' | 'sign-up'
}

export function AuthPage({ mode }: AuthPageProps) {
  return (
    <div className="ambient-shell">
      <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-8 px-6 py-10 lg:grid-cols-[0.9fr_1.1fr] lg:px-10">
        <section className="glass-panel p-8 lg:p-10">
          <p className="section-kicker">Project Mirror</p>
          <h1 className="mt-4 text-4xl font-semibold text-balance">
            {mode === 'sign-in' ? 'Step back into the room.' : 'Start the couple workspace.'}
          </h1>
          <p className="mt-5 text-sm leading-7 text-[var(--muted)]">
            Auth is powered by Clerk. Each partner signs in separately, then both attach to one shared couple workspace before the voice room opens.
          </p>
        </section>

        <div className="glass-panel flex items-center justify-center p-6 lg:p-10">
          {mode === 'sign-in' ? (
            <SignIn
              path="/sign-in"
              routing="path"
              signUpUrl="/sign-up"
              forceRedirectUrl="/app"
            />
          ) : (
            <SignUp
              path="/sign-up"
              routing="path"
              signInUrl="/sign-in"
              forceRedirectUrl="/app"
            />
          )}
        </div>
      </div>
    </div>
  )
}
