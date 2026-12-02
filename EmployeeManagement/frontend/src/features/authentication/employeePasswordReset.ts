/** Only this server-confirmed pre-write rejection may replace the uncertain-mutation warning. */
export function employeePasswordResetRejection(error: unknown): string | null {
  const response = (error as {response?: {status?: number; data?: {code?: unknown}}} | null)?.response
  return response?.status === 409 && response.data?.code === 'password_reset_mfa_recovery_required'
    ? '二段階認証の設定を確認できません。専用のアカウント復旧手続きが必要です。パスワードは変更されていません。'
    : null
}
