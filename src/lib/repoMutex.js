// Per-repo async mutex. Clone, fetch, generate, and delete for the same repo
// must not interleave (DELETE during clone races git; concurrent fetches
// interleave remote state). Different repos proceed in parallel.

const queues = new Map()

export function withRepoLock(repoId, fn) {
  const tail = queues.get(repoId) ?? Promise.resolve()
  const run = tail.then(fn, fn)
  // Keep the chain alive regardless of outcome, and GC when we are the tail.
  const next = run.catch(() => {}).then(() => {
    if (queues.get(repoId) === next) queues.delete(repoId)
  })
  queues.set(repoId, next)
  return run
}
