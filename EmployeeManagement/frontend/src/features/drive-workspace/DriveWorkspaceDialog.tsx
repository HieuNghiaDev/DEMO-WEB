import { useRef, useState, type ReactNode } from 'react'
import { FolderPlus, Pencil, RefreshCw, RotateCcw, Trash2, Upload, UserPlus } from 'lucide-react'
import { Button, ModalShell } from '../../components/ui'
import { driveError, driveWorkspaceApi, type DriveAction, type DriveItem, type DriveCaseType, type DriveClientDraft } from './api'
import DriveWorkspaceClientFields from './DriveWorkspaceClientFields'
import DriveClientReferenceInput from './DriveClientReferenceInput'
import DriveTrashVerification from './DriveTrashVerification'
import { driveClientErrors, emptyDriveClient, normalizeKana } from './clientFields'

export type WorkspaceDialog = { action: DriveAction; item: DriveItem; text?: string }
const labels: Record<DriveAction, string> = {
  create_client: '顧客フォルダーを作成',
  update_client: '顧客情報を更新',
  create_folder: 'フォルダーを作成',
  upload: 'ファイルをアップロード',
  rename: '名前を変更',
  describe: '説明を更新',
  replace: 'ファイルを更新',
  trash: 'ゴミ箱へ移動',
  restore: '復元',
}

const dialogIcons: Record<DriveAction, ReactNode> = {
  create_client: <UserPlus size={17} aria-hidden="true" />,
  update_client: <Pencil size={16} aria-hidden="true" />,
  create_folder: <FolderPlus size={17} aria-hidden="true" />,
  upload: <Upload size={17} aria-hidden="true" />,
  rename: <Pencil size={16} aria-hidden="true" />,
  describe: <Pencil size={16} aria-hidden="true" />,
  replace: <RefreshCw size={16} aria-hidden="true" />,
  trash: <Trash2 size={16} aria-hidden="true" />,
  restore: <RotateCcw size={16} aria-hidden="true" />,
}

