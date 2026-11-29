import { useEffect, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import api from '../../../services/api'
import { Button } from '../../../components/ui/Button'

type ExportState = { folder: { status: string; url: string | null }; counts: Record<string, number>; can_sync: boolean }

export default function ApprovedDocumentsFolder({ caseId, revision }: { caseId: number; revision: unknown }) {
  const [state, setState] = useState<ExportState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState(null)
    setMessage('')
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      try {
        const result = await api.get<ExportState>(`/case-files/${caseId}/approved-documents`, { signal: controller.signal })
        if (controller.signal.aborted) return
        setMessage('')
        setState(result.data)
        if (result.data.counts.pending > 0) timer = setTimeout(() => { void load() }, 5000)
      } catch {
        if (!controller.signal.aborted) setMessage('確認済み資料の同期状態を取得できません。')
      }
    }
    const focus = () => { if (timer) clearTimeout(timer); void load() }
    void load()
    window.addEventListener('focus', focus)
    return () => { controller.abort(); if (timer) clearTimeout(timer); window.removeEventListener('focus', focus) }
  }, [caseId, revision, reload])

  async function sync() {
    setBusy(true); setMessage('')
    try {
      await api.post(`/case-files/${caseId}/approved-documents/sync`, {})
      setReload(value => value + 1)
    } catch { setMessage('同期を開始できませんでした。権限と接続を確認してください。') }
    finally { setBusy(false) }
  }

  const url = state?.folder.url
  const safeUrl = url && /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[\w-]+$/.test(url) ? url : null
  return <div className="my-3 flex flex-wrap items-center gap-2 border-y border-[var(--tm-border)] py-3 text-sm">
    <div className="min-w-0 flex-1 basis-52">
      <strong className="text-[var(--tm-text-primary)]">確認済み資料</strong>
      <p className="mt-1 text-xs text-[var(--tm-text-muted)]">各資料の確認済み最新版のみ。アップロード・旧版は作成書類で保持します。</p>
      <p className="mt-1 text-xs text-[var(--tm-text-muted)]" role="status">
        {message || (state ? `${state.counts.synced ?? 0}件同期済み${state.counts.pending ? ` ・ ${state.counts.pending}件同期中` : ''}${state.counts.failed ? ` ・ ${state.counts.failed}件再試行が必要` : ''}` : '同期状態を確認中…')}
      </p>
    </div>
    {safeUrl && <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--tm-border)] px-3 text-[var(--tm-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--tm-focus-ring)]"><ExternalLink size={15}/>Driveで開く</a>}
    {state?.can_sync && <Button icon={<RefreshCw size={15}/>} loading={busy} onClick={() => { void sync() }}>同期</Button>}
    {!state && message && <Button onClick={() => setReload(value => value + 1)}>再読み込み</Button>}
  </div>
}
