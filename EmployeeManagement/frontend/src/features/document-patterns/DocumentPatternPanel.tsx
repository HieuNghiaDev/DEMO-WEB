import { useCallback, useEffect, useRef, useState } from 'react'
import { BookMarked, ListChecks, Settings2, Sparkles } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import InspectorShell from '../document-collection/components/InspectorShell'
import { collectionError } from '../document-collection/errors'
import { documentPatternApi, type MatchProfile, type PatternOverview, type PatternPreview } from './api'
import './documentPatterns.css'

type Mode = 'profile' | 'save' | 'preview' | null
export default function DocumentPatternPanel({ caseId, onApplied }: { caseId: number; onApplied: () => Promise<boolean> }) {
  const [data, setData] = useState<PatternOverview | null>(null)
  const [mode, setMode] = useState<Mode>(null)
  const [profile, setProfile] = useState<MatchProfile>({ scenario: '', tags: [], stage: 'collection' })
  const [preview, setPreview] = useState<PatternPreview | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [sourceIds, setSourceIds] = useState<number[]>([])
  const [name, setName] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [aiStatus, setAiStatus] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const lock = useRef(false)
  const submission = useRef({ signature: '', key: '' })
  const activeLoad = useRef<AbortController | null>(null)
  const alive = useRef(true)
  const load = useCallback(async () => {
    if (!alive.current) return
    activeLoad.current?.abort()
    const controller = new AbortController(); activeLoad.current = controller
    setLoading(true)
    try {
      const result = await documentPatternApi.overview(caseId, controller.signal)
      if (!controller.signal.aborted && alive.current) { setData(result); setNotes({}) }
    } catch (failure) {
      if (!controller.signal.aborted && alive.current) { setData(null); setError(collectionError(failure).message) }
    } finally { if (!controller.signal.aborted && alive.current) setLoading(false) }
  }, [caseId])
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; activeLoad.current?.abort() } }, [load])

  function requestKey(payload: unknown) {
    const signature = JSON.stringify(payload)
    if (signature !== submission.current.signature) submission.current = { signature, key: crypto.randomUUID() }
    return submission.current.key
  }
  async function action(work: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    try { await work() }
    catch (failure) {
      if (!alive.current) return
      const result = collectionError(failure)
      setError(result.status === 409 ? '内容が更新されました。もう一度「確認して選択」から確認してください。' : Object.values(result.fields).join(' ') || result.message)
      if ([403, 404, 409].includes(result.status ?? 0)) { setMode(null); setPreview(null); setSelected([]); await load() }
    } finally { lock.current = false; if (alive.current) setBusy(false) }
  }
  const close = () => { if (!lock.current) { setMode(null); setError('') } }
  const openProfile = () => { if (!data) return; setError(''); setProfile(data.profile ?? { scenario: '', tags: [], stage: 'collection' }); setMode('profile') }
  const selectable = preview?.items.filter(item => item.state === 'selectable') ?? []
  const sourceSelectable = data?.eligible_documents.filter(item => !!item.code) ?? []
  const confirmSave = () => action(async () => {
    if (!data || !name.trim() || !sourceIds.length || sourceIds.length > 100 || !confirmed) return
    const payload = { name: name.trim(), document_ids: [...sourceIds].sort((a, b) => a - b), revision: data.source_revision, confirmed_generic: confirmed }
    await documentPatternApi.save(caseId, { ...payload, request_key: requestKey(['save', payload]) })
    if (!alive.current) return
    setMode(null); await load(); setNotice('資料セットを保存しました。同じ条件の案件で候補になります。')
  })
  const confirmApply = () => action(async () => {
    if (!preview || !selected.length) return
    const payload = { revision: preview.revision, selected_keys: [...selected].sort() }
    const result = await documentPatternApi.apply(caseId, preview.pattern.id, { ...payload, request_key: requestKey(['apply', preview.pattern.id, payload]) })
    if (!alive.current) return
    setMode(null); setSelected([]); setPreview(null)
    const refreshed = await onApplied(); if (!alive.current) return; await load()
    if (alive.current) setNotice(`${result.changed_count}件の必要資料を適用しました。${refreshed ? '' : '資料一覧を再読み込みしてください。'}`)
  })

  return <section className="dp-panel" aria-label="類似案件の資料セット" aria-busy={busy || loading}>
    <header className="dp-header"><div><h3><BookMarked size={17} aria-hidden/>類似案件の資料セット</h3><p>過去の完了案件から、弁護士が保存した資料セットを比較します。</p></div>
      <div className="dp-actions"><Button size="sm" variant="outline" disabled={busy || !data?.options.family} icon={<Settings2 size={14}/>} onClick={openProfile}>比較条件</Button>
        <Button size="sm" variant="outline" disabled={busy || !data?.can_save || !data.profile || !data.eligible_documents.length} icon={<BookMarked size={14}/>} onClick={() => { setMode('save'); setName(''); setConfirmed(false); setSourceIds([]); setError('') }}>資料セットを保存</Button></div>
    </header>
    {error && !mode && <p role="alert" className="dp-error">{error}</p>}
    {notice && <p role="status" className="dp-notice">{notice}</p>}
    {loading && <p role="status" className="dp-muted">資料セットを確認中…</p>}
    {!loading && !data && <Button size="sm" variant="outline" onClick={() => { setError(''); void load() }}>再読み込み</Button>}
    {data && !loading && <>
      <p className="dp-muted">{!data.options.family ? '先に案件の事件類型を設定してください。' : !data.profile ? '「比較条件」で具体的な事案・特徴・処理段階を設定してください。' : `比較条件：${data.options.scenarios[data.profile.scenario]} / ${data.profile.tags.map(tag => data.options.tags[tag]).join('・') || '特徴未選択'} / ${data.options.stages[data.profile.stage]}`}</p>
      {!data.can_save && <p className="dp-muted">資料セットの保存は完了した案件で利用できます。</p>}
      {data.profile && !data.suggestions.length && <p className="dp-empty">現在の条件に合う資料セットはありません。事件類型が同じだけでは候補にしません。</p>}
      {!!data.suggestions.length && <>
        <div className="dp-found"><strong>類似する完了案件の資料セットが見つかりました。</strong><span>内容を確認し、適用する資料を選んでください。</span></div>
        <ul className="dp-results">{data.suggestions.map(item => <li key={item.id}>
          <div className="dp-result-title"><strong>{item.name}</strong><span>{item.level === 'high' ? '共通点が多い' : '一部の条件が共通'} · {item.item_count}資料</span></div>
          <p className="dp-muted">参照元 {item.source_code ?? 'コード未登録'} · {new Date(item.created_at).toLocaleDateString('ja-JP')}</p>
          <p>{item.reasons.join(' / ')}</p>{!!item.differences.length && <p className="dp-warning">確認点：{item.differences.join(' / ')}</p>}
          {notes[item.id] && <p className="dp-ai-note">Gemini補足（参考）：{notes[item.id]}</p>}
          <Button size="sm" variant="outline" icon={<ListChecks size={15}/>} disabled={busy} onClick={() => void action(async () => {
            const result = await documentPatternApi.preview(caseId, item.id)
            if (alive.current) { setPreview(result); setSelected([]); setMode('preview') }
          })}>確認して選択</Button>
        </li>)}</ul>
        <div className="dp-gemini"><p className="dp-muted">Geminiには比較条件の選択値と資料数だけを送信します。氏名・本文・ファイルは送りません。</p>
          <Button size="sm" variant="ghost" icon={<Sparkles size={14}/>} disabled={busy} onClick={() => void action(async () => {
            const result = await documentPatternApi.explain(caseId)
            if (!alive.current) return
            setNotes(Object.fromEntries(result.notes.map(note => [note.pattern_id, note.text])))
            setAiStatus(result.available ? '' : result.message ?? 'Geminiを現在利用できません。候補はそのまま利用できます。')
          })}>Geminiで共通点を補足</Button></div>
        {aiStatus && <p role="status" className="dp-warning">{aiStatus}</p>}
      </>}
    </>}

    {mode && data && <InspectorShell forceOverlay className="dp-drawer" title={mode === 'profile' ? '資料比較の条件' : mode === 'save' ? '資料セットを保存' : '適用する資料を選択'} code={<BookMarked size={18}/>} onClose={close}
      subtitle={mode === 'preview' ? `${preview?.pattern.source_code ?? ''} / ${preview?.pattern.name ?? ''}` : '資料の選定・適用は弁護士が確認します。'}
      footer={<><span className="dp-muted">{mode === 'preview' ? `${selected.length}件選択中` : mode === 'save' ? `${sourceIds.length}件選択中` : '氏名などの個人情報は入力しないでください。'}</span><div className="dp-actions">
        <Button size="sm" variant="outline" disabled={busy} onClick={close}>キャンセル</Button>
        <Button size="sm" loading={busy} disabled={busy || (mode === 'profile' ? !profile.scenario : mode === 'save' ? !name.trim() || !sourceIds.length || sourceIds.length > 100 || !confirmed : !selected.length)} onClick={() => {
          if (mode === 'profile') void action(async () => {
            const result = await documentPatternApi.profile(caseId, profile, data.profile_revision)
            if (alive.current) { setData(result); setNotes({}); setMode(null); setNotice('比較条件を保存しました。') }
          })
          else if (mode === 'save') void confirmSave()
          else void confirmApply()
        }}>{mode === 'profile' ? '条件を保存' : mode === 'save' ? '資料セットを保存' : '選択した資料を適用'}</Button>
      </div></>}>
      {error && <p role="alert" className="dp-error">{error}</p>}
      <fieldset disabled={busy} className="dp-fields">
        {mode === 'profile' && <>
          <label>具体的な事案<select value={profile.scenario} onChange={e => setProfile({ ...profile, scenario: e.target.value })}><option value="">選択してください</option>{Object.entries(data.options.scenarios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <fieldset><legend>特徴（最大8件）</legend><div className="dp-tag-options">{Object.entries(data.options.tags).map(([value, label]) => <label key={value}><input type="checkbox" checked={profile.tags.includes(value)} disabled={!profile.tags.includes(value) && profile.tags.length >= 8} onChange={e => setProfile({ ...profile, tags: e.target.checked ? [...profile.tags, value] : profile.tags.filter(tag => tag !== value) })}/>{label}</label>)}</div></fieldset>
          <label>処理段階<select value={profile.stage} onChange={e => setProfile({ ...profile, stage: e.target.value })}>{Object.entries(data.options.stages).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <p className="dp-muted">事件類型：{data.options.family?.name}。同じ具体的な事案、または特徴が2件以上共通するセットを候補にします。</p>
        </>}
        {mode === 'save' && <>
          <label>資料セット名<input value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="例：解雇・有期契約・通知書あり"/></label>
          <p className="dp-muted">この完了案件の必要資料から100件まで保存します。ファイル・顧客情報・タスクは含みません。コード未登録の資料は選択できません。</p>
          <label className="dp-check"><input type="checkbox" checked={!!sourceIds.length && sourceIds.length === sourceSelectable.length} onChange={e => setSourceIds(e.target.checked ? sourceSelectable.map(item => item.id) : [])}/>すべて選択</label>
          <ul className="dp-item-list">{data.eligible_documents.map(item => <li key={item.id}><label><input type="checkbox" disabled={!item.code} checked={sourceIds.includes(item.id)} onChange={e => setSourceIds(e.target.checked ? [...sourceIds, item.id] : sourceIds.filter(id => id !== item.id))}/><span><code>{item.code ?? 'コード未登録'}</code><strong>{item.title}</strong>{item.description && <small>{item.description}</small>}</span></label></li>)}</ul>
          <label className="dp-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>資料名・説明に個人情報を含まず、再利用できる内容であることを確認しました。</label>
        </>}
        {mode === 'preview' && preview && <>
          <p>必要資料として追加する項目を選んでください。既存の不要判断や削除済み項目は変更しません。</p>
          <label className="dp-check"><input type="checkbox" disabled={!selectable.length} checked={!!selected.length && selected.length === selectable.length} onChange={e => setSelected(e.target.checked ? selectable.map(item => item.key) : [])}/>適用できる資料をすべて選択</label>
          <ul className="dp-item-list">{preview.items.map(item => <li key={item.key}><label><input type="checkbox" checked={selected.includes(item.key)} disabled={item.state !== 'selectable'} onChange={e => setSelected(e.target.checked ? [...selected, item.key] : selected.filter(key => key !== item.key))}/><span><code>{item.code ?? '—'}</code><strong>{item.title}</strong><small className={item.state === 'blocked' ? 'dp-warning' : ''}>{item.reason}</small>{item.description && <small>{item.description}</small>}</span></label></li>)}</ul>
          <p className="dp-muted">適用後もファイル、担当者、期限、タスクは新しく登録してください。過去の内容はコピーされません。</p>
        </>}
      </fieldset>
    </InspectorShell>}
  </section>
}
