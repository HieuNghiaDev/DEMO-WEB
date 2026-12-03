import { useContext } from 'react'
import { Bell } from 'lucide-react'
import { formatBellCount, NotificationCenterContext } from './notificationCenterState'

export default function NotificationBell() {
  const center = useContext(NotificationCenterContext)
  if (!center) return null
  const { unread, anchor, toggle } = center
  return (
    <button type="button" aria-label={unread ? `通知を表示・未読${unread}件` : '通知を表示'}
      aria-haspopup="dialog" aria-expanded={Boolean(anchor)}
      onClick={event => toggle(event.currentTarget)}
      className="workspace-bell-button relative grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] text-[var(--tm-text-secondary)] transition-colors hover:border-[var(--tm-border-strong)] hover:bg-[var(--tm-surface-hover)] hover:text-[var(--tm-primary)] focus-visible:ring-2 focus-visible:ring-[var(--tm-primary)] dark:border-[var(--tm-border)] dark:bg-[var(--tm-surface)] dark:text-[var(--tm-text-secondary)] dark:hover:bg-[var(--tm-surface-hover)]">
      <Bell size={18} aria-hidden="true" />
      {unread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-[var(--tm-primary)] px-1 text-center text-[10px] font-bold leading-5 text-white shadow-xs">{formatBellCount(unread)}</span>}
    </button>
  )
}
