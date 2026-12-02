import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/features/drive-workspace/driveWorkspace.css'
import DriveWorkspaceClientFields from '../../src/features/drive-workspace/DriveWorkspaceClientFields'
import type { DriveClientDraft } from '../../src/features/drive-workspace/api'

if (!import.meta.env.DEV) throw new Error('Development fixture only')
document.documentElement.classList.toggle('dark', new URLSearchParams(location.search).get('theme') === 'dark')
function NamingFixture() {
  const [value, setValue] = useState<DriveClientDraft>({client_name: 'QA TRAN CHI CUONG', client_name_kana: 'チャン チー クオン', client_address: '大阪府大阪市（架空・QA）', case_prefix: 'R'})
  return <main className="drive-v2" style={{maxWidth: 720, margin: '16px auto', padding: 16, background: 'var(--tm-surface)', color: 'var(--tm-text-primary)'}}>
    <h1>顧客フォルダー名・QA</h1><p>架空データ・保存操作なし</p>
    <DriveWorkspaceClientFields value={value} onChange={setValue} disabled={false} errors={{}}
      types={[{prefix: 'R', name: '労災'}, {prefix: 'KT', name: '交通事故'}, {prefix: 'KK', name: '解雇'}]}/>
  </main>
}
createRoot(document.getElementById('root')!).render(<NamingFixture/> )
