import { Router } from 'express'
import {
  listRepos, getRepo, createRepo, updateRepo, deleteRepo, ValidationError,
} from '../services/repoService.js'
import { TokenDecryptError } from '../services/cryptoService.js'
import { redactSecrets } from '../lib/redactSecrets.js'

const router = Router()

function handleError(res, err) {
  if (err instanceof ValidationError) {
    return res.status(err.status).json({ error: err.message })
  }
  if (err instanceof TokenDecryptError) {
    return res.status(422).json({ error: err.message })
  }
  console.error('[repos]', redactSecrets(err))
  res.status(500).json({ error: 'Internal error — check the server log' })
}

router.get('/', (req, res) => {
  try {
    res.json(listRepos())
  } catch (err) { handleError(res, err) }
})

router.get('/:id', (req, res) => {
  try {
    const repo = getRepo(req.params.id)
    if (!repo) return res.status(404).json({ error: 'Repo not found' })
    res.json(repo)
  } catch (err) { handleError(res, err) }
})

// Always 201; remote repos come back with clone_status='cloning' and the UI
// observes the row. (The old "202 if async / 422 if clone fails" contract was
// unreachable — clone failure happens after the response.)
router.post('/', async (req, res) => {
  try {
    const repo = await createRepo(req.body || {})
    res.status(201).json(repo)
  } catch (err) { handleError(res, err) }
})

router.put('/:id', async (req, res) => {
  try {
    const repo = await updateRepo(req.params.id, req.body || {})
    if (!repo) return res.status(404).json({ error: 'Repo not found' })
    res.json(repo)
  } catch (err) { handleError(res, err) }
})

router.delete('/:id', async (req, res) => {
  try {
    const removed = await deleteRepo(req.params.id)
    if (!removed) return res.status(404).json({ error: 'Repo not found' })
    res.status(204).end()
  } catch (err) { handleError(res, err) }
})

export default router
