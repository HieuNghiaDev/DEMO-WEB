import { useEffect, useId, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, Folder, Pencil, RefreshCw, X } from 'lucide-react'
import { Button, IconButton, ModalShell } from '../../components/ui'
import {
  driveError,
  driveWorkspaceApi,
  safeDriveUrl,
  type DriveCaseType,
  type DriveClientDraft,
  type DriveItem,
} from './api'
import { driveClientErrors, emptyDriveClient, normalizeKana } from './clientFields'
import { driveHistoryTime } from './operationHistory'
import DriveWorkspaceClientFields from './DriveWorkspaceClientFields'
import './driveCustomerDetails.css'

export default function DriveCustomerDetails({
  item,
  caseTypes,
  onClose,
  onSaved,
  onDescribe,
}: {
  item: DriveItem
  caseTypes: DriveCaseType[]
  onClose: () => void
  onSaved: (item: DriveItem) => void
  onDescribe: (item: DriveItem) => void
}) {
  const titleId = useId()
  const [fresh, setFresh] = useState(item)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [draft, setDraft] = useState<DriveClientDraft>(emptyDriveClient)
  const [errors, setErrors] = useState<Partial<Record<keyof DriveClientDraft, string>>>({})
  const [attempt, setAttempt] = useState<{
    key: string
    fields: DriveClientDraft & { expected_version?: string }
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const fieldsRef = useRef<HTMLFormElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const modalCloseRef = useRef<(() => void) | null>(null)
  const animatedClose = () => (modalCloseRef.current ? modalCloseRef.current() : onClose())

  useEffect(() => {
    const controller = new AbortController()
    void driveWorkspaceApi
      .detail(item.id, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setFresh(result)
          setError('')
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(driveError(err))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [item.id, revision])

  const info = fresh.customer_info
  const category = fresh.case_category
  const url = safeDriveUrl(fresh.url)
  const types =
    category && !caseTypes.some(type => type.prefix === category.prefix)
      ? [...caseTypes, { prefix: category.prefix, name: category.name }]
      : caseTypes
  const show = (text?: string) => text?.trim() || '未登録'

  const startEdit = () => {
    setDraft({
      ...emptyDriveClient,
      ...fresh.customer_info,
      client_name_kana: normalizeKana(fresh.customer_info?.client_name_kana ?? ''),
    })
    setErrors({})
    setNotice('')
    setEditing(true)
    bodyRef.current?.scrollTo(0, 0)
    requestAnimationFrame(() =>
      fieldsRef.current?.querySelector<HTMLInputElement>('input')?.focus(),
    )
  }

  const finishEdit = () => {
    setEditing(false)
    setAttempt(null)
    setErrors({})
    requestAnimationFrame(() => editButton.current?.focus())
  }

  async function copyDriveId() {
    try {
      await navigator.clipboard.writeText(fresh.id)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard unavailable
    }
  }

  async function save() {
    if (saving || loading || !fresh.can_update_client) return
    const validation = driveClientErrors(draft, types)
    setErrors(validation)
    if (Object.keys(validation).length) {
      requestAnimationFrame(() =>
        fieldsRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      )
      return
    }
    const request = attempt ?? {
      key: crypto.randomUUID(),
      fields: {
        client_name: draft.client_name.trim(),
        client_name_kana: normalizeKana(draft.client_name_kana),
        client_address: draft.client_address.trim(),
        client_region: draft.client_region?.trim() ?? '',
        case_prefix: draft.case_prefix,
        expected_version: fresh.version,
      },
    }
    setAttempt(request)
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await driveWorkspaceApi.mutate(
        'update_client',
        fresh.id,
        request.key,
        request.fields,
      )
      setFresh(result.item)
      onSaved(result.item)
      finishEdit()
      setNotice('顧客情報をGoogle Driveに保存しました。')
    } catch (err) {
      setError(driveError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      isOpen
      title="顧客情報"
      onClose={onClose}
      closeRef={modalCloseRef}
      dismissible={!saving}
      customContent
      overlayClassName="drive-customer-layer"
    >
      <div
        className="drive-customer-backdrop"
        aria-hidden="true"
        onClick={() => {
          if (!saving) animatedClose()
        }}
      />
      <section
        className="drive-customer-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="drive-customer-header">
          <div className="drive-customer-header-main">
            <div className="drive-customer-avatar" aria-hidden="true">
              <Folder size={18} />
            </div>
            <div className="drive-customer-title-wrap">
              <div className="drive-customer-kicker-row">
                <span className="drive-customer-kicker">CLIENT FOLDER INSPECTOR</span>
                {category && (
                  <span className="drive-customer-badge">
                    {category.reference} · {category.name}
                  </span>
                )}
              </div>
              <h2 id={titleId}>{editing ? '顧客情報を編集' : '顧客情報'}</h2>
              <p>{fresh.name}</p>
            </div>
          </div>
          <IconButton aria-label="閉じる" variant="ghost" disabled={saving} onClick={animatedClose}>
            <X size={18} />
          </IconButton>
        </header>

        <div className="drive-customer-body" ref={bodyRef} aria-busy={loading}>
          {loading && (
            <p className="drive-customer-loading" role="status">
              Driveの最新情報を取得中…
            </p>
          )}
          {error && (
            <div className="drive-customer-error" role="alert">
              <span>{error}</span>
              {!editing && (
                <Button
                  size="sm"
                  variant="outline"
                  icon={<RefreshCw size={14} />}
                  onClick={() => {
                    setLoading(true)
                    setRevision(value => value + 1)
                  }}
                >
                  再読み込み
                </Button>
              )}
            </div>
          )}
          {notice && (
            <p className="drive-customer-notice" role="status">
              {notice}
            </p>
          )}

          {editing ? (
            <form
              id="drive-customer-edit"
              onSubmit={event => {
                event.preventDefault()
                void save()
              }}
              ref={fieldsRef}
              className="drive-v2-form drive-customer-form"
            >
              <DriveWorkspaceClientFields
                value={draft}
                onChange={setDraft}
                types={types}
                errors={errors}
                disabled={saving || Boolean(attempt)}
                reference={category?.reference}
                originalPrefix={category?.prefix}
              />
              <p className="drive-customer-hint">
                フォルダー名・顧客基本情報・フォルダー内の「顧客基本情報.txt」をDriveへ保存します。案件種別を変更した場合は新しい顧客コードが自動で再採番され、既存のファイル・共有設定・メモは保持されます。
              </p>
              {attempt && error && (
                <p className="drive-customer-hint">
                  送信済みの内容で結果を再確認します。通信結果が不明な場合は、この画面を閉じずに再試行してください。
                </p>
              )}
            </form>
          ) : (
            <div className="drive-customer-sections">
              <section className="drive-customer-card">
                <div className="drive-customer-card-head">
                  <h3>基本情報</h3>
                  {fresh.can_update_client && (
                    <button
                      type="button"
                      className="drive-customer-inline-edit"
                      disabled={loading || Boolean(error)}
                      onClick={startEdit}
                    >
                      <Pencil size={12} aria-hidden="true" />
                      <span>基本情報を編集</span>
                    </button>
                  )}
                </div>
                <dl className="drive-customer-info">
                  <div>
                    <dt>顧客コード</dt>
                    <dd>{show(category?.reference)}</dd>
                  </div>
                  <div>
                    <dt>氏名</dt>
                    <dd>{show(info?.client_name)}</dd>
                  </div>
                  <div>
                    <dt>フリガナ</dt>
                    <dd>{show(info?.client_name_kana)}</dd>
                  </div>
                  <div>
                    <dt>案件種別</dt>
                    <dd>{show(category?.name)}</dd>
                  </div>
                  <div>
                    <dt>地域</dt>
                    <dd>{show(info?.client_region)}</dd>
                  </div>
                  <div>
                    <dt>住所</dt>
                    <dd>{show(info?.client_address)}</dd>
                  </div>
                </dl>
                {!category && (
                  <p className="drive-customer-hint">
                    このフォルダーは案件種別が未分類です。Drive上で確認できた情報のみ表示しています。
                  </p>
                )}
              </section>

              <section className="drive-customer-card">
                <div className="drive-customer-card-head">
                  <h3>メモ・説明（案件進捗）</h3>
                  {fresh.can_edit && !fresh.trashed && (
                    <button
                      type="button"
                      className="drive-customer-inline-edit"
                      onClick={() => onDescribe(fresh)}
                    >
                      <Pencil size={12} aria-hidden="true" />
                      <span>メモを編集</span>
                    </button>
                  )}
                </div>
                <p className="drive-customer-memo">{show(info?.memo)}</p>
              </section>

              <section className="drive-customer-card">
                <h3>フォルダー情報</h3>
                <dl className="drive-customer-info">
                  <div>
                    <dt>作成日時</dt>
                    <dd>{fresh.createdTime ? driveHistoryTime(fresh.createdTime) : '未登録'}</dd>
                  </div>
                  <div>
                    <dt>更新日時</dt>
                    <dd>{fresh.modifiedTime ? driveHistoryTime(fresh.modifiedTime) : '未登録'}</dd>
                  </div>
                  <div>
                    <dt>Drive ID</dt>
                    <dd className="drive-customer-id-row">
                      <code>{fresh.id}</code>
                      <button
                        type="button"
                        className="drive-customer-copy-btn"
                        onClick={() => void copyDriveId()}
                        aria-label="Drive IDをコピー"
                        title="Drive IDをコピー"
                      >
                        {copied ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </dd>
                  </div>
                </dl>
                <p className="drive-customer-hint">日時は日本時間です。</p>
              </section>
            </div>
          )}
        </div>

        <footer className="drive-customer-footer">
          {editing ? (
            <>
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => {
                  setError('')
                  finishEdit()
                }}
              >
                キャンセル
              </Button>
              <Button variant="primary" type="submit" form="drive-customer-edit" loading={saving}>
                {attempt && error ? '同じ操作の結果を確認' : '保存する'}
              </Button>
            </>
          ) : (
            <>
              {url && (
                <a
                  className="drive-customer-drive-link"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Driveで開く"
                  aria-label="Driveで開く"
                >
                  <ExternalLink size={14} />
                  <span>Driveで開く</span>
                </a>
              )}
              <Button variant="outline" onClick={animatedClose}>
                閉じる
              </Button>
              {fresh.can_update_client ? (
                <Button
                  variant="primary"
                  ref={editButton}
                  disabled={loading || Boolean(error)}
                  icon={<Pencil size={15} />}
                  onClick={startEdit}
                >
                  編集
                </Button>
              ) : (
                fresh.can_edit &&
                !fresh.trashed && (
                  <Button
                    disabled={loading || Boolean(error)}
                    icon={<Pencil size={15} />}
                    onClick={() => onDescribe(fresh)}
                  >
                    説明を編集
                  </Button>
                )
              )}
            </>
          )}
        </footer>
      </section>
    </ModalShell>
  )
}
