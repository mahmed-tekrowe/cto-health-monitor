import { Routes, Route, NavLink } from 'react-router-dom'
import Dashboard from './components/Dashboard.jsx'
import ReportView from './components/ReportView.jsx'
import RepoList from './components/RepoList.jsx'
import RepoForm from './components/RepoForm.jsx'
import { ThemeToggle } from './components/ui.jsx'

// Reports are the payoff → "/" is the report dashboard; repos are secondary nav.
export default function App() {
  return (
    <div className="app-shell">
      <header className="top-nav">
        <span className="brand">cadence<span className="brand-dot">·</span></span>
        <nav>
          <NavLink to="/" end>Reports</NavLink>
          <NavLink to="/repos">Repos</NavLink>
        </nav>
        <ThemeToggle />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/reports/:id" element={<ReportView />} />
          <Route path="/repos" element={<RepoList />} />
          <Route path="/repos/new" element={<RepoForm />} />
          <Route path="/repos/:id/edit" element={<RepoForm />} />
        </Routes>
      </main>
    </div>
  )
}
