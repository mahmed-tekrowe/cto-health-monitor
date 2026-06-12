import { useEffect, useState } from 'react'

// Cadence "Clay" primitives — presentation only, zero business logic.
// All primitives are module-scope: defining components inside ReportView's
// render would remount per SSE chunk.

export function Card({ narrow, className = '', children, ...rest }) {
  return (
    <section className={`card ${narrow ? 'narrow' : ''} ${className}`} {...rest}>
      {children}
    </section>
  )
}

export function Badge({ kind = 'pending', children, ...rest }) {
  return <span className={`badge ${kind}`} {...rest}>{children}</span>
}

// '…' over '◌': U+25CC renders inconsistently across font stacks.
const DOT_GLYPHS = { ok: '✓', error: '!', pending: '…' }

export function StatusDot({ kind = 'pending' }) {
  return <span className={`status-dot ${kind}`} aria-hidden="true">{DOT_GLYPHS[kind]}</span>
}

export function EmptyState({ children }) {
  return <div className="empty-state">{children}</div>
}

export function SkeletonRows({ count = 3 }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton-row" />)}
    </>
  )
}

const THEME_COLORS = { dark: '#211b18', light: '#faf6f1' }

function readStoredTheme() {
  try {
    const v = localStorage.getItem('cadence-theme')
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme])
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(() =>
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
  )

  // Follow OS appearance changes — but only while the user has never made an
  // explicit choice. Persisting on mount would silently lock the first visit's
  // OS preference in as if the user had chosen it.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = (e) => {
      if (readStoredTheme() === null) {
        const next = e.matches ? 'light' : 'dark'
        setTheme(next)
        applyTheme(next)
      }
    }
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    applyTheme(next)
    try { localStorage.setItem('cadence-theme', next) } catch { /* session-only */ }
  }

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
    >
      {theme === 'dark' ? '☾ dark' : '☀ light'}
    </button>
  )
}
