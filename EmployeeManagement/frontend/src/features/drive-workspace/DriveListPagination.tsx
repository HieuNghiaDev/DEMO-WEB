import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../../components/ui'

export default function DriveListPagination({index, pageCount, hasMore, loading, onChange, onNext}: {
  index: number; pageCount: number; hasMore: boolean; loading: boolean
  onChange: (index: number) => void; onNext: () => void
}) {
  const start = Math.max(0, Math.min(index - 2, pageCount - 5))
  const pages = Array.from({length: Math.min(5, pageCount)}, (_, offset) => start + offset)
  return <nav className="drive-v2-pagination" aria-label="一覧のページ切り替え">
    <IconButton variant="outline" className="drive-v2-page-button" aria-label="前のページ"
      disabled={index === 0 || loading} onClick={() => onChange(index - 1)}><ChevronLeft size={15}/></IconButton>
    {pages.map(page => <IconButton key={page} className="drive-v2-page-button" variant={page === index ? 'primary' : 'outline'}
      aria-label={`${page + 1}ページ目`} aria-current={page === index ? 'page' : undefined}
      disabled={loading} onClick={() => onChange(page)}>{page + 1}</IconButton>)}
    {hasMore && <span className="drive-v2-page-more" title="続きのページがあります">…</span>}
    <IconButton variant="outline" className="drive-v2-page-button" aria-label="次のページ" loading={loading}
      disabled={loading || (index + 1 >= pageCount && !hasMore)} onClick={onNext}><ChevronRight size={15}/></IconButton>
  </nav>
}
