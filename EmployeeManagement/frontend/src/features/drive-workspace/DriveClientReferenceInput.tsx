import { useEffect, useRef, useState } from 'react'
import { driveError, driveWorkspaceApi } from './api'

/** Read-only availability checks never reserve numbers; the server checks again when saving. */
export default function DriveClientReferenceInput({prefix, value, disabled, error, onChange, onReady}: {
  prefix:string; value:string; disabled:boolean; error?:string
  onChange:(value:string)=>void; onReady:(ready:boolean)=>void
}) {
  const [check, setCheck] = useState<{prefix:string;value:string;message:string;available:boolean;loading:boolean} | null>(null)
  const verified = useRef<{prefix:string;value:string} | null>(null)
  const onChangeRef = useRef(onChange)
  const onReadyRef = useRef(onReady)
  useEffect(() => { onChangeRef.current = onChange; onReadyRef.current = onReady }, [onChange,onReady])
  useEffect(() => {
    if (verified.current?.prefix === prefix && verified.current.value === value) return
    onReadyRef.current(false)
    if (!prefix) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setCheck({prefix,value,message:'顧客コードを確認中…',available:false,loading:true})
      void driveWorkspaceApi.clientReference(prefix, value || undefined, controller.signal).then(result => {
        if (controller.signal.aborted) return
        if (result.available) verified.current = {prefix,value:result.reference}
        setCheck({prefix,value:result.reference,available:result.available,loading:false,
          message:result.available ? '使用できます。必要に応じて番号を変更できます。' : `使用済みです。別の番号に変更してください（次の候補：${result.suggested_reference}）。`})
        onChangeRef.current(result.reference)
        onReadyRef.current(result.available)
      }).catch(error => {
        if (!controller.signal.aborted) setCheck({prefix,value,message:driveError(error),available:false,loading:false})
      })
    }, value ? 450 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [prefix,value])
  const current = check?.prefix === prefix && check.value === value ? check : null
  return <label className="drive-v2-field">
    <span className="drive-v2-field-label">顧客コード（変更可） <small>必須</small></span>
    <input id="drive-client-client_reference" value={value} disabled={disabled || !prefix} required maxLength={24}
      autoComplete="off" spellCheck={false} placeholder={prefix ? `${prefix}番号を確認中…` : '案件種別を選択してください'}
      aria-invalid={error || (current && !current.loading && !current.available) ? true : undefined}
      aria-describedby="drive-client-reference-status"
      onChange={event => { verified.current = null; onReady(false); onChange(event.target.value.normalize('NFKC').toUpperCase().trim()) }}/>
    <small id="drive-client-reference-status" role="status" aria-live="polite"
      className={error || (current && !current.loading && !current.available) ? 'drive-v2-field-error' : undefined}>
      {error || (prefix ? current?.message || '顧客コードを確認中…' : '案件種別を選ぶと、次の顧客コードを表示します。')}
    </small>
    <small>保存時に重複を再確認します。確認中の番号はまだ予約されていません。</small>
  </label>
}
