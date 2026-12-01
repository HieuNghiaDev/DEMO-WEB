import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTypeScript } from './helpers/loadTypeScript.mjs'

const { messageOffsets, messageIndexAt, messageWindow, CHAT_MAX_MOUNTED_MESSAGES } = loadTypeScript(resolve('src/features/internal-chat/chatMessageWindow.ts'))

test('10,000 mixed-height messages keep mounted windows bounded at every history position', () => {
  const ids = Array.from({ length: 10_000 }, (_, index) => index + 1)
  const heights = new Map(ids.map(id => [id, id % 7 ? 62 : 420]))
  const offsets = messageOffsets(ids, heights)
  for (const top of [0, 700, offsets[100], offsets[5000], offsets[9999], Number.MAX_SAFE_INTEGER]) {
    const range = messageWindow(offsets, top, 1200)
    assert.ok(range.end - range.start <= CHAT_MAX_MOUNTED_MESSAGES)
    assert.ok(range.start <= messageIndexAt(offsets, top))
    assert.ok(range.end > messageIndexAt(offsets, top))
    const above = offsets[range.start]
    const below = offsets.at(-1) - offsets[range.end]
    const visible = offsets[range.end] - offsets[range.start]
    assert.equal(above + visible + below, offsets.at(-1))
  }
  assert.equal(ids.length, 10_000, 'windowing must not truncate history')
})

test('empty history, one row and changed measurements retain valid offsets', () => {
  assert.deepEqual(messageWindow([0], 0, 600), { start: 0, end: 0 })
  assert.deepEqual(messageWindow([0, 80], 0, 600), { start: 0, end: 1 })
  assert.deepEqual(messageOffsets([2, 3, 4], new Map([[2, 40], [4, 200]])), [0, 40, 156, 356])
  assert.equal(messageIndexAt([0, 40, 156, 356], 156), 2)
  assert.equal(messageIndexAt([0, 40, 156, 356], -1), 0)
})

test('prepending history preserves the same message and its pixel offset', () => {
  const heights = new Map([[10, 80], [11, 200], [12, 60]])
  const before = messageOffsets([10, 11, 12], heights)
  const top = 103
  const index = messageIndexAt(before, top)
  const within = top - before[index]
  const ids = [8, 9, 10, 11, 12]
  const after = messageOffsets(ids, heights)
  const restored = after[ids.indexOf(11)] + within
  assert.equal(ids[messageIndexAt(after, restored)], 11)
  assert.equal(restored - after[ids.indexOf(11)], 23)
})
