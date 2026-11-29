import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AxiosError } from 'axios'
import '../../src/index.css'
import '../../src/i18n'
import '../../src/features/document-collection/documentCollection.css'
import DocumentPatternPanel from '../../src/features/document-patterns/DocumentPatternPanel'
import { documentPatternApi, type MatchProfile, type PatternOverview, type PatternPreview } from '../../src/features/document-patterns/api'
if (!import.meta.env.DEV) throw new Error('Isolated development fixture only')
const params = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark')
let saved = 0, applied = 0, gemini = 0, profileSaved = 0
let conflict = params.has('conflict')
const profile: MatchProfile = { scenario: 'dismissal', tags: ['fixed_term', 'notice_received'], stage: 'collection' }
const options: PatternOverview['options'] = { family: { id: 1, prefix: 'KK', name: '解雇' }, scenarios: { dismissal: '解雇', non_renewal: '雇止め', other: 'その他' }, tags: { fixed_term: '有期契約', notice_received: '通知書あり', reason_disputed: '理由に争いあり' }, stages: { collection: '資料収集', negotiation: '交渉' } }
const items: PatternPreview['items'] = [
  { key: '1', code: 'C-001', title: '委任契約書', description: '受任範囲を確認する資料。', state: 'already_required', reason: '追加済み' },
  { key: '2', code: 'C-002', title: '委任状（民事）', description: '再利用できる一般的な資料の説明です。', state: 'selectable', reason: '未判定の項目を必要に変更' },
  { key: '3', code: 'ADD-001', title: '解雇通知書', description: '理由と通知時期を確認するための資料。', state: 'selectable', reason: '未追加' },
  { key: '4', code: 'C-004', title: '既存の事件資料一式', description: 'この案件では不要と判断済み。', state: 'blocked', reason: '不要と判断済み・既存の判断を保持' },
]
const profiles = new Map<number, MatchProfile>([[1, profile], [2, profile]])
const overview = (id: number): PatternOverview => ({ profile: profiles.get(id) ?? null, profile_revision: String(profileSaved).padStart(64, '0'), source_revision: 'a'.repeat(64), can_save: id === 1, options,
  eligible_documents: items.slice(0, 3).map((item, index) => ({ id: index + 1, code: item.code, title: item.title, description: item.description })),
  suggestions: id === 2 ? [{ id: 1, name: '解雇・有期契約の資料セット（QA）', source_code: 'KK-QA-SOURCE', item_count: 4, level: 'high', created_at: '2026-11-28T10:00:00Z', profile,
    reasons: ['同じ事件類型', '同じ具体的な事案', '共通の特徴：有期契約・通知書あり'], differences: ['処理段階は案件ごとに確認してください'] }] : [] })
documentPatternApi.overview = async id => overview(id)
documentPatternApi.profile = async (id, value) => { profileSaved++; profiles.set(id, value); return overview(id) }
documentPatternApi.save = async () => { saved++; return { pattern_id: 1, replayed: false } }
documentPatternApi.preview = async () => ({ pattern: { id: 1, name: '解雇・有期契約の資料セット（QA）', source_code: 'KK-QA-SOURCE' }, revision: 'b'.repeat(64), items: structuredClone(items) })
documentPatternApi.apply = async (_id, _pattern, payload) => {
  if (conflict) { conflict = false; throw new AxiosError('Conflict', undefined, undefined, undefined, { status: 409, statusText: 'Conflict', headers: {}, config: {} as never, data: {} }) }
  applied++
  for (const item of items) if (payload.selected_keys.includes(item.key)) { item.state = 'already_required'; item.reason = '追加済み' }
  return { changed_count: payload.selected_keys.length, replayed: false }
}
documentPatternApi.explain = async () => { gemini++; return { available: true, notes: [{ pattern_id: 1, text: 'これは外部通信なしのQA表示です。共通点があっても必要資料は個別に確認してください。' }] } }
function Harness() {
  const [caseId, setCaseId] = useState(2)
  const [log, setLog] = useState('')
  return <main className="min-h-screen bg-[var(--tm-bg)] p-4 text-[var(--tm-text-primary)]">
    <p>ISOLATED QA · Memory only · No database / Drive / Gemini requests</p>
    <div className="my-3 flex gap-3"><button onClick={() => setCaseId(1)}>完了案件（保存）</button><button onClick={() => setCaseId(2)}>新案件（適用）</button></div>
    <div className="mx-auto max-w-5xl"><DocumentPatternPanel key={caseId} caseId={caseId} onApplied={async () => { setLog(`applied=${applied}`); return true }}/></div>
    <p role="status">{log}</p><button onClick={() => setLog(`saved=${saved}; applied=${applied}; gemini=${gemini}; profileSaved=${profileSaved}`)}>QA counters</button>
  </main>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
