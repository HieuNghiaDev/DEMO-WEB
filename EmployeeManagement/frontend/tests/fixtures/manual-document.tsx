import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/i18n'
import ManualDocumentDialog from '../../src/features/document-collection/components/ManualDocumentDialog'
import { documentCollectionApi } from '../../src/features/document-collection/api'
import { Button } from '../../src/components/ui'

if (!import.meta.env.DEV) throw new Error('Isolated development fixture only')
const params = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark')
let saves = 0
// No backend, Drive or persisted data in this fixture.
documentCollectionApi.createManual = async (_caseId, payload) => {
  saves++
  return { id: saves, title: payload.title }
}
function Harness() {
  const [open, setOpen] = useState(true)
  const [result, setResult] = useState('')
  return <main className="min-h-screen bg-[var(--tm-bg)] p-4 text-[var(--tm-text-primary)]">
    <p>ISOLATED QA · Memory only · No database writes</p>
    <Button onClick={() => setOpen(true)}>資料を追加</Button><p role="status">{result}</p>
    {open && (
      <ManualDocumentDialog caseId={54} onClose={() => setOpen(false)}
        onCreated={id => { setOpen(false); setResult(`Added ${id}; saves=${saves}`) }} />
    )}
  </main>
}
createRoot(document.getElementById('root')!).render(<Harness />)
