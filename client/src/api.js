async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (res.status === 204) return null
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status})`)
    err.status = res.status
    throw err
  }
  return body
}

export const api = {
  listRepos: () => request('/repos'),
  getRepo: (id) => request(`/repos/${id}`),
  createRepo: (data) => request('/repos', { method: 'POST', body: JSON.stringify(data) }),
  updateRepo: (id, data) => request(`/repos/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRepo: (id) => request(`/repos/${id}`, { method: 'DELETE' }),
  generateReport: (data) => request('/reports/generate', { method: 'POST', body: JSON.stringify(data) }),
  listReports: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    return request(`/reports?${qs}`)
  },
  getReport: (id) => request(`/reports/${id}`),
}
