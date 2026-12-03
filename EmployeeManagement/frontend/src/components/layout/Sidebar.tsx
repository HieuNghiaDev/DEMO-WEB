import NotificationBell from '../employee-room/NotificationBell'
import { useEffect, useRef, useState } from 'react'
import {
  BotMessageSquare, Code2, FileSpreadsheet, FolderKanban, Home, LogOut,
  Menu, Settings, UsersRound, History, FolderSync, X, type LucideIcon,
} from 'lucide-react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../contexts/AuthContext'
import LogoutConfirmationDialog from '../settings/LogoutConfirmationDialog'
import SidebarUtilityPanel from './SidebarUtilityPanel'
import { UserAvatar } from '../ui'
import { getEmployeeAvatarImageUrl } from '../../utils/employeeAvatar'
import { quickHistoryCopy } from '../../features/quick-history/copy'
import './Sidebar.css'

function SidebarItem({ path, name, icon: Icon, onSelect, paused = false }: {
  path: string
  name: string
  icon: LucideIcon
  onSelect: () => void
  paused?: boolean
}) {
  return (
    <NavLink
      to={path}
      end={path === '/'}
      onClick={onSelect}
      className={({ isActive }) =>
        `themis-nav-item group relative flex min-h-[40px] items-center gap-3 rounded-xl px-3.5 py-1.5 text-[13.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tm-primary)] ${
          isActive
            ? 'is-active text-white font-semibold'
            : 'font-semibold text-slate-800 hover:text-[#312e81] dark:font-medium dark:text-slate-300 dark:hover:text-white'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={`themis-sidebar-active absolute inset-0 rounded-xl pointer-events-none ${
              isActive ? 'is-visible opacity-100' : 'opacity-0'
            }`}
            aria-hidden="true"
          />

          <Icon
            size={18}
            strokeWidth={isActive ? 2.3 : 2}
            className={`themis-nav-icon relative z-10 shrink-0 ${
              isActive
                ? 'text-white'
                : 'text-slate-700 group-hover:text-[var(--tm-primary)] dark:text-slate-400 dark:group-hover:text-indigo-400'
            }`}
            aria-hidden="true"
          />
          <span className="themis-nav-label relative z-10 min-w-0 flex-1 truncate">{name}</span>
          {paused && <span className="themis-sidebar-paused relative z-10 shrink-0">一時停止</span>}
        </>
      )}
    </NavLink>
  )
}

export default function Sidebar() {
  const { user, logout } = useAuth()
  const showNotificationBell = useLocation().pathname !== '/'
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const [isLogoutConfirmationOpen, setIsLogoutConfirmationOpen] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const sidebarRef = useRef<HTMLElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const employeeName = user?.employee?.full_name || user?.name || user?.login_id || 'THEMIS MANAGER'
  const employeeCode = user?.employee?.employee_code || user?.login_id || 'TMS-2600S'
  const canViewDeveloperConsole = user?.permission_names.includes('developer.view') ?? false
  const menuItems = [
    { path: '/', name: t('navigation.employeeRoom'), icon: Home },
    { path: '/organization', name: t('navigation.organization'), icon: UsersRound },
    { path: '/quests', name: t('navigation.businessQuest'), icon: FolderKanban, paused: true },
    ...(user?.permission_names.includes('case.view') ? [{ path: '/drive-workspace-v2', name: 'デモ：案件管理 v2', icon: FolderSync }] : []),
    { path: '/quick-history', name: (i18n.resolvedLanguage ?? i18n.language).startsWith('vi') ? quickHistoryCopy.vi.title : quickHistoryCopy.ja.title, icon: History },
    { path: '/visa-progress', name: t('navigation.visaProgress'), icon: FileSpreadsheet },
    { path: '/ai', name: t('navigation.aiEmployee'), icon: BotMessageSquare },
  ]

  useEffect(() => {
    if (!isOpen) return
    const trigger = triggerRef.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.classList.add('themis-sidebar-open')
    const desktop = window.matchMedia('(min-width: 1280px)')
    const closeOnDesktop = () => { if (desktop.matches) setIsOpen(false) }
    const focusable = () => Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])
      .filter((element) => element.getClientRects().length > 0)
    focusable()[0]?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
      if (event.key !== 'Tab') return
      const elements = focusable()
      const first = elements[0]
      const last = elements[elements.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', handleKey)
    desktop.addEventListener('change', closeOnDesktop)
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.classList.remove('themis-sidebar-open')
      window.removeEventListener('keydown', handleKey)
      desktop.removeEventListener('change', closeOnDesktop)
      if (!desktop.matches) trigger?.focus()
    }
  }, [isOpen])

  const closeMenu = () => setIsOpen(false)

  const handleLogout = async () => {
    if (isLoggingOut) return
    try {
      setIsLoggingOut(true)
      await logout()
    } catch {
      // AuthContext clears local authentication even if the API is unavailable.
    } finally {
      setIsLoggingOut(false)
      setIsLogoutConfirmationOpen(false)
      closeMenu()
      navigate('/login', { replace: true })
    }
  }

  return <>
    <header className="fixed inset-x-0 top-0 z-30 flex h-[calc(56px+env(safe-area-inset-top))] items-center justify-between border-b border-[var(--tm-border)] bg-[var(--tm-sidebar)]/95 px-3 pt-[env(safe-area-inset-top)] shadow-xs backdrop-blur-sm xl:hidden dark:border-tm-border dark:bg-tm-sidebar/95 dark:shadow-none">
      <button ref={triggerRef} type="button" onClick={() => setIsOpen(true)} aria-label={t('sidebar.openMenu')} aria-expanded={isOpen} aria-controls="main-sidebar"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-tm-border dark:bg-tm-surface dark:text-slate-100 dark:shadow-none">
        <Menu size={20} />
      </button>
      <NavLink to="/" aria-label="THEMIS HQ" className="absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-lg px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        <img src={`${import.meta.env.BASE_URL}images/logoTHEMIS.png`} alt="" className="h-7 w-7 object-contain" />
        <span className="whitespace-nowrap text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">THEMIS HQ</span>
      </NavLink>
      <div className="flex items-center gap-2">
      {showNotificationBell && <NotificationBell />}
      <NavLink to="/system?section=account" aria-label={t('sidebar.accountSettings', { name: employeeName })} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:ring-offset-tm-sidebar">
        <UserAvatar
          name={employeeName}
          stableKey={user?.employee?.id ?? user?.id}
          imageSrc={getEmployeeAvatarImageUrl(user?.employee?.avatar_path)}
          imageAlt={`${employeeName}のプロフィール画像`}
          size="md"
        />
      </NavLink>
      </div>
    </header>
    {isOpen && <button type="button" onClick={closeMenu} aria-label={t('sidebar.closeMenu')} className="fixed inset-0 z-40 bg-slate-950/50 xl:hidden" />}
    <aside ref={sidebarRef} id="main-sidebar" aria-label={t('sidebar.mainMenu')}
      className={`themis-sidebar-shell fixed inset-y-0 left-0 z-50 h-dvh w-[84vw] max-w-[320px] shrink-0 border-r border-[var(--tm-border)] bg-[var(--tm-sidebar)] text-[var(--tm-text-primary)] transition-[transform,visibility] duration-200 motion-reduce:transition-none dark:border-tm-border dark:bg-tm-sidebar dark:text-slate-200 xl:static xl:h-auto xl:w-64 xl:max-w-none xl:self-stretch xl:visible xl:translate-x-0 ${isOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}>
      <div className="flex h-full flex-col p-3.5 xl:sticky xl:top-0 xl:h-dvh">
      <div className="themis-sidebar-brand flex shrink-0 items-center gap-3 px-1 py-1.5">
        <div className="themis-sidebar-logo flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--tm-surface-elevated)] p-1.5 ring-1 ring-[var(--tm-border)] dark:bg-indigo-500/15 dark:ring-indigo-500/35">
          <img src={`${import.meta.env.BASE_URL}images/logoTHEMIS.png`} alt="THEMIS HQ" className="h-full w-full object-contain" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-none">THEMIS HQ</p>
          <p className="mt-1 text-[11px] font-bold text-[var(--tm-primary)] dark:text-indigo-400 tracking-wide">合同法律事務所</p>
        </div>
        {showNotificationBell && <div className="hidden xl:block"><NotificationBell /></div>}
        <button type="button" onClick={closeMenu} aria-label={t('sidebar.closeMenu')} className="rounded-lg p-1.5 text-slate-600 hover:bg-[var(--tm-surface-hover)] hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-[var(--tm-primary)] dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-slate-200 xl:hidden"><X size={18} /></button>
      </div>
      <SidebarUtilityPanel />
      <nav className="flex min-h-0 flex-1 flex-col" aria-label={t('sidebar.workspaceAndSystem')}>
        <div className="themis-sidebar-workspace min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mb-1.5 mt-1 flex items-baseline justify-between gap-2 px-3 text-[11px] font-bold tracking-wider text-[var(--tm-text-muted)] dark:text-slate-400 uppercase">
          <span>{t('sidebar.workspace')}</span><span className="tracking-widest text-[10px] font-semibold text-[var(--tm-text-dim)] dark:text-slate-500">WORKSPACE</span>
        </div>
        <div className="space-y-0.5">{menuItems.map((item) => <SidebarItem key={item.path} {...item} onSelect={closeMenu} />)}</div>
        </div>
        <div className="shrink-0 border-t border-[var(--tm-border-subtle)] pt-2 dark:border-white/[0.08]">
        <div className="mb-1.5 flex items-baseline justify-between gap-2 px-3 text-[11px] font-bold tracking-wider text-[var(--tm-text-muted)] dark:text-slate-400 uppercase">
          <span>{t('sidebar.system')}</span><span className="tracking-widest text-[10px] font-semibold text-[var(--tm-text-dim)] dark:text-slate-500">SYSTEM</span>
        </div>
        <SidebarItem path="/system" name={t('navigation.settings')} icon={Settings} onSelect={closeMenu} />
        {canViewDeveloperConsole && <SidebarItem path="/developer" name="開発者" icon={Code2} onSelect={closeMenu} />}
        </div>
      </nav>
      <div className="mt-3 shrink-0 border-t border-[var(--tm-border-subtle)] pt-2.5 dark:border-white/[0.08]">
        <div className="themis-sidebar-profile flex items-center gap-2.5 rounded-xl border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] p-2 dark:bg-tm-surface dark:border-tm-border">
          <NavLink to="/system?section=account" onClick={closeMenu} aria-label={t('sidebar.accountSettings', { name: employeeName })}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tm-primary)]">
          <UserAvatar
            name={employeeName}
            stableKey={user?.employee?.id ?? user?.id}
            imageSrc={getEmployeeAvatarImageUrl(user?.employee?.avatar_path)}
            imageAlt={`${employeeName}のプロフィール画像`}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <p title={employeeName} className="truncate text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">{employeeName}</p>
            <p className="mt-0.5 truncate font-mono text-[11px] font-bold text-[var(--tm-primary)] dark:text-indigo-400">{employeeCode}</p>
          </div>
          </NavLink>
          <button type="button" onClick={() => setIsLogoutConfirmationOpen(true)} disabled={isLoggingOut} aria-label={t('common.logout')} title={t('common.logout')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-wait disabled:opacity-60 dark:text-slate-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-300">
            <LogOut size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      </div>
    </aside>
    {isLogoutConfirmationOpen && <LogoutConfirmationDialog isLoggingOut={isLoggingOut} onCancel={() => setIsLogoutConfirmationOpen(false)} onConfirm={() => void handleLogout()} />}
  </>
}
