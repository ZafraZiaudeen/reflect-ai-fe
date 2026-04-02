import { useAuth } from '@clerk/react'
import { Link, Navigate } from 'react-router-dom'

const supportPillars = [
  {
    title: 'Gentle structure',
    body: 'A shared workspace keeps both partners, session notes, and next steps in one calm place.',
  },
  {
    title: 'Progressive guidance',
    body: 'The experience keeps the first step simple, then reveals details only when they are useful.',
  },
  {
    title: 'Practical follow-through',
    body: 'Session summaries and homework reflections stay available so the next conversation begins with context.',
  },
]

const serviceCards = [
  {
    title: 'Shared workspace',
    body: 'One partner opens the workspace, then invites the other with an email link or invite code.',
  },
  {
    title: 'Live session room',
    body: 'Voice sessions and transcript capture live side by side so the experience feels guided, not chaotic.',
  },
  {
    title: 'Reflection rhythm',
    body: 'Homework gates and saved summaries create a quieter pace between difficult conversations.',
  },
]

export function LandingPage() {
  const { userId, isLoaded } = useAuth()

  if (isLoaded && userId) {
    return <Navigate to="/app" replace />
  }

  return (
    <div className="ambient-shell">
      <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10 lg:py-10">
        <header
          id="home"
          className="glass-panel flex flex-col gap-6 px-6 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-8"
        >
          <div>
            <p className="section-kicker">Project Mirror</p>
            <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
              A considerate workspace for couples using guided sessions and shared reflection.
            </p>
          </div>
          <nav className="flex flex-wrap items-center gap-2">
            <a href="#home" className="top-nav-link">
              Home
            </a>
            <a href="#about" className="top-nav-link">
              About
            </a>
            <a href="#services" className="top-nav-link">
              Services
            </a>
            <a href="#contact" className="top-nav-link">
              Contact
            </a>
            <Link to="/sign-in" className="btn-ghost">
              Sign in
            </Link>
          </nav>
        </header>

        <section className="grid gap-8 py-10 lg:grid-cols-[1.05fr_0.95fr] lg:py-16">
          <div className="glass-panel p-8 lg:p-12">
            <p className="section-kicker">A calmer first step</p>
            <h1 className="mt-5 max-w-3xl text-5xl font-semibold leading-[1.08] text-balance lg:text-7xl">
              Reconnect with structure that feels steady, spacious, and easier to enter.
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-8 text-[var(--muted)] lg:text-lg">
              Project Mirror helps couples begin with one clear action, then move into guided
              sessions, shared notes, and reflection without an overwhelming interface.
            </p>
            <div className="mt-10 flex flex-wrap gap-4">
              <Link to="/sign-up" className="btn-primary">
                Start Your Journey
              </Link>
              <Link to="/sign-in" className="btn-secondary">
                Return To Workspace
              </Link>
            </div>
          </div>

          <aside className="glass-panel p-8 lg:p-10">
            <p className="section-kicker">What It Supports</p>
            <h2 className="mt-4 text-3xl font-semibold text-balance">
              A shared rhythm instead of another stressful tool
            </h2>
            <div className="mt-8 space-y-4">
              {supportPillars.map((pillar) => (
                <article key={pillar.title} className="surface-card p-5">
                  <h3 className="text-xl font-semibold">{pillar.title}</h3>
                  <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{pillar.body}</p>
                </article>
              ))}
            </div>
          </aside>
        </section>

        <section id="about" className="py-6 lg:py-10">
          <div className="glass-panel p-8 lg:p-12">
            <p className="section-kicker">About</p>
            <div className="mt-4 grid gap-8 lg:grid-cols-[0.95fr_1.05fr]">
              <div>
                <h2 className="text-4xl font-semibold text-balance">
                  Therapy-inspired design that leaves more room to breathe
                </h2>
              </div>
              <div className="space-y-4 text-sm leading-8 text-[var(--muted)] lg:text-base">
                <p>
                  The interface leans on soft contrast, generous spacing, and predictable routes so
                  people can orient themselves quickly.
                </p>
                <p>
                  Instead of pushing every detail at once, the product reveals the next helpful
                  action first: create a workspace, invite a partner, begin a session, then reflect.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="services" className="py-6 lg:py-10">
          <div className="grid gap-6 lg:grid-cols-3">
            {serviceCards.map((card) => (
              <article key={card.title} className="glass-panel p-7">
                <p className="section-kicker">Service</p>
                <h2 className="mt-4 text-2xl font-semibold">{card.title}</h2>
                <p className="mt-4 text-sm leading-8 text-[var(--muted)]">{card.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="contact" className="py-6 lg:py-10">
          <div className="glass-panel p-8 lg:p-12">
            <p className="section-kicker">Contact</p>
            <div className="mt-4 grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <h2 className="text-4xl font-semibold text-balance">
                  Ready to begin with one simple, steady step?
                </h2>
                <p className="mt-4 max-w-2xl text-sm leading-8 text-[var(--muted)] lg:text-base">
                  Create the shared workspace first, then invite your partner into the same room so
                  your sessions and reflections stay connected.
                </p>
              </div>
              <div className="flex flex-wrap gap-4">
                <Link to="/sign-up" className="btn-primary">
                  Create Workspace
                </Link>
                <Link to="/sign-in" className="btn-ghost">
                  Sign In
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
