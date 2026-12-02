import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { Button, IconButton } from '../../components/ui'
import { VerificationCodeInput } from './VerificationCodeInput'
import { japaneseAuthError, type AuthSnapshot } from './authFlow'

export default function MfaPasswordResetForm({state, onSubmit, onBack}: {
  state: AuthSnapshot
  onSubmit: (input: {otp: string; password: string; password_confirmation: string}) => Promise<void>
  onBack: () => void
}) {
  const [otp, setOtp] = useState('')
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const errorRef = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const done = state.phase === 'password_reset_done'
  useEffect(() => {if (error || state.error) errorRef.current?.focus()}, [error, state.error])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state.busy || locked.current) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const password = String(fields.get('password') ?? '')
    const confirmation = String(fields.get('password_confirmation') ?? '')
    if (password !== confirmation || password.length < 11 || password.length > 128 || !/[A-Z]/.test(password) || !/[^\p{L}\p{N}\s]/u.test(password)) {
      setError('11文字以上の大文字と記号を含むパスワードを入力し、確認用と一致させてください。')
      return
    }
    const code = String(fields.get('otp') ?? '')
    form.reset(); setOtp(''); setVisible(false); setError(''); locked.current = true
    try {await onSubmit({otp: code, password, password_confirmation: confirmation})}
    finally {locked.current = false}
  }
  return <section className="auth-challenge-panel" lang="ja" aria-labelledby="mfa-password-reset-title">
    <header className="auth-challenge-heading"><span className="auth-challenge-icon" aria-hidden="true"><ShieldCheck size={22}/></span>
      <h2 id="mfa-password-reset-title">{done ? 'パスワードを変更しました' : '新しいパスワードを設定'}</h2></header>
    {done ? <div className="auth-security-form"><p>二段階認証は保持されています。新しいパスワードと認証アプリのコードでログインしてください。</p>
      <Button variant="primary" className="themis-auth-primary" onClick={onBack}>ログインに戻る</Button></div>
      : <form className="auth-security-form" onSubmit={event => void submit(event)} aria-busy={state.busy}>
        <p id="mfa-password-reset-help">管理者が発行した仮パスワードで確認しました。新しいパスワードと、現在の認証アプリの6桁のコードを入力してください。</p>
        <label htmlFor="mfa-reset-password">新しいパスワード</label>
        <div className="auth-step-up-password relative"><input id="mfa-reset-password" name="password" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={11} maxLength={128} disabled={state.busy} autoFocus/>
          <IconButton type="button" className="absolute end-1 top-1/2 -translate-y-1/2" aria-label={visible ? 'パスワードを隠す' : 'パスワードを表示する'} aria-controls="mfa-reset-password mfa-reset-confirmation" disabled={state.busy} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff/> : <Eye/>}</IconButton></div>
        <label htmlFor="mfa-reset-confirmation">新しいパスワード（確認）<input id="mfa-reset-confirmation" name="password_confirmation" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={11} maxLength={128} disabled={state.busy}/></label>
        <small>11文字以上・英大文字・記号を含めてください。</small>
        <label htmlFor="mfa-reset-otp">認証コード<VerificationCodeInput id="mfa-reset-otp" name="otp" value={otp} onChange={setOtp} disabled={state.busy} describedBy="mfa-password-reset-help"/></label>
        {(error || state.error) && <div className="auth-security-error" role="alert" ref={errorRef} tabIndex={-1}>{error || (state.errorStatus === 422 ? '入力内容と認証コードを確認してください。コードは次の新しいものを使用してください。' : japaneseAuthError(state.errorStatus ?? 0))}</div>}
        <Button type="submit" className="themis-auth-primary" variant="primary" loading={state.busy}>パスワードを変更する</Button>
        <Button type="button" disabled={state.busy} onClick={onBack}>キャンセルしてログインに戻る</Button>
      </form>}
  </section>
}
