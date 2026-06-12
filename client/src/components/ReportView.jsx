import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { api } from '../api.js'

const STEPS = {
  fetching: 'Fetching latest commits',
  analyzing: 'Analyzing commit history',
  escalated: 'Reading code diffs (layered analysis escalated)',
  generating: 'Writing the report',
}

// Plain-text prose rendering: paragraphs + bold headers only, never raw HTML.
// Commit messages and diff content are attacker-authored; nothing from the
// model output may reach dangerouslySetInnerHTML.
function Prose({ text }) {
  return (
    <div className="prose">
      {text.split(/\n{2,}/).map((para, i) => (
        <p key={i}>{renderInline(para)}</p>
      ))}
    </div>
  )
}

function renderInline(text) {
  // Normalize model formatting drift: "### Header" → bold, "* item" → "- item"
  text = text
    .replace(/^#{1,6}\s+(.+)$/gm, '**$1**')
    .replace(/^\*\s{1,3}/gm, '- ')
  // minimal markdown: **bold** and `code`; everything else literal text
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    return part
  })
}

export default function ReportView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [progress, setProgress] = useState([])
  const [text, setText] = useState('')
  const [status, setStatus] = useState('connecting') // connecting|streaming|done|error
  const [meta, setMeta] = useState(null)
  const [error, setError] = useState(null)
  const [report, setReport] = useState(null)
  const sourceRef = useRef(null)
  const retriedRef = useRef(false)

  useEffect(() => {
    setProgress([]); setText(''); setStatus('connecting'); setMeta(null); setError(null); setReport(null)
    retriedRef.current = false

    // Resolve the report row first: a 404 (deleted/unknown id) must show
    // "not found" instead of a blank card, and a hit gives the header its
    // title while the stream is still running.
    let cancelled = false
    api.getReport(id)
      .then(r => { if (!cancelled) setReport(r) })
      .catch(err => {
        if (cancelled) return
        if (err.status === 404) {
          setError('Report not found — it may have been deleted.')
          setStatus('error')
          es.close()
        }
      })

    const es = new EventSource(`/api/reports/stream/${id}`)
    sourceRef.current = es

    es.addEventListener('snapshot', (e) => {
      const data = JSON.parse(e.data)
      setProgress(data.progress || [])
      setText(data.text || '')
      setStatus('streaming')
    })
    es.addEventListener('progress', (e) => {
      setProgress(prev => [...prev, JSON.parse(e.data)])
    })
    es.addEventListener('chunk', (e) => {
      setText(prev => prev + JSON.parse(e.data).text)
    })
    es.addEventListener('done', (e) => {
      setMeta(JSON.parse(e.data))
      setStatus('done')
      es.close()
      // Swap the raw stream text (which ends with the fenced JSON block) for
      // the server's cleaned prose once the persisted report is available.
      api.getReport(id).then(r => {
        setReport(r)
        if (r.summary) setText(r.summary)
      }).catch(() => {})
    })
    es.addEventListener('error', (e) => {
      // SSE custom error event carries data; transport errors do not
      if (e.data) {
        setError(JSON.parse(e.data).message)
        setStatus('error')
        es.close()
        return
      }
      // transport error: retry once, then fall back to polling the report
      es.close()
      if (!retriedRef.current) {
        retriedRef.current = true
        pollFallback()
      }
    })

    function pollFallback() {
      const timer = setInterval(async () => {
        try {
          const r = await api.getReport(id)
          if (r.status === 'done') {
            clearInterval(timer)
            setText(r.summary || ''); setReport(r); setStatus('done')
            setMeta({ analysis_depth: r.analysis_depth, truncated: Boolean(r.truncated) })
          } else if (r.status === 'error') {
            clearInterval(timer)
            setError(r.error || 'Generation failed'); setStatus('error')
          }
        } catch { /* keep polling */ }
      }, 2000)
    }

    return () => { cancelled = true; es.close() }
  }, [id])

  // Retry creates a NEW report id — there is no regenerate endpoint.
  async function retry() {
    try {
      const r = report || await api.getReport(id)
      const { id: newId } = await api.generateReport({ repo_id: r.repo_id, from: r.from_date, to: r.to_date })
      navigate(`/reports/${newId}`)
    } catch (err) {
      setError(err.message)
    }
  }

  const currentStep = progress[progress.length - 1]

  return (
    <section className="card report-view">
      <header className="report-header">
        <Link to="/" className="muted">← Reports</Link>
        {report && <h2>{report.repo_title}</h2>}
        {meta?.analysis_depth && <span className={`badge depth-${meta.analysis_depth}`}>depth: {meta.analysis_depth}</span>}
      </header>

      {Boolean(meta?.truncated || report?.truncated) && (
        <div className="notice-bar">
          Partial coverage: {report?.total_commits
            ? `analyzed ${report.commit_count} of ${report.total_commits} commits (newest first)`
            : 'the analysis hit a data budget'} — details below reflect that subset.
        </div>
      )}
      {meta?.partial && (
        <div className="notice-bar">Partial analysis — the structured summary could not be fully parsed; raw report shown.</div>
      )}

      {status === 'connecting' && <div className="skeleton-row" />}

      {status === 'streaming' && (
        <ol className="stepper">
          {progress.map((p, i) => (
            <li key={i} className={i === progress.length - 1 ? 'active' : 'complete'}>
              {STEPS[p.step] || p.step}{p.detail ? ` — ${p.detail}` : ''}
            </li>
          ))}
        </ol>
      )}

      {status === 'error' && (
        <div className="error-state">
          <p>{error}</p>
          {report && <button className="button" onClick={retry}>Retry (new report)</button>}
          {text && <p className="muted">The partial report below is what streamed before the failure.</p>}
        </div>
      )}
      {text && <Prose text={text} />}

      {status === 'streaming' && currentStep?.step === 'generating' && <span className="cursor-blink">▋</span>}

      {status === 'done' && report && (
        <footer className="report-meta">
          <span>{report.from_date?.slice(0, 10)} → {report.to_date?.slice(0, 10)}</span>
          <span>{report.commit_count} commits analyzed</span>
          <span>generated {new Date(report.created_at + 'Z').toLocaleString()}</span>
        </footer>
      )}
    </section>
  )
}
