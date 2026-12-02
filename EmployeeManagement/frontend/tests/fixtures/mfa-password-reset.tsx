import { useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/features/authentication/authentication.css'
import { AuthFailure, AuthFlow } from '../../src/features/authentication/authFlow'
import MfaPasswordResetForm from '../../src/features/authentication/MfaPasswordResetForm'
import { Button } from '../../src/components/ui'

if (!import.meta.env.DEV) throw new Error('Development fixture only')
document.documentElement.classList.toggle('dark', new URLSearchParams(location.search).get('theme') === 'dark')
let completions = 0
let commits = 0
const flow = new AuthFlow(async (path, data, preAuth) => {
  if (!preAuth) throw new Error('Pre-authentication only')
  if (path === '/login') return {status: 202, data: {mfa_required: true, purpose: 'password_reset_mfa', challenge: 'a'.repeat(64), expires_in: 300}}
  if (path !== '/mfa/password-reset/complete') throw new Error('Unexpected fixture request')
  completions++
  if (data.otp !== '123456') throw new AuthFailure(422)
  return {status: 200, data: {password_reset_complete: true, reauthentication_required: true}}
}, () => {commits++})
export default function Fixture() {
  const state = useSyncExternalStore(flow.subscribe, flow.getSnapshot)
  return <main className="auth-security-page"><div style={{width: '100%', maxWidth: 460, minWidth: 0}}>
    <p>架空データ・OTP 123456・ネットワーク接続なし</p>
    {state.phase === 'password_reset_required' || state.phase === 'password_reset_done'
      ? <MfaPasswordResetForm state={state} onSubmit={flow.completePasswordReset} onBack={flow.reset}/>
      : <Button onClick={() => void flow.login({email: 'synthetic@example.test', password: 'SyntheticTemporary!Password', remember: false})}>パスワード再設定の確認</Button>}
    <output>完了要求: {completions} / ログインセッション: {commits}</output>
  </div></main>
}
createRoot(document.getElementById('root')!).render(<Fixture/> )
