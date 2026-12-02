import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/features/drive-workspace/driveWorkspace.css'
import DriveCustomerDetails from '../../src/features/drive-workspace/DriveCustomerDetails'
import { driveWorkspaceApi, type DriveItem } from '../../src/features/drive-workspace/api'
import { driveClientRegion } from '../../src/features/drive-workspace/clientFields'

if (!import.meta.env.DEV) throw new Error('Development fixture only')
const params = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark')
let item: DriveItem = {id: 'synthetic-customer', name: 'チャン チー クオン（大阪・労災）・R45', version: '1',
  mimeType: 'application/vnd.google-apps.folder', is_folder: true, url: '', protected: false,
  can_edit: false, can_update_client: params.get('readonly') !== '1', can_rename: false, can_trash: false, can_add: false, can_download: false,
  case_category: {prefix: 'R', name: '労災', reference: 'R45'},
  customer_info: {client_name: 'TRAN CHI CUONG（架空・QA）', client_name_kana: 'チャン チー クオン', client_address: '大阪府大阪市（架空・QA）', client_region: '大阪', case_prefix: 'R', memo: '架空の顧客情報・Driveへの接続なし'},
  createdTime: '2026-11-30T00:00:00Z', modifiedTime: '2026-12-02T00:00:00Z'}
const requests: {key: string; fields: unknown}[] = []
let writes = 0
driveWorkspaceApi.detail = async () => ({...item})
driveWorkspaceApi.mutate = async (action, id, key, fields) => {
  if (action !== 'update_client' || id !== item.id) throw new Error('Invalid fixture operation')
  requests.push({key, fields})
  if (params.get('retry') === '1' && requests.length === 1) throw {response: {status: 503}}
  if (requests.length > 1 && JSON.stringify(requests[0]) !== JSON.stringify(requests[requests.length - 1])) throw new Error('Retry identity changed')
  writes++
  const region = driveClientRegion({client_address: fields.client_address!, client_region: fields.client_region})
  item = {...item, name: `${fields.client_name_kana}（${region}・労災）・R45`, version: '2', customer_info: {...item.customer_info!,
    client_name: fields.client_name!, client_name_kana: fields.client_name_kana!, client_address: fields.client_address!, client_region: region}}
  return {item, operation_id: 1}
}
export default function Fixture() {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState('')
  return <main style={{padding: 24, color: 'var(--tm-text-primary)', minHeight: '100vh', background: 'var(--tm-bg)'}}>
    <h1>顧客詳細・架空データQA</h1><button onClick={() => setOpen(true)}>詳細</button><output>{saved}</output>
    {open && <DriveCustomerDetails item={item} caseTypes={[{prefix: 'R', name: '労災'}]} onClose={() => setOpen(false)}
      onDescribe={() => {throw new Error('Unexpected action')}} onSaved={value => setSaved(`${value.name} / requests=${requests.length} / writes=${writes}`)}/>}
  </main>
}
createRoot(document.getElementById('root')!).render(<Fixture/> )
