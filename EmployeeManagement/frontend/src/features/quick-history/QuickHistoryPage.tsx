import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  History,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  UserRound,
  X,
} from 'lucide-react'
import { Button, EmptyState, UserAvatar } from '../../components/ui'
import { ButtonSpinner, MobileCardSkeleton, TableSkeleton } from '../../components/loading'
import { CasePageHeader } from '../case-management/CasePrimitives'
import { driveHistoryCustomerPath, quickHistoryApi, type HistoryFilters, type HistoryPage, type HistorySort } from './api'
import { quickHistoryCopy } from './copy'
import QuickHistoryForm from './QuickHistoryForm'
import { useDriveCustomerDirectory } from './useDriveCustomerDirectory'
import './quickHistory.css'

const PAGE_SIZE = 15
const initialFilters: HistoryFilters = {
  q: '',
  author_id: '',
  from: '',
  to: '',
  created_from: '',
  created_to: '',
  sort: 'newest',
  page: 1,
  per_page: PAGE_SIZE,
}

function buildPageNumbers(current: number, last: number): Array<number | 'ellipsis'> {
  if (last <= 7) return Array.from({ length: last }, (_, idx) => idx + 1)
  const pages: Array<number | 'ellipsis'> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(last - 1, current + 1)
  if (start > 2) pages.push('ellipsis')
  for (let p = start; p <= end; p++) pages.push(p)
  if (end < last - 1) pages.push('ellipsis')
  pages.push(last)
  return pages
}

function localIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function getDatePresets() {
  const today = new Date()
  const todayStr = localIsoDate(today)
  const sevenDaysAgo = new Date(today)
  sevenDaysAgo.setDate(today.getDate() - 6)
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
  return {
    today: { from: todayStr, to: todayStr },
    last7d: { from: localIsoDate(sevenDaysAgo), to: todayStr },
    month: { from: localIsoDate(monthStart), to: todayStr },
  }
}

function formatDateParts(value: string, locale: string) {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return { date: value, time: '' }
  const date = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed)
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed)
  return { date, time }
}

