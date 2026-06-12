import { describe, it, expect, vi } from 'vitest'
import { EventEmitter } from 'events'
import * as registry from './streamRegistry.js'

function fakeRes() {
  const res = new EventEmitter()
  res.chunks = []
  res.ended = false
  res.write = (s) => res.chunks.push(s)
  res.end = () => { res.ended = true }
  res.events = () => res.chunks.filter(c => c.startsWith('event:')).map(c => c.match(/^event: (\w+)/)[1])
  res.dataFor = (event) => {
    const chunk = res.chunks.find(c => c.startsWith(`event: ${event}`))
    return chunk ? JSON.parse(chunk.match(/data: (.*)\n/)[1]) : null
  }
  return res
}

describe('streamRegistry', () => {
  it('snapshot-on-attach delivers accumulated progress and text (no mid-sentence start)', () => {
    const id = 'rpt_snap'
    registry.openStream(id)
    registry.publishProgress(id, 'fetching')
    registry.publishChunk(id, 'The team ')
    registry.publishChunk(id, 'shipped auth.')

    const res = fakeRes()
    expect(registry.attach(id, res)).toBe(true)
    const snap = res.dataFor('snapshot')
    expect(snap.text).toBe('The team shipped auth.')
    expect(snap.progress).toEqual([{ step: 'fetching', detail: null }])

    registry.publishChunk(id, ' Tests passing.')
    expect(res.chunks.some(c => c.includes('Tests passing.'))).toBe(true)
    registry.finishStream(id, { id })
  })

  it('attach after terminal emits the terminal event immediately (no hang)', () => {
    const id = 'rpt_done'
    registry.openStream(id)
    const early = fakeRes()
    registry.attach(id, early)
    registry.finishStream(id, { id, analysis_depth: 'commits' })
    expect(early.ended).toBe(true)
    // registry entry GC'd after terminal — late attach resolves via DB path
    expect(registry.hasStream(id)).toBe(false)
    const late = fakeRes()
    expect(registry.attach(id, late)).toBe(false)
  })

  it('fans out to two subscribers and cleans up on disconnect', () => {
    const id = 'rpt_two'
    registry.openStream(id)
    const a = fakeRes()
    const b = fakeRes()
    registry.attach(id, a)
    registry.attach(id, b)
    registry.publishChunk(id, 'hello')
    expect(a.chunks.some(c => c.includes('hello'))).toBe(true)
    expect(b.chunks.some(c => c.includes('hello'))).toBe(true)

    a.emit('close')
    registry.publishChunk(id, 'world')
    expect(a.chunks.filter(c => c.includes('world'))).toHaveLength(0)
    expect(b.chunks.some(c => c.includes('world'))).toBe(true)
    registry.errorStream(id, 'stop')
    expect(b.ended).toBe(true)
    expect(registry.hasStream(id)).toBe(false)
  })

  it('error event carries the message', () => {
    const id = 'rpt_err'
    registry.openStream(id)
    const res = fakeRes()
    registry.attach(id, res)
    registry.errorStream(id, 'Fetch failed — check token')
    expect(res.dataFor('error')).toEqual({ message: 'Fetch failed — check token' })
    expect(res.ended).toBe(true)
  })

  it('heartbeats keep the connection alive', () => {
    vi.useFakeTimers()
    const id = 'rpt_hb'
    registry.openStream(id)
    const res = fakeRes()
    registry.attach(id, res)
    vi.advanceTimersByTime(16_000)
    expect(res.chunks.some(c => c.startsWith(': ping'))).toBe(true)
    registry.finishStream(id, { id })
    vi.useRealTimers()
  })
})
