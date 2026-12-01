import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowUpLeft,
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
  FolderPlus,
  FolderSync,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { Button, EmptyState, ModalShell } from '../../components/ui'
import DriveWorkspaceDialog, { type WorkspaceDialog } from './DriveWorkspaceDialog'
import {
  driveError,
  driveWorkspaceApi,
  safeDriveUrl,
  type DriveAction,
  type DriveItem,
  type DriveOperation,
  type DrivePage,
} from './api'
import DriveItemActions from './DriveItemActions'
import DriveListPagination from './DriveListPagination'
import {
  DRIVE_PAGE_SIZE,
  driveListPage,
  filterDriveItems,
  type DriveKindFilter,
} from './listPagination'
import './driveWorkspace.css'

const actionLabels: Record<DriveAction, string> = {
  create_client: '顧客フォルダー作成',
  create_folder: 'フォルダー作成',
  upload: 'アップロード',
  rename: '名前変更',
  describe: '説明更新',
  replace: 'ファイル更新',
  trash: 'ゴミ箱へ移動',
  restore: '復元',
}

const AUTO_CLIENT_DESC_LINE = /^(顧客コード|氏名|フリガナ|案件種別|住所)[：:]/u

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
    return { tone: 'sheet', typeLabel: lower.endsWith('.csv') ? 'CSV' : 'Excel', Icon: FileSpreadsheet }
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
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<WorkspaceDialog | null>(null)
  const [history, setHistory] = useState<DriveOperation[] | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [historyError, setHistoryError] = useState('')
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

  useEffect(() => {
    if (!showHistory) return
    const controller = new AbortController()
    void driveWorkspaceApi
      .history(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setHistory(result)
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setHistoryError(driveError(err))
          setHistory([])
        }
      })
    return () => controller.abort()
  }, [showHistory])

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
    setParams(id === page?.root_id ? {} : { folder: id })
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
      {/* ── Compact Command Header ─────────────────────────────────── */}
      <header className="drive-v2-header">
        <div className="drive-v2-header-main">
          <div className="drive-v2-icon-box" aria-hidden="true">
            <FolderSync size={19} />
          </div>
          <div className="drive-v2-title-group">
            <div className="drive-v2-kicker-row">
              <span className="drive-v2-kicker">GOOGLE DRIVE WORKSPACE</span>
              <span className={`drive-v2-mode-pill ${trashed ? 'is-trash' : 'is-live'}`}>
                <span className="drive-v2-mode-dot" aria-hidden="true" />
                {trashed ? 'ゴミ箱表示中' : 'Drive直接連携'}
              </span>
            </div>
            <div className="drive-v2-heading-line">
              <h1>デモ：案件管理 v2</h1>
              <p>元のフォルダー構成とファイル名をそのまま表示し、操作はGoogle Driveに直接反映されます。</p>
            </div>
          </div>
        </div>

        <div className="drive-v2-header-side">
          {page && (
            <div className="drive-v2-stats-strip" aria-label="フォルダー統計">
              <div className="drive-v2-stat-chip">
                <span>フォルダー</span>
                <strong>{counts.folders}</strong>
              </div>
              <div className="drive-v2-stat-chip">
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
                setHistory(null)
                setHistoryError('')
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
      <section className="drive-v2-browser" aria-label="Google Driveの案件フォルダー">
        {/* Tier 1: Path & Breadcrumb Bar */}
        <div className="drive-v2-pathbar">
          <div className="drive-v2-pathbar-left">
            {parentBreadcrumb && (
              <button
                type="button"
                className="drive-v2-up-btn"
                onClick={() => navigate(parentBreadcrumb.id)}
                title={`${parentBreadcrumb.name}へ戻る`}
              >
                <ArrowUpLeft size={13.5} aria-hidden="true" />
                <span>上の階層へ</span>
              </button>
            )}
            <nav className="drive-v2-breadcrumbs" aria-label="フォルダーの階層">
              {page?.breadcrumbs.map((part, index) => {
                const isCurrent = part.id === page.folder.id
                return (
                  <span key={part.id} className="drive-v2-crumb-item">
                    {index > 0 && (
                      <ChevronRight size={13} className="drive-v2-crumb-sep" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      onClick={() => navigate(part.id)}
                      aria-current={isCurrent ? 'location' : undefined}
                      className={`drive-v2-crumb-btn ${isCurrent ? 'is-current' : ''}`}
                    >
                      {isCurrent ? (
                        <FolderOpen size={13.5} aria-hidden="true" />
                      ) : (
                        <Folder size={13} aria-hidden="true" />
                      )}
                      <span>{part.name}</span>
                      {index === 0 && <em className="drive-v2-root-tag">ROOT</em>}
                    </button>
                  </span>
                )
              })}
            </nav>
          </div>

          {currentFolderDriveUrl && (
            <a
              href={currentFolderDriveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="drive-v2-folder-ext"
            >
              <ExternalLink size={12.5} aria-hidden="true" />
              <span>現在のフォルダーをDriveで開く</span>
            </a>
          )}
        </div>

        {/* Tier 2: Single-Line Unified Command Toolbar */}
        <div className="drive-v2-toolbar">
          <div className="drive-v2-toolbar-left">
            <form
              className="drive-v2-search-form"
              onSubmit={event => {
                event.preventDefault()
                setPagination({ key: '', index: 0 })
                setQuery(search.trim())
              }}
            >
              <label className="drive-v2-search-box">
                <Search size={14} aria-hidden="true" />
                <input
                  aria-label="このフォルダー内の名前を検索"
                  placeholder="フォルダー内を検索…"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    className="drive-v2-search-clear"
                    aria-label="検索入力をクリア"
                    onClick={() => {
                      setSearch('')
                      if (query) {
                        setQuery('')
                        setPagination({ key: '', index: 0 })
                      }
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </label>
              <Button variant="outline" type="submit" size="sm">
                検索
              </Button>
              {query && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch('')
                    setQuery('')
                    setPagination({ key: '', index: 0 })
                  }}
                >
                  解除
                </Button>
              )}
            </form>

            {isAtRoot && (
              <label className="drive-v2-category-filter">
                <span className="drive-v2-category-prefix">種別</span>
                <select
                  value={casePrefix}
                  onChange={event => {
                    setCasePrefix(event.target.value)
                    setPagination({ key: '', index: 0 })
                  }}
                  aria-label="案件種別で絞り込み"
                >
                  <option value="">すべて</option>
                  {(page?.case_types ?? []).map(type => (
                    <option key={type.prefix} value={type.prefix}>
                      {type.prefix}・{type.name}
                    </option>
                  ))}
                  <option value="unclassified">未分類</option>
                </select>
              </label>
            )}

            {/* Kind Filter Segmented Control */}
            <div className="drive-v2-kind-tabs" role="group" aria-label="表示種別">
              <button
                type="button"
                aria-pressed={kindFilter === 'all'}
                className={`drive-v2-kind-tab ${kindFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => {
                  setKindFilter('all')
                  setPagination({ key: '', index: 0 })
                }}
              >
                すべて
                {ready && <span className="drive-v2-kind-count">{counts.total}</span>}
              </button>
              <button
                type="button"
                aria-pressed={kindFilter === 'folders'}
                className={`drive-v2-kind-tab ${kindFilter === 'folders' ? 'is-active' : ''}`}
                onClick={() => {
                  setKindFilter('folders')
                  setPagination({ key: '', index: 0 })
                }}
              >
                フォルダー
                {ready && <span className="drive-v2-kind-count">{counts.folders}</span>}
              </button>
              <button
                type="button"
                aria-pressed={kindFilter === 'files'}
                className={`drive-v2-kind-tab ${kindFilter === 'files' ? 'is-active' : ''}`}
                onClick={() => {
                  setKindFilter('files')
                  setPagination({ key: '', index: 0 })
                }}
              >
                ファイル
                {ready && <span className="drive-v2-kind-count">{counts.files}</span>}
              </button>
            </div>

            {/* Trash Toggle Pill (clean pill, screen-reader accessible checkbox) */}
            <label className={`drive-v2-trash-toggle ${trashed ? 'is-active' : ''}`}>
              <input
                type="checkbox"
                className="drive-v2-sr-checkbox"
                checked={trashed}
                onChange={event => {
                  setTrashed(event.target.checked)
                  setPagination({ key: '', index: 0 })
                }}
              />
              <Trash2 size={13.5} aria-hidden="true" />
              <span>ゴミ箱</span>
            </label>
          </div>

          {!trashed && ready && page.folder.can_add && (
            <div className="drive-v2-create-actions">
              <Button
                variant="outline"
                size="sm"
                icon={<FolderPlus size={14} />}
                onClick={() => setDialog({ action: 'create_folder', item: page.folder })}
              >
                フォルダー
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<Upload size={14} />}
                onClick={() => setDialog({ action: 'upload', item: page.folder })}
              >
                アップロード
              </Button>
              {isAtRoot && (
                <Button
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() => setDialog({ action: 'create_client', item: page.folder })}
                >
                  顧客を追加
                </Button>
              )}
            </div>
          )}
        </div>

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
            <div role="status" className="drive-v2-empty">
              <Loader2 size={20} className="drive-v2-spin" aria-hidden="true" />
              <p>Driveのフォルダーを読み込み中…</p>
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
                description="フォルダーの作成、ファイルのアップロード、または検索条件の解除をお試しください。"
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
                  <tbody>
                    {visibleItems.map(item => {
                      const visual = getItemVisual(item)
                      const ItemIcon = visual.Icon
                      const customNote = extractCustomNote(item.description)
                      const itemDriveUrl = safeDriveUrl(item.url)

                      return (
                        <tr
                          key={item.id}
                          className={`drive-v2-row ${item.is_folder ? 'is-folder' : 'is-file'} ${
                            busy === item.id ? 'is-busy' : ''
                          }`}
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
                          {/* Col 1: Name + Optional User Memo */}
                          <th scope="row" className="drive-v2-cell-name">
                            <div className="drive-v2-name">
                              <div
                                className={`drive-v2-item-icon drive-v2-item-icon--${visual.tone}`}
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
                                {customNote && (
                                  <p className="drive-v2-item-note" title={customNote}>
                                    {customNote}
                                  </p>
                                )}
                              </div>
                            </div>
                          </th>

                          {/* Col 2: Category / File Kind Pill */}
                          <td className="drive-v2-cell-kind">
                            {item.case_category ? (
                              <span
                                className={`drive-v2-cat-pill drive-v2-cat-pill--${item.case_category.prefix.toLowerCase()}`}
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

                          {/* Col 5: Quick Open + Action Menu */}
                          <td className="drive-v2-cell-actions">
                            <div className="drive-v2-row-actions-wrap" data-row-actions>
                              {itemDriveUrl && (
                                <a
                                  href={itemDriveUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="drive-v2-quick-drive"
                                  aria-label={`${item.name}をDriveで開く`}
                                  title="Google Driveで開く"
                                >
                                  <ExternalLink size={14} />
                                </a>
                              )}
                              <DriveItemActions
                                item={item}
                                trashed={trashed}
                                disabled={busy !== null}
                                onAction={(action, target, text) => void open(action, target, text)}
                                onDownload={target => void download(target)}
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
          onSaved={message => {
            setDialog(null)
            setNotice(message)
            setRevision(value => value + 1)
          }}
        />
      )}

      {/* ── Operation History Modal ────────────────────────────────── */}
      <ModalShell
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        title="デモの操作履歴"
        description="直近50件の操作を表示します。Google Drive上で直接行った変更は、この履歴には含まれません。"
        size="lg"
      >
        {historyError && (
          <p role="alert" className="drive-v2-error">
            {historyError}
          </p>
        )}
        {!history ? (
          <div role="status" className="drive-v2-empty">
            <Loader2 size={18} className="drive-v2-spin" aria-hidden="true" />
            <p>履歴を読み込み中…</p>
          </div>
        ) : history.length === 0 ? (
          <p className="drive-v2-empty">操作履歴はありません。</p>
        ) : (
          <ol className="drive-v2-history">
            {history.map(operation => {
              const targetName = operation.result?.item.name ?? operation.before?.name ?? '—'
              const isCompleted = operation.status === 'completed'
              return (
                <li key={operation.id} className="drive-v2-history-item">
                  <div className="drive-v2-history-top">
                    <div className="drive-v2-history-title">
                      <span
                        className={`drive-v2-history-action drive-v2-history-action--${operation.action}`}
                      >
                        {actionLabels[operation.action]}
                      </span>
                      <strong>{targetName}</strong>
                    </div>
                    <span
                      className={`drive-v2-history-status ${
                        isCompleted ? 'is-completed' : 'is-pending'
                      }`}
                    >
                      {isCompleted ? 'Driveに反映済み' : '未確認：Driveで結果を確認してください'}
                    </span>
                  </div>
                  <div className="drive-v2-history-meta">
                    <span>{operation.actor_name}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={operation.created_at}>{time(operation.created_at)}</time>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </ModalShell>
    </div>
  )
}
