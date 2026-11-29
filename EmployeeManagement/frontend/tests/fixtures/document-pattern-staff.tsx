import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import axios from 'axios'
import api, { captureAuthSession } from '../../src/services/api'
import '../../src/index.css'

if (!import.meta.env.DEV || location.origin !== 'http://localhost:5173') throw new Error('Local development QA only')
const base = new URL(api.defaults.baseURL ?? '', location.origin)
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('Local API only')

// Exact synthetic cases from the live QA run. No credentials are read or copied by this fixture.
const revisions = {
  source: '729f0bc0e65c08d893c268330da848743976df79c990c299200a18ce6e8a34b6',
  target: '818aee14f5f4b651c008b83dfab72d666e71418f11a83749436c199e212fdee6',
  profile: '60d2956b7d4a9f2e2a94b8b8baae7372149f1346f677a74a4c73e511167988e4',
  preview: '038796751ce5dda71ae9da1296202948eeebcfd5075bb7eb61ec19791b37cc66',
}
function Harness() {
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState<string[]>([])
  const [started, setStarted] = useState(false)
  async function run() {
    if (started) return
    setStarted(true); setBusy(true)
    try {
      const sameSession = captureAuthSession()
      const { user } = (await api.get<{ user: { id: number; role_names: string[] } }>('/me')).data
      if (user.id !== 1 || !user.role_names.includes('staff') || user.role_names.includes('lawyer')) throw new Error('Expected the existing Staff account; stopped before probes.')
      setLines([`Actor User ${user.id} / staff; authenticated session unchanged`])
      const target = (await api.get<{ case_file: { reference_number: string } }>('/case-files/58')).data.case_file
      const source = (await api.get<{ case_file: { reference_number: string } }>('/case-files/57')).data.case_file
      if (target.reference_number !== 'KK-003' || source.reference_number !== 'KK-002') throw new Error('Unexpected QA cases.')
      const save = (revision: string, document_ids: number[]) => ({ request_key: crypto.randomUUID(), revision,
        name: 'QA STAFF MUST BE DENIED', document_ids, confirmed_generic: true })
      const path = '/case-files/58/document-patterns'
      const probes = [
        { label: 'KK-003 pattern overview', method: 'get', url: path },
        { label: 'KK-003 save pattern', method: 'post', url: path, data: save(revisions.target, [1221, 1222, 1223]) },
        { label: 'KK-002 save pattern from closed source', method: 'post', url: '/case-files/57/document-patterns', data: save(revisions.source, [1218, 1219, 1220]) },
        { label: 'KK-003 change matching profile', method: 'put', url: `${path}/profile`, data: {
          revision: revisions.profile, profile: { scenario: 'dismissal', tags: ['fixed_term', 'notice_received'], stage: 'collection' } } },
        { label: 'KK-003 preview source set', method: 'get', url: `${path}/2/preview` },
        { label: 'KK-003 apply source set', method: 'post', url: `${path}/2/apply`, data: {
          revision: revisions.preview, selected_keys: ['1218', '1219', '1220'], request_key: crypto.randomUUID() } },
        { label: 'KK-003 Gemini explanation', method: 'post', url: `${path}/explain`, data: {} },
      ]
      for (const probe of probes) {
        if (!sameSession()) throw new Error('Session changed; stopped.')
        try {
          await api.request({ method: probe.method, url: probe.url, data: probe.data })
          throw new Error(`Unexpected allow for ${probe.label}; stopped.`)
        } catch (error) {
          if (!axios.isAxiosError(error) || error.response?.status !== 403) throw new Error(`Expected 403 for ${probe.label}; stopped.`)
          setLines(current => [...current, `${probe.label}: HTTP 403 — PASS`])
        }
      }
      setLines(current => [...current, 'COMPLETE: all seven probes denied.'])
    } catch (error) { setLines(current => [...current, error instanceof Error ? error.message : 'Verification stopped.']) }
    finally { setBusy(false) }
  }
  return <main className="min-h-screen bg-[var(--tm-bg)] p-6 text-[var(--tm-text-primary)]">
    <h1>LOCAL QA · KK-003 · Staff pattern authorization</h1>
    <p>Uses the current authenticated Staff session and the normal API client. Stops on any unexpected response.</p>
    <button disabled={started || busy} onClick={() => { void run() }} className="my-4 rounded-lg border border-[var(--tm-border)] p-3">Verify Staff denials</button>
    <ul aria-live="polite">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
    <a href="/quests/58">Return to KK-003</a>
  </main>
}
createRoot(document.getElementById('root')!).render(<Harness/> )
