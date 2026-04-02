import { SignIn, SignUp } from '@clerk/react'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

interface AuthPageProps {
  mode: 'sign-in' | 'sign-up'
}

export function AuthPage({ mode }: AuthPageProps) {
  const [searchParams] = useSearchParams()
  const inviteCode = searchParams.get('invite')?.trim().toUpperCase() || ''
  const inviteEmail = searchParams.get('email')?.trim() || ''
  const redirect = searchParams.get('redirect')?.trim() || ''

  const redirectUrl = useMemo(() => {
    if (redirect.startsWith('/')) {
      return redirect
    }

    const params = new URLSearchParams()

    if (inviteCode) {
      params.set('invite', inviteCode)
    }

    if (inviteEmail) {
      params.set('email', inviteEmail)
    }

    return params.toString() ? `/app?${params.toString()}` : '/app'
  }, [inviteCode, inviteEmail, redirect])

  return (
    <div className="ambient-shell">
      <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-8 px-6 py-10 lg:grid-cols-[0.95fr_1.05fr] lg:px-10">
        <section className="glass-panel p-8 lg:p-10">
          <p className="section-kicker">Project Mirror</p>
          <h1 className="mt-4 text-4xl font-semibold text-balance">
            {mode === 'sign-in'
              ? 'Step back into a calmer shared workspace.'
              : 'Start the workspace and invite your partner in.'}
          </h1>
          <p className="mt-5 text-sm leading-8 text-[var(--muted)]">
            Each partner signs in separately, then both connect to one shared workspace before the
            session room opens. The next step stays visible so the experience feels guided instead
            of confusing.
          </p>

          {inviteCode && (
            <div className="status-banner mt-6 p-5">
              <p className="section-kicker">Invitation ready</p>
              <p className="mt-3 text-sm leading-7 text-[var(--text)]">
                This sign-in flow is carrying workspace invite code <strong>{inviteCode}</strong>
                {inviteEmail ? ` for ${inviteEmail}` : ''}. After authentication, the join form will
                be pre-filled for you.
              </p>
            </div>
          )}

          <div className="mt-8 space-y-4">
            <div className="surface-card p-5">
              <h2 className="text-xl font-semibold">How it works</h2>
              <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                1. One partner creates the workspace. 2. They send an invitation by email or share
                the invite code. 3. The second partner joins the same workspace after signing in.
              </p>
            </div>
            <div className="surface-card p-5">
              <h2 className="text-xl font-semibold">Why it helps</h2>
              <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                Shared session history, saved reflections, and predictable navigation make it easier
                to pick the conversation back up without starting from zero.
              </p>
            </div>
          </div>
        </section>

        <div className="glass-panel flex items-center justify-center p-6 lg:p-10">
          {mode === 'sign-in' ? (
            <SignIn
              path="/sign-in"
              routing="path"
              signUpUrl="/sign-up"
              forceRedirectUrl={redirectUrl}
            />
          ) : (
            <SignUp
              path="/sign-up"
              routing="path"
              signInUrl="/sign-in"
              forceRedirectUrl={redirectUrl}
            />
          )}
        </div>
      </div>
    </div>
  )
}
