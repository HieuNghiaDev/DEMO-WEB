import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '../../src/index.css'
import i18n from '../../src/i18n'
import { QuickHistoryWorkspace } from '../../src/features/quick-history/QuickHistoryPage'
import { quickHistoryApi, type QuickHistoryEntry } from '../../src/features/quick-history/api'

// Isolated visual/interaction fixture: every feature API is memory-only.
const query = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', query.get('theme') === 'dark')
void i18n.changeLanguage(query.get('lang') === 'vi' ? 'vi' : 'ja')
let entries: QuickHistoryEntry[] = [
  { id: 1, client_id: 101, client_linked: true, client_name: 'QA テスト顧客', occurred_at: '2026-11-25T04:30:00Z', content: '【架空・UI確認用】必要資料の提出状況を確認しました。\n次回は書類到着後に確認します。', author_id: 201, author_name: 'QA 担当者', author_employee_code: 'QA-201', created_at: '2026-11-25T04:35:00Z' },
  { id: 2, client_id: null, client_linked: false, client_name: 'QA Khách hàng mới', occurred_at: '2026-11-24T02:00:00Z', content: 'Dữ liệu giả lập để kiểm tra giao diện. Đã tiếp nhận thông tin, chờ khách bổ sung tài liệu.', author_id: 202, author_name: 'QA Nhân viên', author_employee_code: 'QA-202', created_at: '2026-11-24T02:05:00Z' },
]
quickHistoryApi.list = async filters => {
  const matching = entries.filter(entry => (!filters.q || `${entry.client_name} ${entry.content}`.includes(filters.q))
    && (!filters.author_id || entry.author_id === Number(filters.author_id))
    && (!filters.from || entry.occurred_at.slice(0, 10) >= filters.from)
    && (!filters.to || entry.occurred_at.slice(0, 10) <= filters.to))
  return { entries: matching, authors: [{ author_id: 201, author_name: 'QA 担当者' }, { author_id: 202, author_name: 'QA Nhân viên' }], pagination: { current_page: 1, last_page: 1, total: matching.length } }
}
quickHistoryApi.clients = async q => q && !'QA テスト顧客'.includes(q) ? [] : [{ id: 101, name: 'QA テスト顧客', name_kana: 'キューエー テストコキャク' }]
quickHistoryApi.driveClients = async q => ({clients: q && !'H-001 QA テスト顧客'.includes(q) ? [] : [{id: 'qa_customer_folder', name: 'H-001 QA テスト顧客', name_kana: null}], next_page_token: null})
quickHistoryApi.create = async payload => {
  const entry: QuickHistoryEntry = { id: entries.length + 1, client_id: payload.client_id ?? null, client_linked: payload.client_id != null, drive_folder_id: payload.drive_folder_id, client_name: payload.client_name, occurred_at: payload.occurred_at, content: payload.content, author_id: 201, author_name: 'QA 担当者', author_employee_code: 'QA-201', created_at: new Date().toISOString() }
  entries = [entry, ...entries]
  return entry
}
createRoot(document.getElementById('root')!).render(<MemoryRouter><main className="min-h-screen bg-[var(--tm-bg)]"><p className="px-4 pt-2 text-xs text-[var(--tm-text-muted)]">ISOLATED QA · Memory only · No database writes</p><QuickHistoryWorkspace customerScope="qa-fixture"/></main></MemoryRouter>)
