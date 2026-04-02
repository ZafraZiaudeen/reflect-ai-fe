import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

type SidebarItem = {
  label: string
  description: string
  to?: string
  href?: string
  end?: boolean
}

interface AppSidebarProps {
  eyebrow: string
  title: string
  description: string
  items: SidebarItem[]
  meta?: ReactNode
  footer?: ReactNode
}

const itemClasses =
  'sidebar-link block rounded-[1.4rem] border border-transparent px-4 py-4 transition'

export function AppSidebar({
  eyebrow,
  title,
  description,
  items,
  meta,
  footer,
}: AppSidebarProps) {
  return (
    <aside className="glass-panel h-fit p-5 lg:sticky lg:top-6 lg:p-6">
      <p className="section-kicker">{eyebrow}</p>
      <h1 className="mt-3 text-2xl font-semibold text-balance">{title}</h1>
      <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{description}</p>

      {meta && <div className="mt-6">{meta}</div>}

      <nav className="mt-6 space-y-3">
        {items.map((item) => {
          if (item.to) {
            return (
              <NavLink
                key={`${item.label}-${item.to}`}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `${itemClasses} ${isActive ? 'sidebar-link-active' : ''}`
                }
              >
                <p className="text-sm font-semibold text-[var(--text)]">{item.label}</p>
                <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{item.description}</p>
              </NavLink>
            )
          }

          return (
            <a
              key={`${item.label}-${item.href}`}
              href={item.href}
              className={itemClasses}
            >
              <p className="text-sm font-semibold text-[var(--text)]">{item.label}</p>
              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{item.description}</p>
            </a>
          )
        })}
      </nav>

      {footer && <div className="mt-6 border-t border-[var(--panel-border)] pt-6">{footer}</div>}
    </aside>
  )
}
