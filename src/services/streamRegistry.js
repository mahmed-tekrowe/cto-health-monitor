// In-flight report streams. The pipeline starts on POST /generate; the client
// attaches via GET /stream/:id moments later. Without snapshot-on-attach,
// every progress event and prose chunk emitted in that window is lost and the
// CTO's live stream starts mid-sentence.

const entries = new Map()

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

export function openStream(reportId) {
  const entry = {
    progress: [],          // [{step, detail}] in order
    text: '',              // accumulated prose
    terminal: null,        // {event: 'done'|'error', data}
    subscribers: new Set(),
    heartbeat: setInterval(() => {
      for (const res of entry.subscribers) res.write(': ping\n\n')
    }, 15_000),
  }
  entries.set(reportId, entry)
  return entry
}

export function publishProgress(reportId, step, detail = null) {
  const entry = entries.get(reportId)
  if (!entry) return
  entry.progress.push({ step, detail })
  for (const res of entry.subscribers) sse(res, 'progress', { step, detail })
}

export function publishChunk(reportId, text) {
  const entry = entries.get(reportId)
  if (!entry) return
  entry.text += text
  for (const res of entry.subscribers) sse(res, 'chunk', { text })
}

export function finishStream(reportId, data) {
  terminate(reportId, 'done', data)
}

export function errorStream(reportId, message) {
  terminate(reportId, 'error', { message })
}

function terminate(reportId, event, data) {
  const entry = entries.get(reportId)
  if (!entry) return
  entry.terminal = { event, data }
  for (const res of entry.subscribers) {
    sse(res, event, data)
    res.end()
  }
  entry.subscribers.clear()
  cleanup(reportId)
}

function cleanup(reportId) {
  const entry = entries.get(reportId)
  if (!entry) return
  if (entry.terminal && entry.subscribers.size === 0) {
    clearInterval(entry.heartbeat)
    entries.delete(reportId)
  }
}

// Attach a response. Returns false when no in-flight entry exists (caller
// resolves terminal state from the DB instead). On attach: snapshot first
// (accumulated progress + text), then live events.
export function attach(reportId, res) {
  const entry = entries.get(reportId)
  if (!entry) return false

  sse(res, 'snapshot', { progress: entry.progress, text: entry.text })
  if (entry.terminal) {
    sse(res, entry.terminal.event, entry.terminal.data)
    res.end()
    return true
  }
  entry.subscribers.add(res)
  res.on('close', () => {
    entry.subscribers.delete(res)
    cleanup(reportId)
  })
  return true
}

export function hasStream(reportId) {
  return entries.has(reportId)
}

export const _sse = sse
