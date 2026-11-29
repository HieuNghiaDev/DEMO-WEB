import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import api from '../../src/services/api'
import ApprovedDocumentsFolder from '../../src/features/document-collection/components/ApprovedDocumentsFolder'
if (!import.meta.env.DEV) throw new Error('Development fixture only')
let mode = 'ready'
let posts = 0
api.defaults.adapter = async config => {
  if (config.method === 'post') { posts++; mode = 'ready' }
  return { status: 200, statusText: 'OK', config, headers: {}, data: {
    folder: { status: 'ready', url: mode === 'unsafe' ? 'https://example.test/untrusted' : 'https://drive.google.com/drive/folders/synthetic_only' },
    counts: mode === 'failed' ? { synced: 2, failed: 1 } : { synced: 3 }, can_sync: mode !== 'staff',
  } }
}
function Harness() {
  const [revision, setRevision] = useState(0)
  return <main className="min-h-screen bg-[var(--tm-bg)] p-4 text-[var(--tm-text-primary)]">
    <p>ISOLATED QA · Memory only · No database or Drive requests</p>
    <div className="my-3 flex flex-wrap gap-4">{['ready', 'failed', 'staff', 'unsafe'].map(value => <button key={value} onClick={() => { mode = value; setRevision(n => n + 1) }}>{value}</button>)}
      <button onClick={() => document.documentElement.classList.toggle('dark')}>Theme</button>
      <button onClick={() => setRevision(n => n + 1)}>QA posts={posts}</button>
    </div>
    <section className="mx-auto max-w-5xl border border-[var(--tm-border)] bg-[var(--tm-surface)] p-4">
      <h1>必要資料</h1><ApprovedDocumentsFolder caseId={54} revision={revision}/>
    </section>
  </main>
}
createRoot(document.getElementById('root')!).render(<Harness/> )
