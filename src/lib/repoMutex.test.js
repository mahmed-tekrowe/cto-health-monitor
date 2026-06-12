import { describe, it, expect } from 'vitest'
import { withRepoLock } from './repoMutex.js'

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

describe('repoMutex', () => {
  it('serializes operations on the same repo', async () => {
    const order = []
    await Promise.all([
      withRepoLock('repo_a', async () => { await sleep(30); order.push('first') }),
      withRepoLock('repo_a', async () => { order.push('second') }),
    ])
    expect(order).toEqual(['first', 'second'])
  })

  it('lets different repos proceed in parallel', async () => {
    const order = []
    await Promise.all([
      withRepoLock('repo_a', async () => { await sleep(30); order.push('slow-a') }),
      withRepoLock('repo_b', async () => { order.push('fast-b') }),
    ])
    expect(order).toEqual(['fast-b', 'slow-a'])
  })

  it('keeps the queue alive after a failure', async () => {
    const order = []
    const failing = withRepoLock('repo_c', async () => { throw new Error('boom') })
    const next = withRepoLock('repo_c', async () => { order.push('after-failure') })
    await expect(failing).rejects.toThrow('boom')
    await next
    expect(order).toEqual(['after-failure'])
  })
})
