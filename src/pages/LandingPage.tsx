import { useAuth } from '@clerk/react'
import { Link, Navigate } from 'react-router-dom'

export function LandingPage() {
  const { userId, isLoaded } = useAuth()

  if (isLoaded && userId) {
    return <Navigate to="/app" replace />
  }

  return (
    <div className="ambient-shell">
      <div className="mx-auto max-w-7xl px-6 py-10 lg:px-10 lg:py-14">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <section className="glass-panel relative overflow-hidden p-8 lg:p-12">
            <p className="section-kicker">Project Mirror</p>
            <h1 className="mt-6 max-w-3xl text-5xl font-semibold leading-[1.05] text-balance lg:text-7xl">
              A realtime couples coach that refuses to let the truth stay blurred.
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-8 text-[var(--muted)] lg:text-lg">
              Claude-first reasoning, Clerk-based partner auth, Mongo session memory, and a live room built to interrupt circular arguing before it calcifies into damage.
            </p>

            <div className="mt-10 flex flex-wrap gap-4">
              <Link
                to="/sign-up"
                className="rounded-full bg-[var(--accent-strong)] px-6 py-3 text-sm font-semibold text-[#21130c] shadow-[0_15px_40px_rgba(240,170,112,0.35)]"
              >
                Create Couple Workspace
              </Link>
              <Link
                to="/sign-in"
                className="rounded-full border border-white/15 px-6 py-3 text-sm font-semibold text-[var(--text)]"
              >
                Return To Mirror
              </Link>
            </div>

            <div className="mt-14 grid gap-4 md:grid-cols-3">
              {[
                ['Realtime room', 'Two authenticated partners, one shared session, one AI referee.'],
                ['Truth reports', 'Every session closes with a stored conflict summary and homework gate.'],
                ['Claude first', 'Model switching is available, but Claude remains the default clinical voice.'],
              ].map(([title, body]) => (
                <article key={title} className="rounded-3xl border border-white/10 bg-white/5 p-5">
                  <h2 className="text-lg font-semibold">{title}</h2>
                  <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{body}</p>
                </article>
              ))}
            </div>
          </section>

          <aside className="glass-panel p-8 lg:p-10">
            <p className="section-kicker">Clinical Frame</p>
            <h2 className="mt-3 text-3xl font-semibold text-balance">Direct, not abusive</h2>
            <div className="mt-8 space-y-4">
              {[
                'Interrupts when the room slides into overlap, contempt, or evasive spirals.',
                'Remembers unfinished homework and puts accountability before comfort.',
                'Keeps a clean session history instead of treating every argument like it came from nowhere.',
              ].map((item) => (
                <div key={item} className="rounded-3xl border border-white/10 bg-white/5 p-5 text-sm leading-7 text-[var(--muted)]">
                  {item}
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