export default function DriveWorkspaceDialog({
  dialog,
  onClose,
  onSaved,
  caseTypes = [],
}: {
  dialog: WorkspaceDialog
  onClose: () => void
  onSaved: (message: string, item: DriveItem) => void
  caseTypes?: DriveCaseType[]
}) {
  const { action, item } = dialog
  const isCustomerFolder = Boolean(item.is_folder && item.case_category)
  const initialDescription =
    action === 'create_client'
      ? ''
      : item.customer_info
        ? item.customer_info.memo
        : (item.description ?? '')
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [name, setName] = useState(action === 'rename' ? item.name : '')
  const [description, setDescription] = useState(initialDescription)
  const [text, setText] = useState(dialog.text ?? '')
  const [file, setFile] = useState<File>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [client, setClient] = useState<DriveClientDraft>(emptyDriveClient)
  const [clientErrors, setClientErrors] = useState<Partial<Record<keyof DriveClientDraft, string>>>({})
  const [referenceReady, setReferenceReady] = useState(false)
  const [trashOtp, setTrashOtp] = useState('')
  const [trashMfaReady, setTrashMfaReady] = useState(false)
  const fieldsRef = useRef<HTMLDivElement>(null)
  const modalCloseRef = useRef<(() => void) | null>(null)
  const animatedClose = () => (modalCloseRef.current ? modalCloseRef.current() : onClose())
  const textMode = action === 'replace' && dialog.text !== undefined
  const naming = ['create_folder', 'rename'].includes(action)
  const fileMode = action === 'upload' || (action === 'replace' && !textMode)
  const fieldsDisabled = saving || attempted

  async function save() {
    if (saving) return
    if (action === 'trash' && !attempted && (!trashMfaReady || !/^[0-9]{6}$/.test(trashOtp))) return
    if (action === 'create_client') {
      if (!referenceReady && !attempted) return
      const errors = driveClientErrors(client, caseTypes)
      setClientErrors(errors)
      if (Object.keys(errors).length) {
        setError('必須項目を確認してください。')
        requestAnimationFrame(() => fieldsRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
        return
      }
    }
    if (naming && !name.trim()) {
      setError('名前を入力してください。')
      return
    }
    if (fileMode && !file) {
      setError('ファイルを選択してください。')
      return
    }
    if (file && file.size > 20 * 1024 * 1024) {
      setError('アップロードできるファイルは20 MiB以下です。')
      return
    }
    const upload = textMode ? new File([text], item.name, { type: item.mimeType }) : file
    if (textMode && upload!.size > 1024 * 1024) {
      setError('テキストファイルは1 MiB以下にしてください。')
      return
    }
    setSaving(true)
    setAttempted(true)
    setError('')
    const submittedOtp = action === 'trash' && !attempted ? trashOtp : undefined
    if (action === 'trash') setTrashOtp('')
    try {
      const result = await driveWorkspaceApi.mutate(
        action,
        item.id,
        key,
        {
          ...(naming ? { name: name.trim() } : {}),
          ...(action === 'create_client'
            ? {
                ...client,
                client_name: client.client_name.trim(),
                client_name_kana: normalizeKana(client.client_name_kana),
                client_address: client.client_address.trim(),
                ...(description.trim() ? { description: description.trim() } : {}),
              }
            : {}),
          ...(action === 'describe' ? { description } : {}),
          ...(!['create_client', 'create_folder', 'upload'].includes(action)
            ? { expected_version: item.version }
            : {}),
        },
        upload,
        submittedOtp,
      )
      onSaved(action === 'trash' ? 'Google Driveのゴミ箱へ移動しました。' : action === 'restore' ? '元のフォルダーに復元しました。' : 'Google Driveで操作が完了しました。', result.item)
    } catch (err) {
      setError(driveError(err))
      const failure = err as {response?:{status?:number;data?:{code?:string}}}
      if (action === 'trash' && failure.response?.status === 422 && failure.response.data?.code === 'drive_trash_otp_invalid') {
        setAttempted(false) // The server consumed no OTP/intent; allow a fresh code with the same operation UUID.
      }
      if (action === 'create_client' && failure.response?.status === 409 && failure.response.data?.code === 'drive_reference_unavailable') {
        // This code is returned only before an intent/Drive write. Other uncertain failures stay frozen.
        setAttempted(false)
        setReferenceReady(false)
        setKey(crypto.randomUUID())
        setClientErrors({client_reference:'この顧客コードは使用済みです。別の番号を入力してください。'})
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      closeRef={modalCloseRef}
      dismissible={!saving}
      title={labels[action]}
      description={item.name}
      icon={dialogIcons[action]}
      size={textMode || action === 'create_client' ? 'lg' : 'md'}
      footer={
        <>
          <Button variant="outline" onClick={animatedClose} disabled={saving}>
            閉じる
          </Button>
          <Button
            variant={action === 'trash' ? 'danger' : 'primary'}
            loading={saving}
            disabled={(action === 'create_client' && !referenceReady && !attempted)
              || (action === 'trash' && !attempted && (!trashMfaReady || !/^[0-9]{6}$/.test(trashOtp)))}
            onClick={() => void save()}
          >
            {attempted && error ? '同じ操作の結果を確認・再試行' : labels[action]}
          </Button>
        </>
      }
    >
      <div className="drive-v2-form" ref={fieldsRef}>
        <div className="drive-v2-target-card">
          <span className="drive-v2-target-badge">
            {item.is_folder ? 'FOLDER' : 'TARGET'}
          </span>
          <div className="drive-v2-target-info">
            <strong>{item.name}</strong>
            {item.version && <span>Version {item.version}</span>}
          </div>
        </div>

        {naming && (
          <label className="drive-v2-field">
            <span className="drive-v2-field-label">
              名前
            </span>
            <input
              autoFocus
              value={name}
              onChange={event => setName(event.target.value)}
              maxLength={255}
              disabled={fieldsDisabled}
            />
            {action === 'rename' && item.is_folder && item.case_category && <small>
              顧客フォルダーの形式：フリガナ（地域・{item.case_category.name}）・{item.case_category.reference}。顧客コードと案件種別は保持してください。
            </small>}
          </label>
        )}

        {action === 'create_client' && (
          <>
            <DriveWorkspaceClientFields value={client} onChange={next => {
              setClient(next.case_prefix !== client.case_prefix ? {...next,client_reference:''} : next)
              if (Object.keys(clientErrors).length) {
                const errors = driveClientErrors(next, caseTypes)
                setClientErrors(errors)
                if (!Object.keys(errors).length) setError('')
              }
            }} types={caseTypes} disabled={fieldsDisabled} errors={clientErrors}
              referenceControl={<DriveClientReferenceInput prefix={client.case_prefix} value={client.client_reference ?? ''}
                disabled={fieldsDisabled} error={clientErrors.client_reference} onReady={setReferenceReady}
                onChange={value => {
                  setClient(current => ({...current,client_reference:value}))
                  setClientErrors(current => {
                    const next = {...current}
                    delete next.client_reference
                    return next
                  })
                }}/>} />
            <label className="drive-v2-field">
              <span className="drive-v2-field-label">案件メモ・対応状況（任意）</span>
              <textarea
                value={description}
                onChange={event => setDescription(event.target.value)}
                maxLength={2000}
                rows={3}
                disabled={fieldsDisabled}
                placeholder="例：在留期間更新（技人国）。必要書類回収中、来週オンライン申請予定…"
              />
              <small>この顧客の案件内容や現在の進捗メモを記入できます（後からいつでも更新可能です）。</small>
            </label>
          </>
        )}

        {action === 'describe' && (
          <label className="drive-v2-field">
            <span className="drive-v2-field-label">
              {isCustomerFolder ? '案件メモ・対応状況（Drive上の説明）' : 'Drive上の説明'}
            </span>
            <textarea
              autoFocus
              value={description}
              onChange={event => setDescription(event.target.value)}
              maxLength={2000}
              rows={5}
              disabled={fieldsDisabled}
              placeholder={
                isCustomerFolder
                  ? '例：現在の対応状況、必要書類の回収状況、次回予定などを記入…'
                  : 'フォルダーやファイルに関する補足メモを入力…'
              }
            />
            {isCustomerFolder && (
              <small>基本情報（氏名・住所など）は「詳細」とフォルダー内の「顧客基本情報.txt」で別管理されます。</small>
            )}
          </label>
        )}

        {fileMode && (
          <label className="drive-v2-field drive-v2-file-picker">
            <span className="drive-v2-field-label">
              {action === 'replace' ? '差し替えるファイルを選択' : 'アップロードするファイルを選択'}
            </span>
            <input
              type="file"
              disabled={fieldsDisabled}
              onChange={event => setFile(event.target.files?.[0])}
              accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.txt,.csv,.json"
            />
            {file && (
              <span className="drive-v2-selected-file">
                選択中: <strong>{file.name}</strong> ({Math.ceil(file.size / 1024).toLocaleString()} KB)
              </span>
            )}
            <small>
              PDF・Word・Excel・JPEG/PNG/WebP：20 MiB以下。TXT/CSV/JSON（UTF-8）：1 MiB以下。
            </small>
          </label>
        )}

        {textMode && (
          <label className="drive-v2-field">
            <div className="drive-v2-editor-bar">
              <span>内容（UTF-8）</span>
              <span className="drive-v2-editor-meta">
                {text.length.toLocaleString()} 文字
              </span>
            </div>
            <textarea
              className="drive-v2-text-editor"
              value={text}
              onChange={event => setText(event.target.value)}
              rows={16}
              disabled={fieldsDisabled}
              spellCheck={false}
            />
          </label>
        )}

        {action === 'replace' && (
          <p className="drive-v2-callout">
            Drive上のIDとファイル名は保持され、更新前のファイルの版も保存されます。Googleドキュメント・スプレッドシート・スライドはDriveで開いて編集してください。
          </p>
        )}

        {action === 'trash' && (
          <>
          <p className="drive-v2-callout drive-v2-callout--warn">
            この項目をGoogle Driveのゴミ箱へ移動します。完全には削除されません。
            {item.is_folder && 'フォルダー内のファイルも通常の一覧から見えなくなります。フォルダーを復元すると元の構成に戻ります。保護対象の資料が含まれる場合は移動できません。'}
            現在のフォルダーで「ゴミ箱」を表示すると復元できます。
          </p>
          <DriveTrashVerification value={trashOtp} onChange={setTrashOtp} onReady={setTrashMfaReady}
            disabled={saving} reconciling={attempted}/>
          </>
        )}

        {action === 'restore' && (
          <p className="drive-v2-callout">Google Drive上の元のフォルダーに項目を復元します。</p>
        )}

        {attempted && error && (
          <p className="drive-v2-callout drive-v2-callout--warn">
            同じリクエストを再確認できるよう、入力内容を固定しています。ファイルの変更や操作の拒否が通知された場合は、閉じて再読み込みしてから操作し直してください。
          </p>
        )}

        {error && (
          <p role="alert" className="drive-v2-error">
            {error}
          </p>
        )}
      </div>
    </ModalShell>
  )
}
