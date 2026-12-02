import assert from 'node:assert/strict'
import test from 'node:test'
import { performStepUp, AuthFailure, MutationUncertain } from '../src/features/authentication/authFlow.ts'
import { employeePasswordResetRejection } from '../src/features/authentication/employeePasswordReset.ts'

test('password reset verifies the exact target before the one-time mutation', async () => {
  const calls = []
  const operation = { action: 'employee.reset_password', scope: { user_id: 200, employee_id: 100 } }
  const value = await performStepUp(async (path, payload) => {
    calls.push({ path, payload })
    return { status: 200, data: { verified: true, action: 'employee.reset_password', expires_in: 300 } }
  }, operation, 'SYNTHETIC PASSWORD', '123456', async () => {
    assert.equal(calls.length, 1)
    return 'synthetic handover'
  }, () => true)
  assert.equal(value, 'synthetic handover')
  assert.deepEqual(calls[0].payload.scope, { user_id: 200, employee_id: 100 })
  assert.equal(calls[0].path, '/mfa/step-up')
})

test('reset proof denial never invokes password mutation', async () => {
  let mutations = 0
  await assert.rejects(performStepUp(async () => ({ status: 403, data: {} }),
    { action: 'employee.reset_password', scope: { user_id: 200, employee_id: 100 } },
    'SYNTHETIC PASSWORD', '123456', async () => { mutations++ }, () => true), AuthFailure)
  assert.equal(mutations, 0)
})

test('uncertain reset handover is not automatically submitted twice', async () => {
  let mutations = 0
  await assert.rejects(performStepUp(async () => ({ status: 200, data: {
    verified: true, action: 'employee.reset_password', expires_in: 300,
  } }), { action: 'employee.reset_password', scope: { user_id: 200, employee_id: 100 } },
  'SYNTHETIC PASSWORD', '123456', async () => { mutations++; throw new Error('synthetic network failure') }, () => true), MutationUncertain)
  assert.equal(mutations, 1)
})

test('only a coded MFA reset denial shows the known unchanged-password message, without server text', () => {
  const code = 'password_reset_mfa_recovery_required'
  const message = employeePasswordResetRejection({response: {status: 409, data: {code, message: 'SQLSTATE private-body'}}})
  assert.match(message, /二段階認証/)
  assert.match(message, /パスワードは変更されていません/)
  assert.doesNotMatch(message, /接続|SQLSTATE|private-body/)
  for (const failure of [null, {}, new Error('network failed'), {response: {status: 409, data: {}}},
    {response: {status: 409, data: {code: 'other_conflict'}}}, {response: {status: 500, data: {code}}},
    {response: {status: 403, data: {code}}}]) assert.equal(employeePasswordResetRejection(failure), null)
})
