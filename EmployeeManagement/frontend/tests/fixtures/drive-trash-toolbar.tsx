import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '../../src/index.css'
import { DriveWorkspace } from '../../src/features/drive-workspace/DriveWorkspacePage'
import { driveWorkspaceApi, type DriveItem } from '../../src/features/drive-workspace/api'
import api from '../../src/services/api'

if (!import.meta.env.DEV) throw new Error('Development fixture only')
const params = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark')
api.defaults.adapter = async () => {throw new Error('Synthetic fixture: real transport disabled')}
const root = 'synthetic-root'
const make = (id: string, folder: boolean): DriveItem => ({id, name: folder ? `テスト顧客（大阪・労災）・R${id.replace(/\D/g, '') || '1'}` : 'QA原本.pdf',
  mimeType: folder ? 'application/vnd.google-apps.folder' : 'application/pdf', is_folder: folder, url: '', version: '1',
  can_edit: true, can_rename: true, can_add: folder, can_download: false, can_trash: true, protected: false, trashed: false,
  modifiedTime: '2026-12-02T00:00:00Z', createdTime: '2026-12-01T00:00:00Z',
  ...(folder ? {case_category: {prefix: 'R', name: '労災', reference: `R${id.replace(/\D/g, '') || '1'}`}} : {})})
const items = [make('file-1', false), ...Array.from({length: 12}, (_, i) => make(`folder-${i + 1}`, true))]
const rootItem = {...make(root, true), name: 'test-hs', can_trash: false, can_edit: false, protected: true, case_category: null}
const results = new Map<string, {item: DriveItem; operation_id: number}>()
let writes = 0
driveWorkspaceApi.list = async (folder, q, trashed, _signal, _page, prefix) => ({
  root_id: root, folder: folder ? items.find(item => item.id === folder)! : rootItem,
  breadcrumbs: folder ? [{id: root, name: 'test-hs'}, {id: folder, name: items.find(item => item.id === folder)!.name}] : [{id: root, name: 'test-hs'}],
  items: folder ? [] : items.filter(item => Boolean(item.trashed) === trashed && item.name.includes(q) && (!prefix || item.case_category?.prefix === prefix)),
  case_types: [{prefix: 'R', name: '労災'}, {prefix: 'KT', name: '交通事故'}], observed_at: '2026-12-02T00:00:00Z', next_page_token: null, can_write: true,
})
driveWorkspaceApi.detail = async id => ({...(items.find(item => item.id === id) ?? rootItem)})
driveWorkspaceApi.mfaSettings = async () => ({enabled: params.get('mfa') !== 'off', required:false})
driveWorkspaceApi.mutate = async (action, id, key, fields, _file, otp) => {
  if (results.has(key)) return results.get(key)!
  if (action !== 'trash' && action !== 'restore') throw new Error('Only trash/restore are enabled in this fixture')
  if (action === 'trash' && otp !== '123456') throw {response:{status:422,data:{code:'drive_trash_otp_invalid'}}}
  const item = items.find(item => item.id === id)!
  if (fields.expected_version !== item.version) throw {response: {status: 409}}
  item.trashed = action === 'trash'; item.version = String(Number(item.version) + 1); writes++
  const result = {item: {...item}, operation_id: writes}
  results.set(key, result)
  if (params.get('retry') === '1' && writes === 1) throw {response: {status: 503}}
  return result
}
driveWorkspaceApi.history = async () => ({operations: [], next_before_id: null})
createRoot(document.getElementById('root')!).render(<MemoryRouter><DriveWorkspace allowed/></MemoryRouter>)