export function QuickHistoryWorkspace({customerScope}: {customerScope: string}) {
  const { i18n } = useTranslation()
  const vietnamese = (i18n.resolvedLanguage ?? i18n.language).startsWith('vi')
  const locale = vietnamese ? 'vi-VN' : 'ja-JP'
  const copy = vietnamese ? quickHistoryCopy.vi : quickHistoryCopy.ja

  const [filters, setFilters] = useState<HistoryFilters>(initialFilters)
  const [data, setData] = useState<HistoryPage | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [errorKey, setErrorKey] = useState('')
  const [adding, setAdding] = useState(false)
  const [saved, setSaved] = useState(false)
  const [reload, setReload] = useState(0)
  const [expandedIds, setExpandedIds] = useState<number[]>([])
  const [copiedId, setCopiedId] = useState<number | null>(null)

  function toggleExpand(id: number) {
    setExpandedIds(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]))
  }

  async function copyContent(id: number, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      window.setTimeout(() => {
        setCopiedId(current => (current === id ? null : current))
      }, 1600)
    } catch {
      // Clipboard unavailable
    }
  }

  const sortOrder: HistorySort = filters.sort ?? 'newest'
  const invalidDates = Boolean(filters.from && filters.to && filters.from > filters.to)
  const requestKey = `${filters.q}|${filters.author_id}|${filters.from}|${filters.to}|${filters.created_from ?? ''}|${filters.created_to ?? ''}|${sortOrder}|${filters.page}|${reload}`
  const loading = !invalidDates && settledKey !== requestKey
  const error = !invalidDates && errorKey === requestKey
  // Load the lightweight catalog after the feed, and retain it across form openings.
  const directory = useDriveCustomerDirectory(data ? customerScope : '')
  const hasActiveFilters = Boolean(
    filters.q.trim()
    || filters.author_id
    || filters.from
    || filters.to
    || filters.created_from
    || filters.created_to,
  )
  const isInitialLoading = loading && data === null
  const isRefreshing = loading && data !== null

  useEffect(() => {
    if (invalidDates) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      quickHistoryApi
        .list(filters, controller.signal)
        .then(result => {
          if (!controller.signal.aborted) {
            setData(result)
            setErrorKey('')
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setErrorKey(requestKey)
        })
        .finally(() => {
          if (!controller.signal.aborted) setSettledKey(requestKey)
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [filters, requestKey, invalidDates])

  function changeFilter(key: 'q' | 'author_id' | 'from' | 'to', value: string) {
    setFilters(current => ({ ...current, [key]: value, page: 1 }))
    setSaved(false)
  }

  function changeSort(nextSort: HistorySort) {
    if (nextSort === sortOrder) return
    setFilters(current => ({ ...current, sort: nextSort, page: 1 }))
    setSaved(false)
  }

  function applyCreatedRange(createdFrom: string, createdTo: string) {
    setFilters(current => ({ ...current, created_from: createdFrom, created_to: createdTo, page: 1 }))
    setSaved(false)
  }

  function resetFilters() {
    setFilters(current => ({ ...initialFilters, sort: current.sort ?? 'newest' }))
    setSaved(false)
  }

  const presets = getDatePresets()
  const createdFrom = filters.created_from ?? ''
  const createdTo = filters.created_to ?? ''
  const activePreset =
    !createdFrom && !createdTo
      ? 'all'
      : createdFrom === presets.today.from && createdTo === presets.today.to
      ? 'today'
      : createdFrom === presets.last7d.from && createdTo === presets.last7d.to
      ? 'last7d'
      : createdFrom === presets.month.from && createdTo === presets.month.to
      ? 'month'
      : 'custom'

  const visibleEntries = useMemo(
    () => (data?.entries ?? []).slice(0, PAGE_SIZE),
    [data],
  )

  const pageSize = Math.min(data?.pagination.per_page ?? PAGE_SIZE, PAGE_SIZE)
  const rangeStart = data && data.pagination.total > 0 ? (data.pagination.current_page - 1) * pageSize + 1 : 0
  const rangeEnd = data ? Math.min(rangeStart + visibleEntries.length - 1, data.pagination.total) : 0
  const pageNumbers = data ? buildPageNumbers(data.pagination.current_page, data.pagination.last_page) : []

  return (
    <div className="cm-case-list-page qh-page" aria-label={copy.title}>
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="cm-case-list-shell">
        <section className="cm-clv-hero" aria-label={copy.title}>
          <CasePageHeader
            title={copy.title}
            description={copy.description}
            kicker={
              <>
                <History size={12} aria-hidden="true" />
                {copy.kicker}
              </>
            }
            showIllustration={false}
            actions={
              <>
                <button
                  type="button"
                  className="dc-button"
                  disabled={loading}
                  onClick={() => setReload(current => current + 1)}
                >
                  {isRefreshing ? <ButtonSpinner size={14} /> : <RefreshCw size={14} aria-hidden="true" />}
                  {isRefreshing ? copy.refreshing : copy.refresh}
                </button>
                <button
                  type="button"
                  className="dc-button dc-primary"
                  onClick={() => {
                    setSaved(false)
                    setAdding(true)
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  {copy.add}
                </button>
              </>
            }
          />
        </section>
      </div>

      {/* ── Main Workspace ─────────────────────────────────────────── */}
      <main className="cm-case-list-shell cm-case-list-workspace qh-workspace">
        {/* Unified Toolbar */}
        <section className="cm-case-toolbar qh-toolbar" aria-label={copy.search}>
          <div className="qh-toolbar-primary">
            {/* Search */}
            <div className="qh-search-wrap">
              <Search size={15} className="qh-field-icon" aria-hidden="true" />
              <input
                id="qh-search"
                type="search"
                className="cm-case-control qh-search-input"
                value={filters.q}
                onChange={event => changeFilter('q', event.target.value)}
                placeholder={copy.search}
                aria-label={copy.search}
                maxLength={255}
              />
              {filters.q && (
                <button
                  type="button"
                  className="cm-case-clear"
                  aria-label={copy.clearSearch}
                  onClick={() => changeFilter('q', '')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Author + Date Range */}
            <div className="qh-toolbar-controls">
              <div className="qh-select-wrap">
                <UserRound size={14} className="qh-field-icon" aria-hidden="true" />
                <select
                  id="qh-author"
                  className="cm-case-control cm-case-select qh-select"
                  aria-label={copy.author}
                  value={filters.author_id}
                  onChange={event => changeFilter('author_id', event.target.value)}
                >
                  <option value="">{copy.allAuthors}</option>
                  {data?.authors.map(author => (
                    <option key={`${author.author_id}-${author.author_name}`} value={author.author_id}>
                      {author.author_name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="cm-case-select-icon" aria-hidden="true" />
              </div>

              <div className={`qh-dates-group ${invalidDates ? 'is-invalid' : ''}`}>
                <input
                  id="qh-from"
                  type="date"
                  className="cm-case-control qh-date-control"
                  aria-label={copy.from}
                  title={copy.from}
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={event => changeFilter('from', event.target.value)}
                />
                <span className="qh-date-sep" aria-hidden="true">〜</span>
                <input
                  id="qh-to"
                  type="date"
                  className="cm-case-control qh-date-control"
                  aria-label={copy.to}
                  title={copy.to}
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={event => changeFilter('to', event.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Quick Created-Date Pills + Sort Toggle + Result Count */}
          <div className="cm-case-toolbar-secondary qh-toolbar-secondary">
            <nav className="cm-case-quick-filters qh-created-filters" aria-label={copy.createdFilterLabel}>
              <span className="qh-filter-prefix">{copy.createdFilterLabel}:</span>
              <button
                type="button"
                aria-pressed={activePreset === 'all'}
                onClick={() => applyCreatedRange('', '')}
                className={`cm-case-quick-filter ${activePreset === 'all' ? 'is-active' : ''}`}
              >
                <span>{copy.presetAll}</span>
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'today'}
                onClick={() => applyCreatedRange(presets.today.from, presets.today.to)}
                className={`cm-case-quick-filter ${activePreset === 'today' ? 'is-active' : ''}`}
              >
                <span>{copy.presetToday}</span>
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'last7d'}
                onClick={() => applyCreatedRange(presets.last7d.from, presets.last7d.to)}
                className={`cm-case-quick-filter ${activePreset === 'last7d' ? 'is-active' : ''}`}
              >
                <span>{copy.preset7d}</span>
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'month'}
                onClick={() => applyCreatedRange(presets.month.from, presets.month.to)}
                className={`cm-case-quick-filter ${activePreset === 'month' ? 'is-active' : ''}`}
              >
                <span>{copy.presetMonth}</span>
              </button>
            </nav>

            <div className="qh-secondary-right">
              {/* Sort Segmented Control (Newest / Oldest — works within active date window) */}
              <div className="qh-sort-group" role="group" aria-label={copy.sortLabel}>
                <ArrowUpDown size={12} className="qh-sort-icon" aria-hidden="true" />
                <button
                  type="button"
                  aria-pressed={sortOrder === 'newest'}
                  className={`qh-sort-btn ${sortOrder === 'newest' ? 'is-active' : ''}`}
                  onClick={() => changeSort('newest')}
                >
                  {copy.sortNewest}
                </button>
                <button
                  type="button"
                  aria-pressed={sortOrder === 'oldest'}
                  className={`qh-sort-btn ${sortOrder === 'oldest' ? 'is-active' : ''}`}
                  onClick={() => changeSort('oldest')}
                >
                  {copy.sortOldest}
                </button>
              </div>

              {hasActiveFilters && (
                <button type="button" className="qh-reset-btn" onClick={resetFilters}>
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{copy.reset}</span>
                </button>
              )}

              <span className="cm-case-result-count" aria-live="polite">
                {!isInitialLoading && !error && !invalidDates && data ? (
                  <>
                    <strong>{data.pagination.total.toLocaleString()}</strong> {copy.records}
                  </>
                ) : null}
              </span>
            </div>
          </div>
        </section>

        {/* Feedback Banners */}
        {saved && (
          <div className="qh-banner qh-banner--success" role="status">
            <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
            <span className="flex-1">{copy.saved}</span>
            <button type="button" className="qh-banner-close" aria-label={copy.dismiss} onClick={() => setSaved(false)}>
              <X size={14} />
            </button>
          </div>
        )}

        {invalidDates && (
          <div className="qh-banner qh-banner--error" role="alert">
            <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
            <span>{copy.invalidDates}</span>
          </div>
        )}

        {/* Compact Continuous Operational List (No Day-Group Headers) */}
        {!invalidDates && (
          <section className="qh-feed-surface" aria-label={copy.title}>
            {isInitialLoading ? (
              <div className="p-4" role="status" aria-label={copy.loading}>
                <div className="hidden lg:block">
                  <TableSkeleton rows={6} columns={3} className="border-0 shadow-none dark:bg-transparent" />
                </div>
                <div className="lg:hidden">
                  <MobileCardSkeleton rows={4} label={copy.loading} />
                </div>
              </div>
            ) : error ? (
              <div className="qh-error-state">
                <div className="qh-banner qh-banner--error" role="alert">
                  <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
                  <span>{copy.loadError}</span>
                </div>
                <Button size="sm" variant="outline" icon={<RefreshCw size={13} />} onClick={() => setReload(current => current + 1)}>
                  {copy.retry}
                </Button>
              </div>
            ) : !visibleEntries.length ? (
              <div className="px-4 py-10 sm:px-6">
                <EmptyState
                  title={copy.empty}
                  description={copy.emptyDescription}
                  icon={<History size={20} />}
                  action={
                    hasActiveFilters ? (
                      <Button variant="outline" size="sm" icon={<RotateCcw size={14} />} onClick={resetFilters}>
                        {copy.reset}
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Plus size={15} />}
                        onClick={() => {
                          setSaved(false)
                          setAdding(true)
                        }}
                      >
                        {copy.add}
                      </Button>
                    )
                  }
                />
              </div>
            ) : (
              <>
                <div className="qh-list-head">
                  <span>{copy.eventTime}</span>
                  <span>{copy.client}</span>
                  <span>{copy.author}</span>
                  <span className="qh-head-action">{copy.content}</span>
                </div>

                <div className={`qh-list ${isRefreshing ? 'is-refreshing' : ''}`}>
                  {visibleEntries.map(entry => {
                    const occurred = formatDateParts(entry.occurred_at, locale)
                    const created = formatDateParts(entry.created_at, locale)
                    const isExpanded = expandedIds.includes(entry.id)
                    const customerPath = driveHistoryCustomerPath(entry)
                    return (
                      <article
                        key={entry.id}
                        className={`qh-timeline-item ${entry.client_linked || customerPath ? 'is-linked' : 'is-manual'} ${isExpanded ? 'is-expanded' : ''}`}
                      >
                        <button
                          type="button"
                          className="qh-row-trigger"
                          aria-expanded={isExpanded}
                          aria-controls={`qh-detail-${entry.id}`}
                          onClick={() => toggleExpand(entry.id)}
                        >
                          {/* Col 1: Full Compact Date & Time */}
                          <span className="qh-time-col">
                            <time dateTime={entry.occurred_at} className="qh-rail-datetime">
                              <span className="qh-dt-date">{occurred.date}</span>
                              <span className="qh-dt-time">{occurred.time}</span>
                            </time>
                          </span>

                          {/* Col 2: Compact Single-Line Client Identity */}
                          <span className="qh-entry-main">
                            <UserAvatar
                              name={entry.client_name}
                              stableKey={entry.drive_folder_id ?? entry.client_id ?? entry.client_name}
                              size="xs"
                            />
                            <span className="qh-client-name">{entry.client_name}</span>
                            {entry.client_linked || customerPath ? (
                              <span className="qh-link-pill qh-link-pill--linked">
                                <Link2 size={10} aria-hidden="true" />
                                <span>{customerPath ? copy.driveLinked : copy.legacyLinked}</span>
                              </span>
                            ) : (
                              <span className="qh-link-pill qh-link-pill--manual">
                                {copy.unlinked}
                              </span>
                            )}
                          </span>

                          {/* Col 3: Author */}
                          <span className="qh-author-col">
                            <UserAvatar
                              name={entry.author_name}
                              stableKey={entry.author_id ?? entry.author_name}
                              size="xs"
                            />
                            <span className="qh-author-name">{entry.author_name}</span>
                            {entry.author_employee_code && (
                              <span className="qh-author-code">{entry.author_employee_code}</span>
                            )}
                          </span>

                          {/* Col 4: Expand Indicator */}
                          <span className="qh-action-col">
                            <span className={`qh-expand-cue ${isExpanded ? 'is-open' : ''}`}>
                              <span>{isExpanded ? copy.hideDetail : copy.showDetail}</span>
                              <ChevronDown size={13} aria-hidden="true" />
                            </span>
                          </span>
                        </button>

                        {isExpanded && (
                          <div id={`qh-detail-${entry.id}`} className="qh-row-detail">
                            <div className="qh-detail-grid">
                              {/* Left: Correspondence Note */}
                              <div className="qh-detail-note-col">
                                <div className="qh-detail-head">
                                  <span className="qh-detail-label">
                                    <FileText size={12} aria-hidden="true" />
                                    <span>{copy.detailHeading}</span>
                                  </span>
                                  <button
                                    type="button"
                                    className="qh-copy-btn"
                                    onClick={() => void copyContent(entry.id, entry.content)}
                                  >
                                    {copiedId === entry.id ? (
                                      <Check size={11} className="text-[var(--tm-success)]" aria-hidden="true" />
                                    ) : (
                                      <Copy size={11} aria-hidden="true" />
                                    )}
                                    <span>{copiedId === entry.id ? copy.copiedContent : copy.copyContent}</span>
                                  </button>
                                </div>
                                <div className="qh-detail-note-surface">
                                  <p className="qh-content">{entry.content}</p>
                                  {customerPath && <div className="qh-drive-customer-link"><Link to={customerPath}>
                                    <Link2 size={13} aria-hidden="true"/>{copy.openDriveCustomer}
                                  </Link></div>}
                                </div>
                              </div>

                              {/* Right: Compact Record Metadata */}
                              <dl className="qh-detail-meta-card">
                                <div className="qh-meta-row">
                                  <dt>{copy.eventTime}</dt>
                                  <dd>
                                    <time dateTime={entry.occurred_at} className="tabular-nums">
                                      {occurred.date} {occurred.time}
                                    </time>
                                  </dd>
                                </div>
                                <div className="qh-meta-row">
                                  <dt>{copy.created}</dt>
                                  <dd>
                                    <time dateTime={entry.created_at} className="tabular-nums">
                                      {created.date} {created.time}
                                    </time>
                                  </dd>
                                </div>
                                <div className="qh-meta-row">
                                  <dt>{copy.author}</dt>
                                  <dd>{entry.author_name}</dd>
                                </div>
                              </dl>
                            </div>
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>

                {/* Pagination Footer (max 15 items per page) */}
                {data && (
                  <footer className="qh-pagination">
                    <p className="qh-pagination-info">
                      <span>
                        <strong>{rangeStart}–{rangeEnd}</strong> / {data.pagination.total.toLocaleString()} {copy.records}
                      </span>
                      <span className="qh-pagination-dot" aria-hidden="true">·</span>
                      <span>
                        {copy.page} <strong>{data.pagination.current_page}</strong> {copy.of} {data.pagination.last_page}
                      </span>
                    </p>
                    <div className="qh-pagination-actions">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={copy.previous}
                        disabled={filters.page <= 1 || loading}
                        onClick={() => setFilters(current => ({ ...current, page: current.page - 1 }))}
                        icon={<ChevronLeft size={15} />}
                      />
                      {pageNumbers.map((item, idx) =>
                        item === 'ellipsis' ? (
                          <span key={`e-${idx}`} className="qh-page-ellipsis" aria-hidden="true">…</span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            disabled={loading}
                            aria-current={item === data.pagination.current_page ? 'page' : undefined}
                            className={`qh-page-num ${item === data.pagination.current_page ? 'is-active' : ''}`}
                            onClick={() => setFilters(current => ({ ...current, page: item }))}
                          >
                            {item}
                          </button>
                        ),
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={copy.next}
                        disabled={filters.page >= data.pagination.last_page || loading}
                        onClick={() => setFilters(current => ({ ...current, page: current.page + 1 }))}
                        icon={<ChevronRight size={15} />}
                      />
                    </div>
                  </footer>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {adding && (
        <QuickHistoryForm
          copy={copy}
          directory={directory}
          onClose={() => setAdding(false)}
          onCreated={() => {
            setAdding(false)
            setSaved(true)
            setFilters(current => ({ ...initialFilters, sort: current.sort ?? 'newest' }))
            setReload(current => current + 1)
          }}
        />
      )}
    </div>
  )
}

export default function QuickHistoryPage() {
  const { user } = useAuth()
  return <QuickHistoryWorkspace customerScope={user?.permission_names.includes('case.view') ? String(user.id) : ''}/>
}
