import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { VerificationCodeInput } from '../authentication/VerificationCodeInput'
import { driveWorkspaceApi } from './api'
import '../authentication/authentication.css'

export default function DriveTrashVerification({value,onChange,onReady,disabled,reconciling}: {
  value:string; onChange:(value:string)=>void; onReady:(ready:boolean)=>void; disabled:boolean; reconciling:boolean
}) {
  const [status,setStatus] = useState<'loading'|'enabled'|'disabled'|'error'>('loading')
  useEffect(() => {
    const controller = new AbortController()
    void driveWorkspaceApi.mfaSettings(controller.signal).then(settings => {
      if (controller.signal.aborted) return
      const enabled = settings.enabled === true
      setStatus(enabled ? 'enabled' : 'disabled')
      onReady(enabled)
    }).catch(() => { if (!controller.signal.aborted) {setStatus('error');onReady(false)} })
    return () => controller.abort()
  }, [onReady])
  return <div className="auth-security-form">
    {status === 'loading' && <p role="status">二段階認証の設定を確認中…</p>}
    {status === 'disabled' && <p role="alert">このアカウントは二段階認証が未設定です。削除するには、先に二段階認証を有効にしてください。</p>}
    {status === 'error' && <p role="alert">二段階認証の状態を確認できません。画面を開き直してください。</p>}
    {status === 'enabled' && !reconciling && <>
      <label htmlFor="drive-trash-otp">認証コード（6桁）
        <VerificationCodeInput id="drive-trash-otp" name="otp" value={value} onChange={onChange} disabled={disabled} describedBy="drive-trash-otp-help"/>
      </label>
      <p id="drive-trash-otp-help">認証アプリの新しいコードを入力してください。この確認は選択した項目の削除に一度だけ使用します。</p>
    </>}
    {reconciling && <p role="status">送信した削除の結果だけを再確認します。新しい認証コードは不要です。</p>}
    <Link to="/system/mfa">二段階認証の設定を開く</Link>
  </div>
}
