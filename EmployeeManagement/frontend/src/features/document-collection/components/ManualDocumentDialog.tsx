import { Plus } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { Button, ModalShell } from '../../../components/ui'
import { documentCollectionApi } from '../api'
import { collectionError } from '../errors'

const inputClass = 'w-full min-w-0 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] px-3 py-2.5 text-base text-[var(--tm-text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--tm-primary)] sm:text-sm'

export default function ManualDocumentDialog({ caseId, onClose, onCreated }: {
  caseId: number; onClose: () => void; onCreated: (id: number) => void
}) {
  const id = useId()
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const submission = useRef({ signature: '', key: '' })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    if (!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(code.trim().toUpperCase())) { setError('資料コードは64文字以内の半角英数字・ハイフン・アンダースコア・ピリオドで入力してください。'); return }
    if (!title.trim()) { setError('資料名を入力してください。'); return }
    const payload = { document_code: code.trim().toUpperCase(), title: title.trim(), description: description.trim() || null }
    const signature = JSON.stringify(payload)
    if (signature !== submission.current.signature) submission.current = { signature, key: crypto.randomUUID() }
    inFlight.current = true; setSaving(true); setError('')
    try {
      const item = await documentCollectionApi.createManual(caseId, { ...payload, request_key: submission.current.key })
      onCreated(item.id)
    } catch (failure) {
      const result = collectionError(failure)
      setError(result.status === 409 ? '同じ送信がすでに処理されています。資料一覧を確認してください。'
        : Object.values(result.fields).join(' ') || result.message)
    } finally { inFlight.current = false; setSaving(false) }
  }

  return <ModalShell isOpen onClose={onClose} title="必要資料を追加" description="一覧にない資料を、この案件専用の必要資料として追加します。" size="lg" dismissible={!saving}>
    <form onSubmit={event => void submit(event)} className="space-y-5">
      <fieldset disabled={saving} className="space-y-4">
        <label className="grid gap-2 text-sm text-[var(--tm-text-secondary)]" htmlFor={`${id}-code`}>
          <span>資料コード <span className="text-[var(--tm-danger)]">*</span></span>
          <input className={inputClass} id={`${id}-code`} data-modal-autofocus required maxLength={64} value={code} onChange={event => setCode(event.target.value)} placeholder="例：ADD-001" autoCapitalize="characters" spellCheck={false} />
        </label>
        <label className="grid gap-2 text-sm text-[var(--tm-text-secondary)]" htmlFor={`${id}-title`}>
          <span>資料名 <span className="text-[var(--tm-danger)]">*</span></span>
          <input className={inputClass} id={`${id}-title`} required maxLength={255} value={title} onChange={event => setTitle(event.target.value)} placeholder="例：解雇通知書、勤務シフト表" />
        </label>
        <label className="grid gap-2 text-sm text-[var(--tm-text-secondary)]" htmlFor={`${id}-description`}>
          <span>資料の説明 <small>任意</small></span>
          <textarea className={inputClass} id={`${id}-description`} rows={4} maxLength={5000} value={description} onChange={event => setDescription(event.target.value)} />
        </label>
      </fieldset>
      <p className="text-xs leading-5 text-[var(--tm-text-muted)]">作成日時と作成者は保存時に自動記録されます。</p>
      <p className="text-xs leading-5 text-[var(--tm-text-muted)]">共通の資料マスターには追加されません。ファイルの登録やタスクの作成は、追加後の資料詳細から行えます。</p>
      {error && <p role="alert" className="text-sm text-[var(--tm-danger)]">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-[var(--tm-border)] pt-4">
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>キャンセル</Button>
        <Button type="submit" variant="primary" loading={saving} icon={<Plus size={16} />}>追加して詳細を開く</Button>
      </div>
    </form>
  </ModalShell>
}
