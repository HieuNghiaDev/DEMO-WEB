import { useEffect, useId, useState } from 'react'
import { History, Loader2, RefreshCw } from 'lucide-react'
import { Button, ModalShell } from '../../components/ui'
import { driveError, driveWorkspaceApi, type DriveAction, type DriveHistoryPage, type DriveItem, type DriveOperation } from './api'
import DriveListPagination from './DriveListPagination'
import { driveActionLabels, driveHistoryTime, driveOperationChanges, driveOperationLocation, driveOperationName } from './operationHistory'

export function DriveHistoryEntry({operation}: {operation: DriveOperation}) {
  const completed = operation.status === 'completed'
  const changes = driveOperationChanges(operation)
  const location = driveOperationLocation(operation)
  return <li className="drive-v2-history-item">
    <div className="drive-v2-history-top">
      <div className="drive-v2-history-title">
        <span className={`drive-v2-history-action drive-v2-history-action--${operation.action}`}>{driveActionLabels[operation.action]}</span>
        <strong>{driveOperationName(operation)}</strong>
      </div>
      <span className={`drive-v2-history-status ${completed ? 'is-completed' : 'is-pending'}`}>
        {completed ? 'Driveに反映済み' : operation.status === 'pending' ? '確認中' : '結果未確認'}
      </span>
    </div>
    {location && <p className="drive-v2-history-note">保存先：{location}</p>}
    <div className="drive-v2-history-meta">
      <span>操作した人：{operation.actor_name || '不明'}</span>
      <time dateTime={operation.created_at}>操作日時：{driveHistoryTime(operation.created_at)}（日本時間）</time>
    </div>
    {!completed && <p className="drive-v2-history-warning">保存に成功したとは限りません。Driveで結果を確認してから次の操作を行ってください。</p>}
    {changes.length > 0 && <details className="drive-v2-history-details">
      <summary>変更内容</summary>
      <dl>{changes.map(change => <div key={change.label}>
        <dt>{change.label}</dt><dd>
          {change.before !== undefined && <p><span>変更前</span>{change.before}</p>}
          <p><span>{change.before !== undefined ? '変更後' : '登録内容'}</span>{change.after}</p>
        </dd>
      </div>)}</dl>
      {operation.action === 'replace' && <p className="drive-v2-history-note">ファイル内容の差分は表示しません。</p>}
      {operation.updated_at && <p className="drive-v2-history-note">反映確認：{driveHistoryTime(operation.updated_at)}（日本時間）</p>}
    </details>}
  </li>
}

export default function DriveOperationHistory({item, onClose}: {item: DriveItem | null; onClose: () => void}) {
  const titleId = useId()
  const [navigation, setNavigation] = useState<{action: DriveAction | ''; cursors: (number | null)[]; index: number}>({action: '', cursors: [null], index: 0})
  const [revision, setRevision] = useState(0)
  const [response, setResponse] = useState<{key: string; page?: DriveHistoryPage; error?: string} | null>(null)
  const cursor = navigation.cursors[navigation.index]
  const key = `${item?.id ?? ''}|${navigation.action}|${cursor ?? ''}|${revision}`
  const loading = response?.key !== key
  const page = !loading ? response?.page : undefined
  const error = !loading ? response?.error : undefined
  useEffect(() => {
    const controller = new AbortController()
    void driveWorkspaceApi.history(controller.signal, item?.id, cursor, navigation.action || undefined)
      .then(page => {if (!controller.signal.aborted) setResponse({key, page})})
      .catch(error => {if (!controller.signal.aborted) setResponse({key, error: driveError(error)})})
    return () => controller.abort()
  }, [key, item?.id, cursor, navigation.action])

  return <ModalShell isOpen onClose={onClose} title="操作履歴" titleId={titleId} icon={<History size={20}/>} size="lg"
    className="drive-v2-history-dialog" description="このアプリで行った操作の履歴です。Drive上で直接行った変更や、閲覧・ダウンロードは含みません。">
    {item && <p className="drive-v2-history-scope">対象：<strong>{item.name}</strong><span>{item.is_folder
      ? 'このフォルダーと、すべての子フォルダー・ファイルの操作履歴（作成・アップロード・更新・削除・復元）'
      : 'このファイルの作成から現在までの操作履歴'}</span></p>}
    <div className="drive-v2-history-tools">
      <label>操作<select value={navigation.action} onChange={event => setNavigation({action: event.target.value as DriveAction | '', cursors: [null], index: 0})}>
        <option value="">すべての操作</option>
        {Object.entries(driveActionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <Button variant="outline" size="sm" icon={<RefreshCw size={14}/>} disabled={loading} onClick={() => {setNavigation(current => ({...current, cursors: [null], index: 0})); setRevision(value => value + 1)}}>再読み込み</Button>
    </div>
    <div aria-live="polite" aria-busy={loading}>
      {loading ? <div role="status" className="drive-v2-empty"><Loader2 size={18} className="drive-v2-spin" aria-hidden="true"/><p>履歴を読み込み中…</p></div>
        : error ? <p role="alert" className="drive-v2-error">{error}</p>
        : !page?.operations.length ? <p className="drive-v2-empty">該当する操作履歴はありません。</p>
        : <ol className="drive-v2-history">{page.operations.map(operation => <DriveHistoryEntry key={operation.id} operation={operation}/>)}</ol>}
    </div>
    <div className="drive-v2-history-footer">
      <span>10件ずつ・新しい順</span>
      <DriveListPagination index={navigation.index} pageCount={navigation.cursors.length} hasMore={Boolean(page?.next_before_id)} loading={loading}
        onChange={index => setNavigation(current => ({...current, index}))}
        onNext={() => {
          if (navigation.index + 1 < navigation.cursors.length) setNavigation(current => ({...current, index: current.index + 1}))
          else if (page?.next_before_id) setNavigation(current => ({...current, cursors: [...current.cursors, page.next_before_id], index: current.index + 1}))
        }}/>
    </div>
  </ModalShell>
}
