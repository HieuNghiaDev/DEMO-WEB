import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { productionArrow, loadTypeScript } from './helpers/loadTypeScript.mjs'
import ts from 'typescript'

const source = readFileSync(resolve('src/features/document-patterns/DocumentPatternPanel.tsx'), 'utf8')
test('apply sends only explicitly selected keys and refreshes canonical lists after confirmation', async () => {
  const calls = [], notices = []
  let refreshed = 0, loaded = 0
  const apply = productionArrow(source, 'confirmApply', {
    action: work => work(), preview: { pattern: { id: 3 }, revision: 'revision' }, selected: ['9'], caseId: 42,
    requestKey: () => 'stable-key', documentPatternApi: { async apply(...args) { calls.push(args); return { changed_count: 1 } } },
    alive: { current: true }, setMode() {}, setSelected() {}, setPreview() {},
    async onApplied() { refreshed++; return true }, async load() { loaded++ }, setNotice: value => notices.push(value),
  })
  await apply()
  assert.deepEqual(calls, [[42, 3, { revision: 'revision', selected_keys: ['9'], request_key: 'stable-key' }]])
  assert.equal(refreshed, 1); assert.equal(loaded, 1)
  assert.match(notices[0], /1件/)
})
test('an empty preview selection never submits an apply request', async () => {
  let called = false
  await productionArrow(source, 'confirmApply', { action: work => work(), preview: { pattern: { id: 3 } }, selected: [], documentPatternApi: { apply() { called = true } } })()
  assert.equal(called, false)
})
test('save requires explicit generic-content confirmation and enforces the item limit', async () => {
  for (const [confirmed, count] of [[false, 1], [true, 0], [true, 101]]) {
    let called = false
    await productionArrow(source, 'confirmSave', { action: work => work(), data: {}, name: 'Generic', sourceIds: Array.from({ length: count }, (_, i) => i + 1), confirmed,
      documentPatternApi: { save() { called = true } } })()
    assert.equal(called, false)
  }
})
test('the operational panel renders the new workflow only behind lawyer necessity capability', () => {
  const text = readFileSync(resolve('src/features/document-collection/components/RequiredDocumentsPanel.tsx'), 'utf8')
  const tree = ts.createSourceFile('Panel.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let gated = false
  const visit = node => {
    if (ts.isBinaryExpression(node) && node.left.getText(tree) === 'canDecideNecessity' && node.right.getText(tree).startsWith('<DocumentPatternPanel')) gated = true
    ts.forEachChild(node, visit)
  }
  visit(tree); assert.equal(gated, true)
})
test('transport preserves preview, optimistic revisions and per-case apply routes', async () => {
  const calls = []
  const transport = { async get(...args) { calls.push(['get', ...args]); return { data: {} } }, async post(...args) { calls.push(['post', ...args]); return { data: {} } }, async put(...args) { calls.push(['put', ...args]); return { data: {} } } }
  const { documentPatternApi: api } = loadTypeScript(resolve('src/features/document-patterns/api.ts'), new Map([[resolve('src/services/api.ts'), { default: transport, __esModule: true }]]))
  await api.preview(42, 3); await api.apply(42, 3, { revision: 'r', selected_keys: ['9'], request_key: 'key' }); await api.explain(42)
  assert.deepEqual(calls[0], ['get', '/case-files/42/document-patterns/3/preview'])
  assert.deepEqual(calls[1], ['post', '/case-files/42/document-patterns/3/apply', { revision: 'r', selected_keys: ['9'], request_key: 'key' }])
  assert.deepEqual(calls[2], ['post', '/case-files/42/document-patterns/explain', {}])
})
