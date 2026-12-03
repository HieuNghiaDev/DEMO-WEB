import { useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import axios from 'axios'
import { AlertCircle, Check, Clock3, History, Plus, RefreshCw, Search, X } from 'lucide-react'
import { Button, ModalShell, UserAvatar } from '../../components/ui'
import { quickHistoryApi, type DriveHistoryClient } from './api'
import type { QuickHistoryCopy } from './copy'
import type { DriveCustomerDirectory } from './useDriveCustomerDirectory'
import { filterDriveCustomers } from './customerDirectory'
import './quickHistory.css'

function currentLocalDateTime() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export default function QuickHistoryForm({ copy, directory, onClose, onCreated }: {
  copy: QuickHistoryCopy
  directory: DriveCustomerDirectory
  onClose: () => void
  onCreated: () => void
}) {
  const id = useId()
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<DriveHistoryClient | null>(null)
  const [visibleLimit, setVisibleLimit] = useState(20)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [occurredAt, setOccurredAt] = useState(currentLocalDateTime)
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const submission = useRef({ signature: '', key: '' })
  const modalCloseRef = useRef<(() => void) | null>(null)
  const animatedClose = () => (modalCloseRef.current ? modalCloseRef.current() : onClose())

  const trimmedQuery = name.trim()
  const matches = useMemo(() => filterDriveCustomers(directory.clients, trimmedQuery), [directory.clients, trimmedQuery])
  const clients = matches.slice(0, visibleLimit)
  const searching = directory.loading && clients.length === 0
  const clientError = directory.error

  function choose(client: DriveHistoryClient) {
    setSelected(client)
    setName(client.name)
    setOpen(false)
    setActive(-1)
  }

  function onClientKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActive(current => Math.max(0, Math.min(clients.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))))
    }
    if (event.key === 'Enter' && open && active >= 0 && clients[active]) {
      event.preventDefault()
      choose(clients[active])
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    const date = new Date(occurredAt)
    if (!name.trim() || !content.trim() || !Number.isFinite(date.getTime())) {
      setError(copy.required)
      return
    }
    const payload = {
      drive_folder_id: selected?.id ?? null,
      client_name: name.trim(),
      occurred_at: date.toISOString(),
      content: content.trim(),
    }
    const signature = JSON.stringify(payload)
    if (submission.current.signature !== signature) {
      submission.current = { signature, key: crypto.randomUUID() }
    }
    inFlight.current = true
    setSaving(true)
    setError('')
    try {
      await quickHistoryApi.create({ ...payload, request_key: submission.current.key })
      onCreated()
    } catch (cause) {
      const message = axios.isAxiosError(cause)
        ? Object.values(cause.response?.data?.errors ?? {}).flat().find(value => typeof value === 'string')
        : null
      setError(typeof message === 'string' ? message : copy.saveError)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      closeRef={modalCloseRef}
      title={copy.add}
      description={copy.description}
      icon={<History size={17} />}
      size="lg"
      dismissible={!saving}
    >
      <form className="qh-form" onSubmit={event => void submit(event)}>
        <fieldset disabled={saving} className="space-y-4">
          <div className="qh-form-grid">
            {/* Client Combobox */}
            <div>
              <div className="qh-label-row">
                <label htmlFor={`${id}-client`} className="qh-label">
                  {copy.client} <span className="qh-required" aria-hidden="true">*</span>
                </label>
                {selected && (
                  <span className="qh-selected-pill">
                    <Check size={11} strokeWidth={2.5} />
                    <span>{copy.selected}</span>
                  </span>
                )}
                <button type="button" className="qh-now-btn" onClick={directory.refresh} disabled={directory.loading}
                  aria-label={copy.refreshClients} title={copy.refreshClients}><RefreshCw size={12} aria-hidden="true"/>{copy.refreshClients}</button>
              </div>

              <div className="relative" onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)}}>
                <Search size={14} className="qh-field-icon" aria-hidden="true" />
                <input
                  id={`${id}-client`}
                  role="combobox"
                  aria-expanded={open && !selected}
                  aria-controls={`${id}-options`}
                  aria-autocomplete="list"
                  aria-activedescendant={open && active >= 0 && clients[active] ? `${id}-option-${clients[active].id}` : undefined}
                  aria-describedby={`${id}-hint`}
                  autoComplete="off"
                  className="qh-input qh-input--with-icon"
                  value={name}
                  required
                  maxLength={255}
                  placeholder={copy.clientPlaceholder}
                  onFocus={() => {
                    if (!selected) setOpen(true)
                  }}
                  onChange={event => {
                    setName(event.target.value)
                    setSelected(null)
                    setActive(-1)
                    setVisibleLimit(20)
                    setOpen(true)
                  }}
                  onKeyDown={onClientKey}
                />
                {selected && (
                  <button
                    type="button"
                    className="qh-clear-btn"
                    aria-label={copy.clearClient}
                    onClick={() => {
                      setSelected(null)
                      setName('')
                      setOpen(true)
                    }}
                  >
                    <X size={13} />
                  </button>
                )}

                {open && !selected && (
                  <div className="qh-options">
                    {searching && <p className="qh-option-message" role="status">{copy.clientLoading}</p>}
                    {clientError && <p className="qh-option-message" role="status">{copy.clientError}</p>}
                    {!directory.loading && !clientError && clients.length === 0 && (
                      <p className="qh-option-message">{copy.noClients}</p>
                    )}
                    <ul id={`${id}-options`} role="listbox" aria-label={copy.client}>
                      {clients.map((client, index) => (
                        <li
                          id={`${id}-option-${client.id}`}
                          key={client.id}
                          role="option"
                          aria-selected={active === index}
                          className={`qh-option ${active === index ? 'qh-option-active' : ''}`}
                          onPointerDown={event => {
                            event.preventDefault()
                            choose(client)
                          }}
                          onMouseEnter={() => setActive(index)}
                        >
                          <UserAvatar name={client.name} stableKey={client.id} size="xs" />
                          <div className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-[var(--tm-text-primary)]">{client.name}</span>
                            {client.name_kana && (
                              <span className="block truncate text-[11px] text-[var(--tm-text-muted)]">{client.name_kana}</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                    {matches.length > visibleLimit && <Button type="button" size="sm" variant="outline"
                      onClick={() => setVisibleLimit(value => value + 20)}>{copy.moreClients}</Button>}
                  </div>
                )}
              </div>

              <p id={`${id}-hint`} className="qh-field-hint">
                {selected ? copy.selected : copy.clientHint}
              </p>
            </div>

            {/* Event Time */}
            <div>
              <div className="qh-label-row">
                <label className="qh-label" htmlFor={`${id}-time`}>
                  {copy.eventTime} <span className="qh-required" aria-hidden="true">*</span>
                </label>
                <button
                  type="button"
                  className="qh-now-btn"
                  onClick={() => setOccurredAt(currentLocalDateTime())}
                >
                  <Clock3 size={11} aria-hidden="true" />
                  <span>{copy.now}</span>
                </button>
              </div>
              <input
                className="qh-input"
                id={`${id}-time`}
                type="datetime-local"
                value={occurredAt}
                onChange={event => setOccurredAt(event.target.value)}
                required
              />
            </div>
          </div>

          {/* Content */}
          <div>
            <div className="qh-label-row">
              <label className="qh-label" htmlFor={`${id}-content`}>
                {copy.content} <span className="qh-required" aria-hidden="true">*</span>
              </label>
              <span className="qh-char-count">{content.length.toLocaleString()} / 10,000</span>
            </div>
            <textarea
              className="qh-input qh-textarea"
              id={`${id}-content`}
              value={content}
              onChange={event => setContent(event.target.value)}
              required
              maxLength={10000}
              rows={5}
              placeholder={copy.contentPlaceholder}
            />
          </div>
        </fieldset>

        {error && (
          <div className="qh-banner qh-banner--error" role="alert">
            <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="qh-form-footer">
          <Button type="button" variant="outline" disabled={saving} onClick={animatedClose}>
            {copy.cancel}
          </Button>
          <Button type="submit" variant="primary" loading={saving} icon={<Plus size={15} />}>
            {copy.save}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}
