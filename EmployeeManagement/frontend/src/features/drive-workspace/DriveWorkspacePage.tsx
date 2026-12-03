import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  File,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderSync,
  History,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { Button, EmptyState } from '../../components/ui'
import DriveWorkspaceDialog, { type WorkspaceDialog } from './DriveWorkspaceDialog'
import {
  driveError,
  driveWorkspaceApi,
  safeDriveUrl,
  type DriveAction,
  type DriveItem,
  type DrivePage,
} from './api'
import DriveItemActions from './DriveItemActions'
import DriveWorkspaceToolbar from './DriveWorkspaceToolbar'
import DriveCustomerDetails from './DriveCustomerDetails'
import DriveOperationHistory from './DriveOperationHistory'
import DriveListPagination from './DriveListPagination'
import {
  DRIVE_PAGE_SIZE,
  driveListPage,
  filterDriveItems,
  type DriveKindFilter,
} from './listPagination'
import './driveWorkspace.css'

const AUTO_CLIENT_DESC_LINE = /^(顧客コード|氏名|フリガナ|案件種別|地域|住所)[：:]/u

/**
 * Strips redundant auto-generated customer metadata lines that already appear
 * in the folder name & category badge, keeping only user-authored memo text.
 */
function extractCustomNote(description?: string): string {
  if (!description) return ''
  const customLines = description
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !AUTO_CLIENT_DESC_LINE.test(line))
  return customLines.join(' / ')
}

const time = (value?: string) =>
  value
    ? new Intl.DateTimeFormat('ja-JP', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Asia/Tokyo',
      }).format(new Date(value))
    : '—'

const size = (value?: string) =>
  value
    ? Number(value) < 1048576
      ? `${Math.ceil(Number(value) / 1024)} KB`
      : `${(Number(value) / 1048576).toFixed(1)} MB`
    : '—'

function getItemVisual(item: DriveItem): {
  tone: 'folder' | 'pdf' | 'doc' | 'sheet' | 'image' | 'code' | 'file'
  typeLabel: string
  Icon: typeof File
} {
  if (item.is_folder) {
    return { tone: 'folder', typeLabel: 'フォルダー', Icon: Folder }
  }
  const lower = item.name.toLowerCase()
  const mime = item.mimeType.toLowerCase()
  if (mime === 'application/vnd.google-apps.document') {
    return { tone: 'doc', typeLabel: 'Google Docs', Icon: FileText }
  }
  if (mime === 'application/vnd.google-apps.spreadsheet') {
    return { tone: 'sheet', typeLabel: 'Google Sheets', Icon: FileSpreadsheet }
  }
  if (mime.includes('pdf') || lower.endsWith('.pdf')) {
    return { tone: 'pdf', typeLabel: 'PDF', Icon: FileText }
  }
  if (
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime.includes('csv') ||
    /\.(xlsx?|csv)$/.test(lower)
  ) {
    return {
      tone: 'sheet',
      typeLabel: lower.endsWith('.csv') ? 'CSV' : 'Excel',
      Icon: FileSpreadsheet,
    }
  }
  if (
    mime.includes('word') ||
    mime.includes('document') ||
    /\.(docx?|rtf)$/.test(lower)
  ) {
    return { tone: 'doc', typeLabel: 'Word', Icon: FileText }
  }
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower)) {
    return { tone: 'image', typeLabel: '画像', Icon: FileImage }
  }
  if (mime.includes('json') || mime.startsWith('text/') || /\.(txt|json)$/.test(lower)) {
    return { tone: 'code', typeLabel: lower.endsWith('.json') ? 'JSON' : 'TXT', Icon: FileCode }
  }
  return { tone: 'file', typeLabel: 'ファイル', Icon: File }
}

export default function DriveWorkspacePage() {
  const { user } = useAuth()
  const allowed = user?.permission_names.includes('case.view') ?? false
  return <DriveWorkspace allowed={allowed} />
}

