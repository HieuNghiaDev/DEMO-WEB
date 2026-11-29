import test from 'node:test'
import assert from 'node:assert/strict'
import { caseTitlePreview, registrationCaseTypes, registrationCategories } from '../src/features/case-management/helpers.ts'

test('registration exposes eight ordered categories, excluding subtypes and keeping database IDs', () => {
  const roots = registrationCategories.map((category, index) => ({ id: index + 70, name: category.name, reference_prefix: category.prefix }))
  const result = registrationCaseTypes([...roots.toReversed(), { id: 1, name: 'Other' }, { id: 2, parent_id: 71, name: '労災' }])
  assert.deepEqual(result.map(type => type.prefix), ['H', 'R', 'KT', 'M', 'K', 'Z', 'T', 'KK'])
  assert.deepEqual(result.map(type => type.id), roots.map(type => type.id))
  assert.equal(registrationCaseTypes([]).length, 0)
})

test('registration preview never claims an allocated number and preserves Unicode names', () => {
  assert.equal(caseTitlePreview(' 山田 ', 'R'), 'R-… 山田')
  assert.equal(caseTitlePreview('Tran Thi Thu Phuong', 'KK'), 'KK-… Tran Thi Thu Phuong')
  assert.equal(caseTitlePreview('', 'KT'), '')
  assert.equal(caseTitlePreview('山田'), '')
  const title = caseTitlePreview('𠮷'.repeat(255), 'KK')
  assert.ok(Array.from(title).length <= 255)
  assert.ok(title.endsWith('𠮷'))
})