export function DriveWorkspace({ allowed }: { allowed: boolean }) {
  const [params, setParams] = useSearchParams()
  const folder = params.get('folder') ?? ''
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [trashed, setTrashed] = useState(false)
  const [kindFilter, setKindFilter] = useState<DriveKindFilter>('all')
  const [casePrefix, setCasePrefix] = useState('')
  const [revision, setRevision] = useState(0)
  const [page, setPage] = useState<DrivePage | null>(null)
  const [settledLoad, setSettledLoad] = useState('')
  const [more, setMore] = useState(false)
  const [pagination, setPagination] = useState({ key: '', index: 0 })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [recentTrash, setRecentTrash] = useState<DriveItem | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<WorkspaceDialog | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [historyItem, setHistoryItem] = useState<DriveItem | null>(null)
  const [detailItem, setDetailItem] = useState<DriveItem | null>(null)
  const moreRequest = useRef<AbortController | null>(null)
  const actionRequest = useRef<AbortController | null>(null)
  const viewKey = `${folder}|${query}|${trashed}|${casePrefix}`
  const loadKey = `${viewKey}|${revision}`
  const loading = allowed && settledLoad !== loadKey
  const currentView = useRef(viewKey)
  const [settledView, setSettledView] = useState('')
  const ready = page !== null && settledView === viewKey && !loading

  useEffect(() => {
    if (!allowed) return
    currentView.current = viewKey
    const controller = new AbortController()
    moreRequest.current?.abort()
    void driveWorkspaceApi
      .list(folder, query, trashed, controller.signal, undefined, casePrefix)
      .then(result => {
        if (!controller.signal.aborted) {
          setPage(result)
          setMore(false)
          setError('')
          setSettledView(viewKey)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(driveError(err))
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSettledLoad(loadKey)
          setMore(false)
        }
      })
    return () => controller.abort()
  }, [allowed, folder, query, trashed, revision, viewKey, loadKey, casePrefix])

  useEffect(
    () => () => {
      moreRequest.current?.abort()
      actionRequest.current?.abort()
    },
    [],
  )

  const navigate = (id: string) => {
    actionRequest.current?.abort()
    setBusy(null)
    setPagination({ key: '', index: 0 })
    setSearch('')
    setQuery('')
    setTrashed(false)
    setKindFilter('all')
    setCasePrefix('')
    setNotice('')
    setRecentTrash(null)
    setParams(id === page?.root_id ? {} : { folder: id })
  }

  function showTrash(value: boolean) {
    actionRequest.current?.abort()
    setBusy(null)
    setSearch('')
    setQuery('')
    setCasePrefix('')
    setKindFilter('all')
    setPagination({ key: '', index: 0 })
    setTrashed(value)
  }

  async function nextPage() {
    if (!page || more || !ready) return
    const target = listed.index + 1
    if (target * DRIVE_PAGE_SIZE < listed.total) {
      setPagination({ key: pagingKey, index: target })
      return
    }
    if (!page.next_page_token) return
    const controller = new AbortController()
    moreRequest.current = controller
    const key = viewKey
    setMore(true)
    try {
      let updated = page
      const seen = new Set<string>()
      while (
        updated.next_page_token &&
        filterDriveItems(updated.items, kindFilter).length < (target + 1) * DRIVE_PAGE_SIZE
      ) {
        const cursor = updated.next_page_token
        if (seen.has(cursor)) throw new Error('Repeated Drive cursor')
        seen.add(cursor)
        const next = await driveWorkspaceApi.list(
          folder,
          query,
          trashed,
          controller.signal,
          cursor,
          casePrefix,
        )
        if (controller.signal.aborted || currentView.current !== key) return
        updated = {
          ...next,
          items: [
            ...new Map([...updated.items, ...next.items].map(item => [item.id, item])).values(),
          ],
        }
        setPage(updated)
      }
      if (!controller.signal.aborted && currentView.current === key) {
        setPagination({ key: pagingKey, index: target })
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(driveError(err))
    } finally {
      if (!controller.signal.aborted) setMore(false)
    }
  }

  async function open(action: DriveAction, item: DriveItem, editText = false) {
    if (busy || !ready) return
    const controller = new AbortController()
    actionRequest.current = controller
    setBusy(item.id)
    setError('')
    try {
      const fresh = await driveWorkspaceApi.detail(item.id, controller.signal)
      const text = editText ? await driveWorkspaceApi.download(item.id, controller.signal) : undefined
      if (text && text.size > 1048576) throw new Error('text too large')
      const content = text ? await text.text() : undefined
      if (!controller.signal.aborted) setDialog({ action, item: fresh, text: content })
    } catch (err) {
      if (!controller.signal.aborted) setError(driveError(err))
    } finally {
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  async function download(item: DriveItem) {
    if (busy) return
    const controller = new AbortController()
    actionRequest.current = controller
    setBusy(item.id)
    try {
      const blob = await driveWorkspaceApi.download(item.id, controller.signal)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = item.name.replace(/[\\/\p{C}]/gu, '_')
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      if (!controller.signal.aborted) setError(driveError(err))
    } finally {
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  const counts = useMemo(() => {
    const items = page?.items ?? []
    let folders = 0
    let files = 0
    for (const item of items) {
      if (item.is_folder) folders += 1
      else files += 1
    }
    return { total: items.length, folders, files }
  }, [page])

  const pagingKey = `${viewKey}|${kindFilter}`
  const listed = driveListPage(
    page?.items ?? [],
    kindFilter,
    pagination.key === pagingKey ? pagination.index : 0,
  )
  const visibleItems = listed.items
  const animationBatchKey = `${pagingKey}|${listed.index}`

  const parentBreadcrumb =
    page && page.breadcrumbs.length > 1 ? page.breadcrumbs[page.breadcrumbs.length - 2] : null
  const currentFolderDriveUrl = page?.folder.url ? safeDriveUrl(page.folder.url) : null
  const isAtRoot = Boolean(page && page.folder.id === page.root_id)

  if (!allowed) {
    return (
      <EmptyState
        title="案件管理の権限がありません"
        description="このデモの利用には案件管理の権限が必要です。"
      />
    )
  }

  return (
    <div className="drive-v2">
      {/* ── Command Header ─────────────────────────────────────────── */}
      <header className="drive-v2-header">
        <div className="drive-v2-header-main">
          <div className="drive-v2-icon-box" aria-hidden="true">
            <FolderSync size={20} />
          </div>
          <div className="drive-v2-title-group">
            <div className="drive-v2-kicker-row">
              <span className="drive-v2-kicker">GOOGLE DRIVE WORKSPACE</span>
              <span className={`drive-v2-mode-pill ${trashed ? 'is-trash' : 'is-live'}`}>
                <span className="drive-v2-mode-dot" aria-hidden="true" />
                {trashed ? 'ゴミ箱表示中' : 'Drive直接連携'}
              </span>
            </div>
            <h1>デモ：案件管理 v2</h1>
            <p>元のフォルダー構成とファイル名をそのまま表示し、操作はGoogle Driveに直接反映されます。</p>
          </div>
        </div>

        <div className="drive-v2-header-side">
          {page && (
            <div className="drive-v2-stats-strip" aria-label="フォルダー統計">
              <div className="drive-v2-stat-chip">
                <Folder size={12.5} className="drive-v2-stat-icon" aria-hidden="true" />
                <span>フォルダー</span>
                <strong>{counts.folders}</strong>
              </div>
              <div className="drive-v2-stat-chip">
                <FileText size={12.5} className="drive-v2-stat-icon" aria-hidden="true" />
                <span>ファイル</span>
                <strong>{counts.files}</strong>
              </div>
              <div className="drive-v2-stat-chip drive-v2-stat-chip--sync">
                <Clock size={12} aria-hidden="true" />
                <span>{time(page.observed_at)}</span>
              </div>
            </div>
          )}
          <div className="drive-v2-actions">
            <Button
              variant="outline"
              size="sm"
              icon={<History size={14} />}
              onClick={() => {
                setHistoryItem(null)
                setShowHistory(true)
              }}
            >
              操作履歴
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              loading={loading}
              onClick={() => setRevision(value => value + 1)}
            >
              再読み込み
            </Button>
          </div>
        </div>
      </header>

      {/* ── Status & Feedback Banners ──────────────────────────────── */}
      {error && (
        <div role="alert" className="drive-v2-banner drive-v2-error">
          <AlertCircle size={15} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {busy && (
        <div role="status" className="drive-v2-banner drive-v2-busy">
          <Loader2 size={15} className="drive-v2-spin" aria-hidden="true" />
          <span>Google Driveからファイルを読み込み中…</span>
        </div>
      )}
      {notice && (
        <div role="status" className="drive-v2-banner drive-v2-notice">
          <div className="drive-v2-notice-main">
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>{notice}</span>
          </div>
          {recentTrash && (
            <div className="drive-v2-notice-actions">
              <Button
                variant="outline"
                size="sm"
                disabled={!ready || busy !== null}
                icon={<RotateCcw size={14} />}
                onClick={() => void open('restore', recentTrash)}
              >
                元に戻す
              </Button>
              {!trashed && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Trash2 size={14} />}
                  onClick={() => showTrash(true)}
                >
                  ゴミ箱を開く
                </Button>
              )}
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setNotice('')}
            aria-label="通知を閉じる"
          >
            <X size={14} />
          </Button>
        </div>
      )}

      {/* ── Main Drive Explorer Workspace ──────────────────────────── */}
      <section
        className={`drive-v2-browser ${trashed ? 'is-trash-mode' : ''}`}
        aria-label="Google Driveの案件フォルダー"
      >
        {/* Tier 1: Path & Breadcrumb Bar */}
        <div className="drive-v2-pathbar">
          <div className="drive-v2-path-track">
            {parentBreadcrumb && (
              <button
                type="button"
                className="drive-v2-up-btn"
                onClick={() => navigate(parentBreadcrumb.id)}
                title={`${parentBreadcrumb.name}へ戻る`}
                aria-label={`${parentBreadcrumb.name}へ戻る`}
              >
                <ArrowLeft size={13.5} aria-hidden="true" />
                <span>戻る</span>
              </button>
            )}
            <nav className="drive-v2-breadcrumbs" aria-label="フォルダーの階層">
              <ol className="drive-v2-breadcrumbs-list">
                {page?.breadcrumbs.map((part, index) => {
                  const isCurrent = part.id === page.folder.id
                  return (
                    <li key={part.id} className="drive-v2-crumb-item">
                      {index > 0 && (
                        <ChevronRight size={13} className="drive-v2-crumb-sep" aria-hidden="true" />
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(part.id)}
                        aria-current={isCurrent ? 'location' : undefined}
                        title={part.name}
                        className={`drive-v2-crumb-btn ${isCurrent ? 'is-current' : ''}`}
                      >
                        {isCurrent ? (
                          <FolderOpen size={13.5} aria-hidden="true" />
                        ) : (
                          <Folder size={13} aria-hidden="true" />
                        )}
                        <span className="drive-v2-crumb-label">{part.name}</span>
                        {index === 0 && <em className="drive-v2-root-tag">ROOT</em>}
                      </button>
                    </li>
                  )
                })}
              </ol>
            </nav>
          </div>

          <div className="drive-v2-pathbar-right" role="group" aria-label="現在のフォルダー操作">
            {page && !isAtRoot && (
              <button
                type="button"
                className="drive-v2-path-action"
                onClick={() => setDetailItem(page.folder)}
                title="現在のフォルダーの詳細を表示"
              >
                <Info size={13.5} aria-hidden="true" />
                <span>詳細</span>
              </button>
            )}
            {currentFolderDriveUrl && (
              <a
                href={currentFolderDriveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="drive-v2-path-action"
                title="現在のフォルダーをGoogle Driveで開く"
                aria-label="現在のフォルダーをDriveで開く"
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>Driveで開く</span>
              </a>
            )}
          </div>
        </div>

        {/* Tier 2: Search, Creation & Filter Toolbar */}
        <DriveWorkspaceToolbar
          search={search}
          query={query}
          onSearch={setSearch}
          onSubmit={() => {
            setPagination({ key: '', index: 0 })
            setQuery(search.trim())
          }}
          onClear={() => {
            setSearch('')
            setQuery('')
            setPagination({ key: '', index: 0 })
          }}
          casePrefix={casePrefix}
          onCasePrefix={value => {
            setCasePrefix(value)
            setPagination({ key: '', index: 0 })
          }}
          isAtRoot={isAtRoot}
          caseTypes={page?.case_types ?? []}
          kind={kindFilter}
          onKind={value => {
            setKindFilter(value)
            setPagination({ key: '', index: 0 })
          }}
          counts={counts}
          ready={ready}
          trashed={trashed}
          onTrash={showTrash}
          canAdd={Boolean(page?.folder.can_add)}
          onCreate={action => {
            if (page) setDialog({ action, item: page.folder })
          }}
        />

        {/* Active Search / Trash Context Strip */}
        {(query || trashed || casePrefix) && (
          <div className="drive-v2-context-strip">
            {trashed && (
              <span className="drive-v2-context-chip is-trash">
                <Trash2 size={12} aria-hidden="true" />
                このフォルダー内のゴミ箱を表示しています（復元または確認が可能です）
              </span>
            )}
            {casePrefix && (
              <span className="drive-v2-context-chip">
                種別フィルタ:{' '}
                <strong>
                  {casePrefix === 'unclassified'
                    ? '未分類'
                    : (() => {
                        const found = page?.case_types.find(t => t.prefix === casePrefix)
                        return found ? `${found.prefix}・${found.name}` : casePrefix
                      })()}
                </strong>
                <button
                  type="button"
                  className="drive-v2-chip-clear"
                  onClick={() => {
                    setCasePrefix('')
                    setPagination({ key: '', index: 0 })
                  }}
                  aria-label="種別フィルタを解除"
                >
                  <X size={11} />
                </button>
              </span>
            )}
            {query && (
              <span className="drive-v2-context-chip is-query">
                <Search size={12} aria-hidden="true" />
                検索キーワード: <strong>{query}</strong>
              </span>
            )}
          </div>
        )}

        {/* Tier 3: High-Density Operational File & Folder Table */}
        <div className="drive-v2-list" aria-busy={loading}>
          {loading ? (
            <div role="status" className="drive-v2-loading-shell">
              <div className="drive-v2-loading-caption">
                <Loader2 size={15} className="drive-v2-spin" aria-hidden="true" />
                <span>Driveのフォルダーを読み込み中…</span>
              </div>
              <div className="drive-v2-skeleton-list" aria-hidden="true">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="drive-v2-skeleton-row">
                    <span className="drive-v2-sk-icon" />
                    <span className="drive-v2-sk-main" />
                    <span className="drive-v2-sk-pill" />
                    <span className="drive-v2-sk-meta" />
                  </div>
                ))}
              </div>
            </div>
          ) : ready && visibleItems.length === 0 ? (
            <div className="drive-v2-empty-wrap">
              <EmptyState
                title={
                  trashed
                    ? 'このフォルダーのゴミ箱は空です'
                    : kindFilter !== 'all' && page.items.length > 0
                    ? '選択した種別の項目はありません'
                    : '該当する項目がありません'
                }
                description={
                  trashed
                    ? 'このフォルダー直下の項目を表示しています。検索条件がある場合は解除して確認してください。'
                    : 'フォルダーの作成、ファイルのアップロード、または検索条件の解除をお試しください。'
                }
                action={
                  trashed ? (
                    <Button variant="outline" size="sm" onClick={() => showTrash(false)}>
                      通常の一覧に戻る
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            ready && (
              <div
                tabIndex={0}
                role="region"
                aria-label="Google Driveの案件フォルダー一覧"
                className="drive-v2-table-wrap"
              >
                <table className="drive-v2-table">
                  <thead>
                    <tr className="drive-v2-columns">
                      <th scope="col">名称</th>
                      <th scope="col" className="is-kind">
                        種別 / 区分
                      </th>
                      <th scope="col" className="is-num">
                        サイズ
                      </th>
                      <th scope="col" className="is-time">
                        更新日時
                      </th>
                      <th scope="col" className="is-actions">
                        操作
                      </th>
                    </tr>
                  </thead>
                  <tbody key={animationBatchKey}>
                    {visibleItems.map((item, idx) => {
                      const visual = getItemVisual(item)
                      const ItemIcon = visual.Icon
                      const customNote = item.is_folder ? '' : extractCustomNote(item.description)
                      const catPrefix = item.case_category?.prefix.toLowerCase() ?? ''
                      const clientName = item.customer_info?.client_name?.trim() ?? ''
                      const clientAddress = item.customer_info?.client_address?.trim() ?? ''

                      return (
                        <tr
                          key={item.id}
                          style={{ '--row-index': idx } as CSSProperties}
                          className={`drive-v2-row ${item.is_folder ? 'is-folder' : 'is-file'} ${
                            catPrefix ? `has-cat drive-v2-row--${catPrefix}` : ''
                          } ${busy === item.id ? 'is-busy' : ''}`}
                          aria-label={item.name}
                          onClick={event => {
                            if (
                              item.is_folder &&
                              !trashed &&
                              !(event.target as Element).closest(
                                'button,a,input,select,textarea,[data-row-actions]',
                              ) &&
                              !window.getSelection()?.toString()
                            ) {
                              navigate(item.id)
                            }
                          }}
                        >
                          {/* Col 1: Name + Structured Client Sub-line */}
                          <th scope="row" className="drive-v2-cell-name">
                            <div className="drive-v2-name">
                              <div
                                className={`drive-v2-item-icon drive-v2-item-icon--${visual.tone} ${
                                  catPrefix ? `is-cat-${catPrefix}` : ''
                                }`}
                                aria-hidden="true"
                              >
                                <ItemIcon size={16} />
                              </div>
                              <div className="drive-v2-name-body">
                                <div className="drive-v2-name-headline">
                                  {item.is_folder && !trashed ? (
                                    <button
                                      type="button"
                                      className="drive-v2-folder-link"
                                      onClick={() => navigate(item.id)}
                                    >
                                      <span>{item.name}</span>
                                      <ChevronRight
                                        size={14}
                                        className="drive-v2-folder-arrow"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  ) : (
                                    <strong className="drive-v2-file-title">{item.name}</strong>
                                  )}
                                  {item.protected && (
                                    <span
                                      className="drive-v2-protected-pill"
                                      title="既存の案件処理により保護されています"
                                    >
                                      <ShieldAlert size={11} aria-hidden="true" />
                                      保護対象
                                    </span>
                                  )}
                                </div>

                                {(clientName || clientAddress || customNote) && (
                                  <div className="drive-v2-submeta">
                                    {clientName && (
                                      <span className="drive-v2-submeta-item">
                                        <UserRound size={11} aria-hidden="true" />
                                        <span>{clientName}</span>
                                      </span>
                                    )}
                                    {clientAddress && (
                                      <span className="drive-v2-submeta-item">
                                        <MapPin size={11} aria-hidden="true" />
                                        <span>{clientAddress}</span>
                                      </span>
                                    )}
                                    {customNote && (
                                      <span
                                        className="drive-v2-submeta-note"
                                        title={customNote}
                                      >
                                        {customNote}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </th>

                          {/* Col 2: Category / File Kind Pill */}
                          <td className="drive-v2-cell-kind">
                            {item.case_category ? (
                              <span
                                className={`drive-v2-cat-pill drive-v2-cat-pill--${catPrefix}`}
                              >
                                <code>{item.case_category.reference}</code>
                                <span>{item.case_category.name}</span>
                              </span>
                            ) : (
                              <span
                                className={`drive-v2-type-pill drive-v2-type-pill--${visual.tone}`}
                              >
                                {visual.typeLabel}
                              </span>
                            )}
                          </td>

                          {/* Col 3: Size */}
                          <td className="drive-v2-cell-size">
                            <span className="drive-v2-size">
                              {item.is_folder ? '—' : size(item.size)}
                            </span>
                          </td>

                          {/* Col 4: Modified Timestamp */}
                          <td className="drive-v2-cell-time">
                            <time dateTime={item.modifiedTime}>{time(item.modifiedTime)}</time>
                          </td>

                          {/* Col 5: Compact Action Menu */}
                          <td className="drive-v2-cell-actions">
                            <div className="drive-v2-row-actions-wrap" data-row-actions>
                              <DriveItemActions
                                item={item}
                                trashed={trashed}
                                disabled={busy !== null}
                                onDetail={target => setDetailItem(target)}
                                onAction={(action, target, text) => void open(action, target, text)}
                                onDownload={target => void download(target)}
                                onHistory={target => {
                                  setHistoryItem(target)
                                  setShowHistory(true)
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>

        {/* Footer */}
        {ready && (
          <footer className="drive-v2-footer">
            <div className="drive-v2-footer-meta">
              <span>
                <strong>
                  {listed.start}–{listed.end}
                </strong>{' '}
                / 取得済み{listed.total}件{page.next_page_token ? '（続きあり）' : ''}
              </span>
            </div>
            <DriveListPagination
              index={listed.index}
              pageCount={listed.pageCount}
              hasMore={Boolean(page.next_page_token)}
              loading={more}
              onChange={index => setPagination({ key: pagingKey, index })}
              onNext={() => void nextPage()}
            />
            <span className="drive-v2-page-size">表示件数：10件</span>
          </footer>
        )}
      </section>

      {/* ── Operation Dialog ───────────────────────────────────────── */}
      {dialog && (
        <DriveWorkspaceDialog
          key={`${dialog.action}:${dialog.item.id}`}
          dialog={dialog}
          caseTypes={page?.case_types ?? []}
          onClose={() => setDialog(null)}
          onSaved={(message, updated) => {
            setRecentTrash(dialog.action === 'trash' ? updated : null)
            setDialog(null)
            setNotice(message)
            setRevision(value => value + 1)
          }}
        />
      )}

      {showHistory && (
        <DriveOperationHistory item={historyItem} onClose={() => setShowHistory(false)} />
      )}
      {detailItem && (
        <DriveCustomerDetails
          key={detailItem.id}
          item={detailItem}
          caseTypes={page?.case_types ?? []}
          onClose={() => setDetailItem(null)}
          onDescribe={target => {
            setDetailItem(null)
            void open('describe', target)
          }}
          onSaved={updated => {
            setPage(current =>
              current
                ? {
                    ...current,
                    items: current.items.map(item => (item.id === updated.id ? updated : item)),
                    folder: current.folder.id === updated.id ? updated : current.folder,
                    breadcrumbs: current.breadcrumbs.map(item =>
                      item.id === updated.id ? { ...item, name: updated.name } : item,
                    ),
                  }
                : null,
            )
          }}
        />
      )}
    </div>
  )
}
