import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import axios from 'axios'
import {
  AlertTriangle,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coffee,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  LayoutList,
  Lock,
  Mail,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCog,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import api from '../services/api'
import { mainRoleNames } from '../config/mainRoles'
import { useAuth } from '../contexts/AuthContext'
import { ButtonSpinner, KpiSkeletonValue, LoadingOverlay, MobileCardSkeleton, Skeleton, TableSkeleton } from '../components/loading'
import { CasePageHeader } from '../features/case-management/CasePrimitives'
import '../features/case-management/caseManagement.css'
import { ModalShell, UserAvatar } from '../components/ui'
import { getEmployeeAvatarImageUrl } from '../utils/employeeAvatar'
import StepUpDialog from '../features/authentication/StepUpDialog'
import EmployeeActivationInvite from '../features/authentication/EmployeeActivationInvite'
import { AuthFailure, record } from '../features/authentication/authFlow'
import { employeePasswordResetRejection } from '../features/authentication/employeePasswordReset'

type WorkStatus = 'online' | 'working' | 'break' | 'outside' | 'offline'

type CurrentTask = {
  id: number
  task_description: string
  status: 'pending' | 'accepted' | 'in_progress'
  started_at: string
  expected_end_at: string | null
}

type AttendanceInfo = {
  id: number
  clock_in: string
  outside_destination: string | null
  status: WorkStatus
  current_task: CurrentTask | null
}

type RoleOption = {
  assignable?: boolean
  id: number
  name: string
  display_name: string
}

type OrganizationEmployee = {
  id: number
  employee_code: string
  full_name: string
  full_name_kana: string | null
  position_title: string | null
  employment_type: string | null
  work_email: string | null
  avatar_path: string | null
  employee_status: string
  hire_date: string | null
  user_id: number | null
  can_issue_activation_invite?: boolean
  roles: RoleOption[]

  office: {
    id: number
    office_code: string
    name: string
    address: string | null
  } | null

  department: {
    id: number
    department_code: string
    name: string
  } | null

  work_status: WorkStatus
  presence_status: 'online' | 'offline'
  attendance: AttendanceInfo | null
}

type OrganizationResponse = {
  employees: OrganizationEmployee[]
  available_roles: RoleOption[]
  main_roles_enabled?: boolean
}

const rolePresentation = {
  level_5: {
    icon: ShieldCheck,
    caption: 'SYSTEM ADMIN',
    iconClass: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300',
    selectedClass: 'border-rose-400 bg-rose-50/70 dark:border-rose-400/50 dark:bg-rose-500/10',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
    checkClass: 'bg-rose-500 text-white',
  },
  level_4: {
    icon: UserCog,
    caption: 'MANAGEMENT',
    iconClass: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300',
    selectedClass: 'border-indigo-400 bg-indigo-50/70 dark:border-indigo-400/50 dark:bg-indigo-500/10',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/25',
    checkClass: 'bg-indigo-600 text-white',
  },
  level_3: {
    icon: Scale,
    caption: 'LEGAL PROFESSIONAL',
    iconClass: 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300',
    selectedClass: 'border-blue-400 bg-blue-50/70 dark:border-blue-400/50 dark:bg-blue-500/10',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/25',
    checkClass: 'bg-blue-600 text-white',
  },
  level_2: {
    icon: BadgeCheck,
    caption: 'FULL-TIME STAFF',
    iconClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
    selectedClass: 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-400/50 dark:bg-emerald-500/10',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
    checkClass: 'bg-emerald-600 text-white',
  },
  level_1: {
    icon: Clock3,
    caption: 'PART-TIME STAFF',
    iconClass: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
    selectedClass: 'border-amber-400 bg-amber-50/70 dark:border-amber-400/50 dark:bg-amber-500/10',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
    checkClass: 'bg-amber-500 text-white',
  },
} as const

const accessLevelGuide = {
  level_1: {
    title: 'レベル 1',
    summary: '基本業務',
    description: '自分の勤怠と割り当て業務を扱えます。',
    capabilities: ['自分の勤怠', '自分の業務', '資料の閲覧'],
  },
  level_2: {
    title: 'レベル 2',
    summary: '通常業務',
    description: '日常業務の記録・更新とAI利用ができます。',
    capabilities: ['勤怠表の出力', '資料の更新', 'AIの利用'],
  },
  level_3: {
    title: 'レベル 3',
    summary: '専門業務',
    description: '案件・資料を作成し、業務を依頼できます。',
    capabilities: ['案件の管理', '資料の作成', '業務の依頼'],
  },
  level_4: {
    title: 'レベル 4',
    summary: '運営管理',
    description: '社員・勤怠・承認を含む事務所運営を管理します。',
    capabilities: ['社員の管理', '全勤怠の管理', '承認の実行'],
  },
  level_5: {
    title: 'レベル 5',
    summary: 'システム管理',
    description: 'すべての機能とアクセス設定を管理できます。',
    capabilities: ['全機能へのアクセス', '権限の付与', '設定の管理'],
  },
} as const

const statusConfig: Record<
  WorkStatus,
  {
    label: string
    dot: string
    badge: string
  }
> = {
  online: {
    label: 'オンライン',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50',
  },
  working: {
    label: '勤務中',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50',
  },
  break: {
    label: '休憩中',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50',
  },
  outside: {
    label: '外出中',
    dot: 'bg-blue-500',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/50',
  },
  offline: {
    label: 'オフライン',
    dot: 'bg-slate-400 dark:bg-slate-500',
    badge: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  },
}


const statusAccentMap: Record<WorkStatus, string> = {
  online: 'bg-emerald-500',
  working: 'bg-emerald-500',
  break: 'bg-amber-500',
  outside: 'bg-blue-500',
  offline: 'bg-slate-400',
}

const mobileAccentMap: Record<WorkStatus, string> = {
  online: 'border-l-emerald-500',
  working: 'border-l-emerald-500',
  break: 'border-l-amber-500',
  outside: 'border-l-blue-500',
  offline: 'border-l-slate-400',
}

function formatTime(value?: string | null) {
  if (!value) return '--:--'
  return new Intl.DateTimeFormat('ja-JP', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Tokyo',
  }).format(new Date(value))
}

function formatDate(value?: string | null) {
  if (!value) return '未登録'
  return new Intl.DateTimeFormat('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(`${value}T00:00:00`))
}

function maskEmail(email: string) {
  const [name, domain] = email.split('@')
  if (!name || !domain) return email
  return `${name[0]}${'*'.repeat(Math.max(name.length - 1, 5))}@${domain}`
}

type AssignDuration = 30 | 60 | 120 | 'custom'

function formatTaskDuration(minutes: Exclude<AssignDuration, 'custom'>) {
  return minutes < 60 ? `${minutes}分` : `${minutes / 60}時間`
}

const questStatusLabel: Record<CurrentTask['status'], string> = {
  pending: '未確認',
  accepted: '受付済み',
  in_progress: '作業中',
}

const employmentTypeLabels: Record<string, string> = {
  full_time: '正社員',
  part_time: 'アルバイト',
  contract: '契約社員',
  intern: 'インターン',
}

const employmentTypeOptions = Object.entries(employmentTypeLabels)

const taskHours = Array.from({ length: 24 }, (_, hour) => hour)
const taskMinutes = Array.from({ length: 60 }, (_, minute) => minute)

const buildClosestTokyoDeadline = (hour: string, minute: string) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const toParts = (date: Date) =>
    Object.fromEntries(
      formatter
        .formatToParts(date)
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, part.value]),
    ) as Record<string, string>
  const today = toParts(new Date())
  const selectedAt = new Date(`${today.year}-${today.month}-${today.day}T${hour}:${minute}:00+09:00`)
  const deadline =
    selectedAt.getTime() <= Date.now()
      ? new Date(selectedAt.getTime() + 24 * 60 * 60 * 1000)
      : selectedAt
  const date = toParts(deadline)

  return `${date.year}-${date.month}-${date.day}T${hour}:${minute}:00`
}

const PAGE_SIZE = 10

export default function OrganizationDesign() {
  const { user } = useAuth()
  const [employees, setEmployees] = useState<OrganizationEmployee[]>([])
  const [availableRoles, setAvailableRoles] = useState<RoleOption[]>([])
  const [mainRolesEnabled, setMainRolesEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedOfficeId, setSelectedOfficeId] = useState<number | null>(null)
  const [statusFilter, setStatusFilter] = useState<WorkStatus | 'all'>('all')
  const [roleFilter, setRoleFilter] = useState<string | 'all'>('all')
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table')
  const [page, setPage] = useState(1)

  // Modals & Panels
  const [selectedEmployee, setSelectedEmployee] = useState<OrganizationEmployee | null>(null)
  const [employeeDetailTab, setEmployeeDetailTab] = useState<DetailTab>('profile')
  const [isAccessGuideOpen, setIsAccessGuideOpen] = useState(false)
  const [isCreateEmployeeOpen, setIsCreateEmployeeOpen] = useState(false)
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false)
  const canManageRoles = user?.permission_names.includes('employee.manage_roles') === true
    && (!mainRolesEnabled || availableRoles.some(role => role.assignable))

  const employeeEntry = (employee: OrganizationEmployee) => ({
    onClick: () => {
      setEmployeeDetailTab('profile')
      setSelectedEmployee(employee)
    },
    mainRolesEnabled,
    onManageRoles: canManageRoles && mainRolesEnabled && !getRoleTargetBlock(employee, user?.id)
      ? () => {
          setEmployeeDetailTab('roles')
          setSelectedEmployee(employee)
        }
      : undefined,
  })

  const loadOrganization = useCallback(async (manual = false) => {
    if (manual) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }
    setErrorMessage('')

    try {
      const response = await api.get<OrganizationResponse>('/organization')
      setEmployees(response.data.employees)
      setAvailableRoles(response.data.available_roles)
      setMainRolesEnabled(response.data.main_roles_enabled === true)
      if (response.data.main_roles_enabled) {
        setRoleFilter(current => current === 'unmapped' || mainRoleNames.includes(current) ? current : 'all')
      }
    } catch (error) {
      setErrorMessage(
        axios.isAxiosError(error)
          ? error.response?.data?.message ?? '組織情報を取得できませんでした。'
          : '組織情報を取得できませんでした。',
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    const initialLoadId = window.setTimeout(() => {
      void loadOrganization()
    }, 0)
    const intervalId = window.setInterval(() => {
      void loadOrganization(true)
    }, 30_000)
    return () => {
      window.clearTimeout(initialLoadId)
      window.clearInterval(intervalId)
    }
  }, [loadOrganization])

  const offices = useMemo(() => {
    const map = new Map<number, NonNullable<OrganizationEmployee['office']>>()
    employees.forEach((employee) => {
      if (employee.office) map.set(employee.office.id, employee.office)
    })
    return [...map.values()]
  }, [employees])

  // Summary counts based on office filter only
  const officeScopedEmployees = useMemo(() => {
    if (selectedOfficeId === null) return employees
    return employees.filter((e) => e.office?.id === selectedOfficeId)
  }, [employees, selectedOfficeId])

  const summary = useMemo(
    () => ({
      total: officeScopedEmployees.length,
      online: officeScopedEmployees.filter((e) => e.presence_status === 'online').length,
      working: officeScopedEmployees.filter((e) => e.work_status === 'working').length,
      break: officeScopedEmployees.filter((e) => e.work_status === 'break').length,
      outside: officeScopedEmployees.filter((e) => e.work_status === 'outside').length,
      offline: officeScopedEmployees.filter((e) => e.work_status === 'offline').length,
    }),
    [officeScopedEmployees],
  )

  // Full filtered list
  const filteredEmployees = useMemo(() => {
    return employees
      .filter((employee) => {
        // Office filter
        if (selectedOfficeId !== null && employee.office?.id !== selectedOfficeId) {
          return false
        }
        // Status filter
        if (
          statusFilter !== 'all'
          && (statusFilter === 'online'
            ? employee.presence_status !== 'online'
            : employee.work_status !== statusFilter)
        ) {
          return false
        }
        // Role filter
        if (roleFilter !== 'all') {
          const hasRole = roleFilter === 'unmapped'
            ? !employee.roles.some(role => mainRoleNames.includes(role.name))
            : employee.roles.some(role => role.name === roleFilter)
          if (!hasRole) return false
        }
        // Search query
        if (searchQuery.trim()) {
          const query = searchQuery.trim().toLowerCase()
          const nameMatch = employee.full_name.toLowerCase().includes(query)
          const kanaMatch = employee.full_name_kana?.toLowerCase().includes(query)
          const codeMatch = employee.employee_code?.toLowerCase().includes(query)
          const titleMatch = employee.position_title?.toLowerCase().includes(query)
          const emailMatch = employee.work_email?.toLowerCase().includes(query)
          const officeMatch = employee.office?.name?.toLowerCase().includes(query)
          if (!nameMatch && !kanaMatch && !codeMatch && !titleMatch && !emailMatch && !officeMatch) {
            return false
          }
        }
        return true
      })
      .sort((a, b) => {
        const officeCompare = (a.office?.name ?? '').localeCompare(b.office?.name ?? '', 'ja')
        return officeCompare || a.full_name.localeCompare(b.full_name, 'ja')
      })
  }, [employees, selectedOfficeId, statusFilter, roleFilter, searchQuery])

  // Pagination calculation
  const pages = Math.max(1, Math.ceil(filteredEmployees.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const visibleEmployees = filteredEmployees.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  useEffect(() => {
    const timer = window.setTimeout(() => setPage(1), 0)
    return () => window.clearTimeout(timer)
  }, [searchQuery, selectedOfficeId, statusFilter, roleFilter])

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedOfficeId !== null ||
    statusFilter !== 'all' ||
    roleFilter !== 'all'

  const mobileFilterCount = Number(statusFilter !== 'all') + Number(roleFilter !== 'all')

  const resetAllFilters = () => {
    setSearchQuery('')
    setSelectedOfficeId(null)
    setStatusFilter('all')
    setRoleFilter('all')
  }

  const handleKpiStatusClick = (status: WorkStatus) => {
    setStatusFilter((curr) => (curr === status ? 'all' : status))
  }

  const metricValue = (value: number) => loading
    ? <KpiSkeletonValue />
    : <><span className="cm-clv-kpi-num">{value}</span><span className="cm-clv-kpi-unit">名</span></>

  return (
    <div className="cm-case-list-page cm-org-page min-h-screen pb-24 text-slate-800 sm:pb-20 xl:pb-16 dark:text-slate-100" aria-busy={loading || refreshing} aria-label="組織設計・社員管理">
      <LoadingOverlay isVisible={refreshing} label="組織データを更新しています…" className="rounded-xl" />

      {/* ── Page Header + KPI Strip ───────────────────────────── */}
      <div className="cm-case-list-shell">
        <section className="cm-clv-hero" aria-label="組織設計・社員管理">
          <CasePageHeader
            title="組織設計・社員管理"
            description="社員名簿、所属先、出勤状態、システムアクセス権限を一元的に管理・設定します。"
            kicker={<><Building2 size={12} /><span className="cm-org-kicker-short">人事・組織</span><span className="cm-org-kicker-full">THEMIS 人事・組織マネジメント</span></>}
            showIllustration={false}
            actions={<>
              <button
                type="button"
                className="dc-button"
                disabled={refreshing}
                aria-label={refreshing ? '組織データを更新中' : '最新取得'}
                title={refreshing ? '組織データを更新中' : '最新取得'}
                onClick={() => void loadOrganization(true)}
              >
                {refreshing ? <ButtonSpinner size={14} className="text-indigo-500" /> : <RefreshCw size={14} />}
                <span>{refreshing ? '更新中…' : '最新取得'}</span>
              </button>
              <button
                type="button"
                className="dc-button dc-primary"
                disabled={!user?.permission_names.includes('employee.create')}
                title={user?.permission_names.includes('employee.create') ? '新規社員を登録' : '社員登録の権限がありません'}
                onClick={() => setIsCreateEmployeeOpen(true)}
              >
                <Plus size={14} />
                <span>新規社員登録</span>
              </button>
            </>}
          />
        </section>

        {/* ── Compact 5-Card KPI Strip ─────────────────────────── */}
        <div className="cm-clv-kpi-strip is-5-cols" role="region" aria-label="勤務サマリー">
          {/* 全社員 */}
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`cm-clv-kpi-card cm-clv-kpi-indigo is-clickable ${statusFilter === 'all' ? 'is-active' : ''}`}
          >
            <div className="cm-clv-kpi-icon">
              <Users size={14} />
            </div>
            <div className="cm-clv-kpi-body">
              <span className="cm-clv-kpi-label">全社員</span>
              <div className="cm-clv-kpi-value-row">
                {metricValue(summary.total)}
              </div>
            </div>
          </button>

          {/* オンライン */}
          <button
            type="button"
            onClick={() => handleKpiStatusClick('online')}
            className={`cm-clv-kpi-card cm-clv-kpi-emerald is-clickable ${statusFilter === 'online' ? 'is-active' : ''}`}
          >
            <div className="cm-clv-kpi-icon">
              <BriefcaseBusiness size={14} />
            </div>
            <div className="cm-clv-kpi-body">
              <span className="cm-clv-kpi-label">オンライン</span>
              <div className="cm-clv-kpi-value-row">
                {metricValue(summary.online)}
              </div>
            </div>
          </button>

          {/* 休憩中 */}
          <button
            type="button"
            onClick={() => handleKpiStatusClick('break')}
            className={`cm-clv-kpi-card cm-clv-kpi-amber is-clickable ${statusFilter === 'break' ? 'is-active' : ''}`}
          >
            <div className="cm-clv-kpi-icon">
              <Coffee size={14} />
            </div>
            <div className="cm-clv-kpi-body">
              <span className="cm-clv-kpi-label">休憩中</span>
              <div className="cm-clv-kpi-value-row">
                {metricValue(summary.break)}
              </div>
            </div>
          </button>

          {/* 外出中 */}
          <button
            type="button"
            onClick={() => handleKpiStatusClick('outside')}
            className={`cm-clv-kpi-card cm-clv-kpi-blue is-clickable ${statusFilter === 'outside' ? 'is-active' : ''}`}
          >
            <div className="cm-clv-kpi-icon">
              <MapPin size={14} />
            </div>
            <div className="cm-clv-kpi-body">
              <span className="cm-clv-kpi-label">外出中</span>
              <div className="cm-clv-kpi-value-row">
                {metricValue(summary.outside)}
              </div>
            </div>
          </button>

          {/* オフライン */}
          <button
            type="button"
            onClick={() => handleKpiStatusClick('offline')}
            className={`cm-clv-kpi-card cm-clv-kpi-slate is-clickable ${statusFilter === 'offline' ? 'is-active' : ''}`}
          >
            <div className="cm-clv-kpi-icon">
              <UserRound size={14} />
            </div>
            <div className="cm-clv-kpi-body">
              <span className="cm-clv-kpi-label">オフライン</span>
              <div className="cm-clv-kpi-value-row">
                {metricValue(summary.offline)}
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* ── Main Workspace ──────────────────────────────────────── */}
      <main className="cm-case-list-shell cm-case-list-workspace">

        {/* Error message if any */}
        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {/* ── Access Level Guide (Compact Strip) ────────────────── */}
        {!mainRolesEnabled && <section className="cm-org-access-strip">
          <button
            type="button"
            aria-expanded={isAccessGuideOpen}
            onClick={() => setIsAccessGuideOpen((c) => !c)}
            className="cm-org-access-toggle"
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck size={16} className="text-indigo-600 dark:text-indigo-400" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                アクセスレベル権限表
              </span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                — 権限一覧を確認できます
              </span>
            </div>
            <span className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
              <span>{isAccessGuideOpen ? '閉じる' : '詳細を見る'}</span>
              <ChevronDown size={14} className={`transition-transform duration-200 ${isAccessGuideOpen ? 'rotate-180' : ''}`} />
            </span>
          </button>

          {isAccessGuideOpen && (
            <div className="border-t border-[var(--tm-border)] p-4 bg-[var(--tm-surface-elevated)]">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {Object.entries(accessLevelGuide).map(([levelKey, level]) => {
                  const visual = rolePresentation[levelKey as keyof typeof rolePresentation]
                  const Icon = visual.icon
                  return (
                    <div
                      key={levelKey}
                      className="rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] p-3 shadow-2xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${visual.iconClass}`}>
                          <Icon size={14} />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{level.title}</p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">{level.summary}</p>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {level.description}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {level.capabilities.map((cap) => (
                          <span
                            key={cap}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {cap}
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>}

        {/* ── Search + Filter Toolbar ───────────────────────────── */}
        <section className="cm-case-toolbar">
          <div className="cm-case-toolbar-primary">
            {/* Search Box */}
            <div className="relative min-w-0 flex-1">
              <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="社員名・フリガナ・社員コード・役職・メールで検索..."
                className="cm-case-control w-full pl-10 pr-9"
              />
              <span className="cm-org-mobile-search-placeholder" aria-hidden="true">
                社員名・コードで検索
              </span>
              {searchQuery && (
                <button
                  type="button"
                  aria-label="検索語をクリア"
                  onClick={() => setSearchQuery('')}
                  className="cm-case-clear"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Filter controls */}
            <div className="cm-case-filter-controls">
              {/* Status filter select */}
              <div className="relative min-w-0 cm-case-select-status">
                <select
                  aria-label="勤務状態"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as WorkStatus | 'all')}
                  className="cm-case-control cm-case-select w-full"
                >
                  <option value="all">すべての勤務状態</option>
                  <option value="online">オンライン</option>
                  <option value="working">勤務中</option>
                  <option value="break">休憩中</option>
                  <option value="outside">外出中</option>
                  <option value="offline">オフライン</option>
                </select>
                <ChevronDown size={14} className="cm-case-select-icon" />
              </div>

              {/* Role filter select */}
              <div className="relative min-w-0 cm-case-select-role">
                <select
                  aria-label={mainRolesEnabled ? 'ロール' : 'アクセスレベル'}
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="cm-case-control cm-case-select w-full"
                >
                  <EmployeeRoleFilterOptions mainRolesEnabled={mainRolesEnabled} />
                </select>
                <ChevronDown size={14} className="cm-case-select-icon" />
              </div>

              {/* View Mode Toggle (Table / Grid) */}
              <div className="cm-view-toggle-group" role="group" aria-label="表示切り替え">
                <button
                  type="button"
                  aria-label="テーブル表示"
                  title="テーブル表示"
                  onClick={() => setViewMode('table')}
                  className={`cm-view-toggle-btn ${viewMode === 'table' ? 'is-active' : ''}`}
                >
                  <LayoutList size={14} />
                </button>
                <button
                  type="button"
                  aria-label="カード表示"
                  title="カード表示"
                  onClick={() => setViewMode('grid')}
                  className={`cm-view-toggle-btn ${viewMode === 'grid' ? 'is-active' : ''}`}
                >
                  <LayoutGrid size={14} />
                </button>
              </div>
            </div>
          </div>

          <div className="cm-org-mobile-filter-bar">
            <button
              type="button"
              className="cm-org-mobile-filter-trigger"
              aria-label="絞り込みを開く"
              aria-expanded={isMobileFilterOpen}
              onClick={() => setIsMobileFilterOpen(true)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span>フィルター</span>
              {mobileFilterCount > 0 && <span className="cm-org-mobile-filter-count">{mobileFilterCount}</span>}
              <ChevronDown size={15} aria-hidden="true" />
            </button>
          </div>

          {/* Secondary row: Office Tabs + Result Count */}
          <div className="cm-case-toolbar-secondary">
            <nav className="cm-case-quick-filters" aria-label="所属事務所フィルター">
              <button
                type="button"
                aria-pressed={selectedOfficeId === null}
                onClick={() => setSelectedOfficeId(null)}
                className={`cm-case-quick-filter ${selectedOfficeId === null ? 'is-active' : ''}`}
              >
                <span>全事務所</span>
                {loading ? <Skeleton className="h-4 w-5 rounded-full" /> : <span className="cm-case-quick-count">{employees.length}</span>}
              </button>

              {offices.map((office) => {
                const isSelected = selectedOfficeId === office.id
                const count = employees.filter((e) => e.office?.id === office.id).length
                return (
                  <button
                    key={office.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedOfficeId(isSelected ? null : office.id)}
                    className={`cm-case-quick-filter ${isSelected ? 'is-active' : ''}`}
                  >
                    <span>{office.name}</span>
                    <span className="cm-case-quick-count">{count}</span>
                  </button>
                )
              })}
            </nav>

            <span className="cm-case-result-count" aria-live="polite">
              {loading ? <Skeleton className="inline-block h-4 w-16 align-middle" /> : <>表示中 <strong>{filteredEmployees.length}</strong> / {employees.length}名</>}
            </span>
          </div>
        </section>

        {/* ── Employee List (Table / Cards) ─────────────────────── */}
        <section className="cm-case-table">
          {loading ? (
            <div className="p-4">
              <div className="cm-clv-desktop-only"><TableSkeleton rows={8} columns={7} className="border-0 shadow-none dark:bg-transparent" /></div>
              <MobileCardSkeleton className="cm-clv-mobile-only" rows={6} label="社員カードを読み込み中…" />
            </div>
          ) : filteredEmployees.length === 0 ? (
            <EmptyEmployeeState hasFilters={hasActiveFilters} onReset={resetAllFilters} />
          ) : viewMode === 'grid' ? (
            /* Grid View Mode */
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:p-5">
              {visibleEmployees.map((employee) => (
                <EmployeeGridCard
                  key={employee.id}
                  employee={employee}
                  {...employeeEntry(employee)}
                />
              ))}
            </div>
          ) : (
            <>
              {/* ══ DESKTOP TABLE — hidden below sm (640px) ═══════ */}
              <div className="cm-clv-desktop-only cm-cc-scroll">
                {/* Column Headers */}
                <div className="cm-org-grid cm-cc-header">
                  <div>社員情報</div>
                  <div>所属事務所</div>
                  <div>役職・雇用区分</div>
                  <div>{mainRolesEnabled ? 'ロール' : 'アクセス権限'}</div>
                  <div>勤務状況</div>
                  <div>現在の作業</div>
                  <div />
                </div>

                {/* Card Rows */}
                <div className="cm-cc-list">
                  {visibleEmployees.map((employee) => (
                    <EmployeeTableRow
                      key={employee.id}
                      employee={employee}
                      {...employeeEntry(employee)}
                    />
                  ))}
                </div>
              </div>

              {/* ══ MOBILE CARD STACK — hidden at sm (640px) and above ═ */}
              <div className="cm-clv-mobile-only cm-mobile-list">
                {visibleEmployees.map((employee) => (
                  <EmployeeMobileCard
                    key={employee.id}
                    employee={employee}
                    {...employeeEntry(employee)}
                  />
                ))}
              </div>
            </>
          )}

          {/* ── Pagination Footer ─────────────────────────────── */}
          {filteredEmployees.length > 0 && (
            <footer className="cm-case-pagination">
              <div className="cm-clv-pagination-info">
                {filteredEmployees.length ? (current - 1) * PAGE_SIZE + 1 : 0}–{Math.min(current * PAGE_SIZE, filteredEmployees.length)} / {filteredEmployees.length}名
              </div>

              <div className="cm-clv-pagination-controls">
                <nav className="cm-clv-pag-desktop" aria-label="社員ページネーション">
                  <button
                    type="button"
                    aria-label="前のページ"
                    disabled={current === 1}
                    onClick={() => setPage(current - 1)}
                    className="cm-clv-pag-btn"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  {Array.from({ length: pages }, (_, index) => index + 1)
                    .filter((number) => Math.abs(number - current) <= 2)
                    .map((number) => (
                      <button
                        key={number}
                        type="button"
                        aria-current={number === current ? 'page' : undefined}
                        onClick={() => setPage(number)}
                        className={`cm-clv-pag-page ${number === current ? 'is-active' : ''}`}
                      >
                        {number}
                      </button>
                    ))}
                  <button
                    type="button"
                    aria-label="次のページ"
                    disabled={current === pages}
                    onClick={() => setPage(current + 1)}
                    className="cm-clv-pag-btn"
                  >
                    <ChevronRight size={14} />
                  </button>
                </nav>
              </div>
            </footer>
          )}
        </section>
      </main>

      {/* ── Create Employee Modal ──────────────────────────────── */}
      {isCreateEmployeeOpen && (
        <CreateEmployeeModal
          offices={offices}
          onClose={() => setIsCreateEmployeeOpen(false)}
          onCreated={() => {
            setIsCreateEmployeeOpen(false)
            void loadOrganization(true)
          }}
        />
      )}

      {/* ── Employee Detail Modal ──────────────────────────────── */}
      {selectedEmployee && (
        <EmployeeDetailModal
          key={selectedEmployee.id}
          employee={selectedEmployee}
          initialTab={employeeDetailTab}
          canAssignTasks={
            (user?.permission_names.includes('task.assign') ?? false)
            && selectedEmployee.id !== user?.employee_id
          }
          canManageRoles={canManageRoles}
          canUpdateEmployment={user?.permission_names.includes('employee.update') ?? false}
          canResetPassword={
            (user?.permission_names.includes('employee.reset_password') ?? false)
            && selectedEmployee.user_id !== user?.id
          }
          canDeleteEmployee={
            selectedEmployee.user_id !== user?.id
            && (user?.permission_names.includes('employee.disable') ?? false)
            && (
              user?.role_names.includes('level_5')
              || (user?.role_names.includes('admin')
                && !selectedEmployee.roles.some(role => ['admin', 'level_5', 'verified_lawyer', 'c001_owner_legal_approver'].includes(role.name)))
              || (
                user?.role_names.includes('level_4')
                && !selectedEmployee.roles.some((role) => role.name === 'level_5')
              )
              || false
            )
          }
          roleTargetBlock={mainRolesEnabled ? getRoleTargetBlock(selectedEmployee, user?.id)
            : selectedEmployee.user_id === user?.id ? '自分自身の権限は変更できません。' : null}
          availableRoles={availableRoles}
          mainRolesEnabled={mainRolesEnabled}
          onRolesUpdated={(roles) => {
            setEmployees((curr) =>
              curr.map((item) => (item.id === selectedEmployee.id ? { ...item, roles } : item)),
            )
            setSelectedEmployee((curr) => (curr?.id === selectedEmployee.id ? { ...curr, roles } : curr))
          }}
          onEmploymentUpdated={(employment) => {
            setEmployees((curr) =>
              curr.map((item) => (item.id === selectedEmployee.id ? { ...item, ...employment } : item)),
            )
            setSelectedEmployee((curr) =>
              curr?.id === selectedEmployee.id ? { ...curr, ...employment } : curr,
            )
          }}
          onDeleted={() => {
            setSelectedEmployee(null)
            void loadOrganization(true)
          }}
          onClose={() => setSelectedEmployee(null)}
        />
      )}

      {isMobileFilterOpen && (
        <MobileFilterSheet
          mainRolesEnabled={mainRolesEnabled}
          roleFilter={roleFilter}
          statusFilter={statusFilter}
          onClear={() => {
            setStatusFilter('all')
            setRoleFilter('all')
          }}
          onClose={() => setIsMobileFilterOpen(false)}
          onRoleFilterChange={setRoleFilter}
          onStatusFilterChange={setStatusFilter}
        />
      )}
    </div>
  )
}

/* ========================================================================= */
/* Subcomponents                                                             */
/* ========================================================================= */

type EmployeeEntryProps = {
  employee: OrganizationEmployee
  onClick: () => void
  mainRolesEnabled: boolean
  onManageRoles?: () => void
}

function EmployeeTableRow({
  employee,
  onClick,
  mainRolesEnabled,
  onManageRoles,
}: EmployeeEntryProps) {
  const status = statusConfig[employee.work_status]
  const isActive = employee.work_status === 'working'

  return (
    <div
      onClick={onClick}
      className="cm-cc-card group"
      data-status={employee.work_status}
    >
      {/* Accent bar */}
      <div className={`cm-cc-accent ${statusAccentMap[employee.work_status] ?? 'bg-slate-400'}`} />

      {/* Grid body */}
      <div className="cm-cc-body cm-org-grid">
        {/* 1. Identity */}
        <div className="cm-cc-client">
          <UserAvatar
            name={employee.full_name}
            stableKey={employee.id}
            imageSrc={getEmployeeAvatarImageUrl(employee.avatar_path)}
            imageAlt={`${employee.full_name}のプロフィール画像`}
            size="md"
            status={employee.work_status}
          />
          <div className="min-w-0 flex-1">
            <span className="cm-cc-client-name">{employee.full_name}</span>
            <div className="cm-cc-client-sub">
              <span className="cm-cc-client-code">{employee.employee_code}</span>
              {employee.full_name_kana && <span className="cm-cc-client-kana">· {employee.full_name_kana}</span>}
            </div>
          </div>
        </div>

        {/* 2. Office */}
        <div className="min-w-0">
          <span className="font-semibold text-slate-800 dark:text-slate-200 text-xs truncate block">
            {employee.office?.name ?? '未登録'}
          </span>
          {employee.department?.name && (
            <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate block">
              {employee.department.name}
            </span>
          )}
        </div>

        {/* 3. Position & Employment */}
        <div className="min-w-0">
          <span className="cm-cc-type-tag truncate block max-w-fit">
            {employee.position_title ?? '役職未登録'}
          </span>
          <span className="block text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
            {employmentTypeLabels[employee.employment_type ?? ''] ?? '—'}
          </span>
        </div>

        {/* 4. Access Level */}
        <div>
          <EmployeeRoleBadge employee={employee} mainRolesEnabled={mainRolesEnabled} onManageRoles={onManageRoles} />
        </div>

        {/* 5. Work Status */}
        <div>
          <span className={`cm-cc-status ${status.badge}`}>
            <span className={`cm-cc-dot ${status.dot} ${isActive ? 'animate-pulse' : ''}`} />
            {status.label}
          </span>
          {employee.attendance?.clock_in && (
            <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-400 font-medium">
              <Clock3 size={11} />
              <span>{formatTime(employee.attendance.clock_in)} 入室</span>
            </div>
          )}
        </div>

        {/* 6. Current Task */}
        <div className="min-w-0 pr-2">
          {employee.attendance?.current_task ? (
            <div>
              <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                {employee.attendance.current_task.task_description}
              </p>
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                {questStatusLabel[employee.attendance.current_task.status] ?? '進行中'}
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
          )}
        </div>

        {/* 7. Action */}
        <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            aria-label={`${employee.full_name}の詳細を表示`}
            onClick={onClick}
            className="cm-clv-row-action-btn"
            title="詳細を表示"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

function EmployeeMobileCard({
  employee,
  onClick,
  mainRolesEnabled,
  onManageRoles,
}: EmployeeEntryProps) {
  const status = statusConfig[employee.work_status]
  const isActive = employee.work_status === 'working'

  return (
    <div
      onClick={onClick}
      className={`cm-mobile-card border-l-4 ${mobileAccentMap[employee.work_status] ?? 'border-l-slate-400'}`}
    >
      {/* Top row: Identity + Action */}
      <div className="cm-mobile-card-top">
        <UserAvatar
          name={employee.full_name}
          stableKey={employee.id}
          imageSrc={getEmployeeAvatarImageUrl(employee.avatar_path)}
          imageAlt={`${employee.full_name}のプロフィール画像`}
          size="md"
          status={employee.work_status}
        />
        <div className="cm-mobile-card-name-block">
          <p className="cm-mobile-client-name">{employee.full_name}</p>
          <p className="cm-mobile-case-code">{employee.employee_code}</p>
          {employee.full_name_kana && <p className="cm-org-mobile-kana">{employee.full_name_kana}</p>}
        </div>
        <button
          type="button"
          aria-label={`${employee.full_name}の詳細を表示`}
          onClick={(event) => {
            event.stopPropagation()
            onClick()
          }}
          className="cm-mobile-action-btn"
        >
          <ChevronRight size={15} />
        </button>
      </div>

      <div className="cm-org-mobile-office">
        <div className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
          <Building2 size={13} className="text-slate-400 shrink-0" />
          <span className="truncate">{employee.office?.name ?? '所属未登録'}</span>
        </div>
      </div>

      <div className="cm-org-mobile-badges">
        <span className="cm-cc-type-tag">{employmentTypeLabels[employee.employment_type ?? ''] ?? '雇用区分未登録'}</span>
        {employee.position_title && <span className="cm-org-mobile-position">{employee.position_title}</span>}
        <EmployeeRoleBadge employee={employee} mainRolesEnabled={mainRolesEnabled} onManageRoles={onManageRoles} />
      </div>

      <div className="cm-org-mobile-status-row">
        <span className={`cm-cc-status ${status.badge}`}>
          <span className={`cm-cc-dot ${status.dot} ${isActive ? 'animate-pulse' : ''}`} />
          {status.label}
        </span>
        {employee.attendance?.clock_in && (
          <span className="cm-org-mobile-time flex min-w-0 items-center justify-end gap-1 text-[11px] font-medium text-slate-400">
            <Clock3 size={12} className="shrink-0" />
            <span className="truncate">{formatTime(employee.attendance.clock_in)} 入室</span>
          </span>
        )}
      </div>

      {/* Keep the card dense: an empty task must not reserve a meaningless row. */}
      {employee.attendance?.current_task && (
        <div className="cm-org-mobile-task-row mt-2.5 flex min-w-0 items-center justify-between border-t border-[var(--tm-border-subtle)] pt-2 text-xs">
          <span className="shrink-0 text-[11px] text-slate-400">現在の作業:</span>
          <span className="ml-3 min-w-0 truncate text-right text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            {employee.attendance.current_task.task_description}
          </span>
        </div>
      )}
    </div>
  )
}

function EmployeeGridCard({
  employee,
  onClick,
  mainRolesEnabled,
  onManageRoles,
}: EmployeeEntryProps) {
  const status = statusConfig[employee.work_status]
  const isActive = employee.work_status === 'working'

  return (
    <div
      onClick={onClick}
      className={`cm-cc-card border-l-4 ${mobileAccentMap[employee.work_status] ?? 'border-l-slate-400'} flex flex-col justify-between p-4 cursor-pointer`}
    >
      <div>
        {/* Top bar: Avatar & Status */}
        <div className="flex items-start justify-between gap-2">
          <UserAvatar
            name={employee.full_name}
            stableKey={employee.id}
            imageSrc={getEmployeeAvatarImageUrl(employee.avatar_path)}
            imageAlt={`${employee.full_name}のプロフィール画像`}
            size="md"
            status={employee.work_status}
          />

          <span className={`cm-cc-status ${status.badge}`}>
            <span className={`cm-cc-dot ${status.dot} ${isActive ? 'animate-pulse' : ''}`} />
            {status.label}
          </span>
        </div>

        {/* Employee name & code */}
        <div className="mt-3">
          <h3 className="cm-cc-client-name">{employee.full_name}</h3>
          <div className="cm-cc-client-sub mt-0.5">
            <span className="cm-cc-client-code">{employee.employee_code}</span>
            {employee.full_name_kana && <span className="cm-cc-client-kana">· {employee.full_name_kana}</span>}
          </div>
        </div>

        {/* Metadata */}
        <div className="mt-3 space-y-1.5 border-t border-[var(--tm-border-subtle)] pt-3 text-xs">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <Building2 size={13} className="text-slate-400 shrink-0" />
            <span className="truncate font-medium">{employee.office?.name ?? '未登録'}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="cm-cc-type-tag truncate">
              {employee.position_title ?? '役職未登録'}
            </span>
            <span className="text-[10px] text-slate-400">
              ({employmentTypeLabels[employee.employment_type ?? ''] ?? '—'})
            </span>
          </div>

          <div className="pt-1">
            <EmployeeRoleBadge employee={employee} mainRolesEnabled={mainRolesEnabled} onManageRoles={onManageRoles} />
          </div>
        </div>

        {/* Current Task if any */}
        {employee.attendance?.current_task && (
          <div className="mt-3 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              <span>{questStatusLabel[employee.attendance.current_task.status]}</span>
            </div>
            <p className="mt-0.5 truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
              {employee.attendance.current_task.task_description}
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center justify-end border-t border-[var(--tm-border-subtle)] pt-2.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
        <span>プロフィールを開く</span>
        <ChevronRight size={13} />
      </div>
    </div>
  )
}

function getRoleTargetBlock(employee: OrganizationEmployee, actorId?: number) {
  if (!employee.user_id) return 'ログインアカウントが登録されていません。'
  if (employee.user_id === actorId) return '自分自身のロールは変更できません。'
  if (employee.roles.some(role => role.name === 'admin')) return 'ADMIN は保護対象のため、この画面から変更できません。'
  if (employee.employee_status !== 'active') return '在籍中の社員のみロールを変更できます。'
  return null
}

function EmployeeRoleBadge({ employee, mainRolesEnabled, onManageRoles }: Omit<EmployeeEntryProps, 'onClick'>) {
  const role = employee.roles.find(item => mainRoleNames.includes(item.name)) ?? (mainRolesEnabled ? undefined : employee.roles[0])
  const level = role && accessLevelGuide[role.name as keyof typeof accessLevelGuide]
  const visual = role && rolePresentation[role.name as keyof typeof rolePresentation]
  const Icon = visual?.icon ?? ShieldCheck
  const label = level?.title ?? role?.display_name ?? (mainRolesEnabled ? '主ロール未割当' : '権限未設定')
  const style = visual?.badgeClass ?? 'border-[var(--tm-border)] bg-[var(--tm-surface)] text-[var(--tm-text-secondary)]'
  const className = `inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-left text-[10px] font-semibold ${style}`
  const content = <><Icon size={11} className="shrink-0" /><span className="break-words">{label}</span></>

  return onManageRoles ? (
    <button type="button" aria-label={`${employee.full_name}のロールを変更`} title="ロールを変更"
      className={`${className} hover:border-[var(--tm-primary)] focus-visible:outline-2 focus-visible:outline-[var(--tm-primary)]`}
      onClick={event => { event.stopPropagation(); onManageRoles() }}>
      {content}<ChevronRight size={11} className="shrink-0" />
    </button>
  ) : <span className={className}>{content}</span>
}

function EmployeeRoleFilterOptions({ mainRolesEnabled }: { mainRolesEnabled: boolean }) {
  return mainRolesEnabled ? <>
    <option value="all">すべてのロール</option>
    {mainRoleNames.map(name => <option key={name} value={name}>{name.toUpperCase()}</option>)}
    <option value="unmapped">主ロール未割当</option>
  </> : <>
    <option value="all">すべてのアクセスレベル</option>
    {Object.entries(accessLevelGuide).reverse().map(([name, level]) => (
      <option key={name} value={name}>{level.title} ({level.summary})</option>
    ))}
  </>
}

function EmptyEmployeeState({
  hasFilters,
  onReset,
}: {
  hasFilters: boolean
  onReset: () => void
}) {
  return (
    <div className="p-12 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800">
        <Users size={20} />
      </div>
      <h2 className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
        {hasFilters ? '条件に一致する社員が見つかりません' : '社員が登録されていません'}
      </h2>
      <p className="mt-1 text-xs text-slate-400">
        {hasFilters ? '検索キーワードまたは絞り込み条件を変更してください。' : '「新規社員登録」から新しい社員を追加してください。'}
      </p>
      {hasFilters && (
        <button
          type="button"
          onClick={onReset}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--tm-primary)] hover:bg-[var(--tm-surface-hover)] transition"
        >
          <RotateCcw size={13} />
          <span>絞り込み条件をリセット</span>
        </button>
      )}
    </div>
  )
}

function MobileFilterSheet({
  mainRolesEnabled,
  statusFilter,
  roleFilter,
  onStatusFilterChange,
  onRoleFilterChange,
  onClear,
  onClose,
}: {
  mainRolesEnabled: boolean
  statusFilter: WorkStatus | 'all'
  roleFilter: string | 'all'
  onStatusFilterChange: (value: WorkStatus | 'all') => void
  onRoleFilterChange: (value: string | 'all') => void
  onClear: () => void
  onClose: () => void
}) {
  useOrganizationDialog(onClose)

  return createPortal(
    <div className="cm-org-mobile-filter-sheet" onClick={onClose}>
      <section
        aria-labelledby="mobile-filter-sheet-title"
        aria-modal="true"
        className="cm-org-mobile-filter-panel"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="flex items-center justify-between border-b border-[var(--tm-border)] px-4 py-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.12em] text-[var(--tm-primary)]">EMPLOYEE DIRECTORY</p>
            <h2 className="mt-0.5 text-base font-bold text-[var(--tm-text-primary)]" id="mobile-filter-sheet-title">絞り込み</h2>
          </div>
          <button aria-label="絞り込みを閉じる" className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--tm-text-muted)] transition-colors hover:bg-[var(--tm-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto px-4 py-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--tm-text-secondary)]">勤務状態</span>
            <select aria-label="勤務状態" className="cm-org-mobile-filter-select" onChange={(event) => onStatusFilterChange(event.target.value as WorkStatus | 'all')} value={statusFilter}>
              <option value="all">すべての勤務状態</option>
              <option value="online">オンライン</option>
              <option value="working">勤務中</option>
              <option value="break">休憩中</option>
              <option value="outside">外出中</option>
              <option value="offline">オフライン</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[var(--tm-text-secondary)]">{mainRolesEnabled ? 'ロール' : 'アクセスレベル'}</span>
            <select className="cm-org-mobile-filter-select" onChange={(event) => onRoleFilterChange(event.target.value)} value={roleFilter}>
              <EmployeeRoleFilterOptions mainRolesEnabled={mainRolesEnabled} />
            </select>
          </label>
        </div>

        <footer className="flex gap-2 border-t border-[var(--tm-border)] px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">
          <button className="flex h-11 flex-1 items-center justify-center rounded-lg border border-[var(--tm-border-strong)] bg-[var(--tm-surface)] text-sm font-semibold text-[var(--tm-text-secondary)] transition-colors hover:bg-[var(--tm-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" onClick={onClear} type="button">クリア</button>
          <button className="flex h-11 flex-1 items-center justify-center rounded-lg bg-[var(--tm-primary)] text-sm font-semibold text-white transition-colors hover:bg-[var(--tm-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2" onClick={onClose} type="button">適用する</button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}

/* ========================================================================= */
/* Employee Detail Modal (Tabbed Layout)                                     */
/* ========================================================================= */

type DetailTab = 'profile' | 'roles' | 'task' | 'account'

function useOrganizationDialog(onClose: () => void) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }

    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])
}

function EmployeeDetailModal({
  employee,
  initialTab,
  canAssignTasks,
  canManageRoles,
  canUpdateEmployment,
  canResetPassword,
  canDeleteEmployee,
  roleTargetBlock,
  availableRoles,
  mainRolesEnabled,
  onRolesUpdated,
  onEmploymentUpdated,
  onDeleted,
  onClose,
}: {
  employee: OrganizationEmployee
  initialTab: DetailTab
  canAssignTasks: boolean
  canManageRoles: boolean
  canUpdateEmployment: boolean
  canResetPassword: boolean
  canDeleteEmployee: boolean
  roleTargetBlock: string | null
  availableRoles: RoleOption[]
  mainRolesEnabled: boolean
  onRolesUpdated: (roles: RoleOption[]) => void
  onEmploymentUpdated: (employment: Pick<OrganizationEmployee, 'position_title' | 'employment_type'>) => void
  onDeleted: () => void
  onClose: () => void
}) {
  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab)
  const [showEmail, setShowEmail] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedEmail, setCopiedEmail] = useState(false)
  const [copiedTempPassword, setCopiedTempPassword] = useState(false)
  const canIssueActivationInvite = employee.can_issue_activation_invite === true
  const hasAccountActions = canIssueActivationInvite || canResetPassword || canDeleteEmployee

  // Roles state
  const currentMainRole = employee.roles.find(role => mainRoleNames.includes(role.name))
  const [roleIds, setRoleIds] = useState<number[]>(() => mainRolesEnabled
    ? (currentMainRole ? [currentMainRole.id] : []) : employee.roles.map(role => role.id))
  const [savingRoles, setSavingRoles] = useState(false)
  const [rolesError, setRolesError] = useState('')
  const [rolesSuccess, setRolesSuccess] = useState('')
  const { requiresMfa } = useAuth()
  const [roleStepUp, setRoleStepUp] = useState<{ userId: number; roleId: number } | null>(null)
  const [resetStepUp, setResetStepUp] = useState(false)
  const resetRejection = useRef<string | null>(null)
  const canEditRoles = roleTargetBlock === null
  const selectedRole = availableRoles.find(role => role.id === roleIds[0])
  const canSaveRoles = canManageRoles && canEditRoles && !savingRoles && !roleStepUp && roleIds.length === 1
    && (!mainRolesEnabled || (selectedRole?.assignable === true && selectedRole.id !== currentMainRole?.id))

  // Employment state
  const [employmentType, setEmploymentType] = useState(employee.employment_type ?? 'full_time')
  const [savingEmployment, setSavingEmployment] = useState(false)
  const [employmentError, setEmploymentError] = useState('')
  const [employmentSuccess, setEmploymentSuccess] = useState('')

  // Task assignment state
  const [taskTitle, setTaskTitle] = useState('')
  const [taskNote, setTaskNote] = useState('')
  const [taskDuration, setTaskDuration] = useState<AssignDuration>(60)
  const [taskDeadlineHour, setTaskDeadlineHour] = useState('')
  const [taskDeadlineMinute, setTaskDeadlineMinute] = useState('')
  const [submittingTask, setSubmittingTask] = useState(false)
  const [taskError, setTaskError] = useState('')
  const [taskSuccess, setTaskSuccess] = useState('')

  // Password reset state
  const [temporaryPassword, setTemporaryPassword] = useState('')
  const [resetError, setResetError] = useState('')
  const [resetSuccess, setResetSuccess] = useState('')
  const [resettingPassword, setResettingPassword] = useState(false)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [deletingEmployee, setDeletingEmployee] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const closeEmployeeDialog = useCallback(() => {
    if (roleStepUp || resetStepUp) return
    if (showDeleteConfirmation) {
      if (!deletingEmployee) setShowDeleteConfirmation(false)
      return
    }

    if (!deletingEmployee) onClose()
  }, [deletingEmployee, onClose, resetStepUp, roleStepUp, showDeleteConfirmation])

  const status = statusConfig[employee.work_status]
  const isEmployeeOnline = employee.work_status !== 'offline' && employee.attendance !== null

  const toggleRole = (roleId: number) => {
    setRolesError('')
    setRolesSuccess('')
    setRoleIds([roleId])
  }

  const saveRoles = async () => {
    if (!canSaveRoles) return
    if (requiresMfa || mainRolesEnabled) {
      if (employee.user_id && roleIds.length === 1) setRoleStepUp({ userId: employee.user_id, roleId: roleIds[0] })
      else setRolesError('ログインアカウントまたは選択したロールを確認できません。')
      return
    }
    try {
      setSavingRoles(true)
      setRolesError('')
      setRolesSuccess('')
      const response = await api.put<{ roles: RoleOption[] }>(`/employees/${employee.id}/roles`, {
        role_ids: roleIds,
      })
      onRolesUpdated(response.data.roles)
      setRolesSuccess('アクセス権限を正常に更新しました。')
    } catch (error) {
      if (!axios.isAxiosError(error)) {
        setRolesError('権限を更新できませんでした。')
      } else {
        const msg = error.response?.data?.message ?? '権限を更新できませんでした。'
        setRolesError(typeof msg === 'string' ? msg : '権限更新に失敗しました。')
      }
    } finally {
      setSavingRoles(false)
    }
  }

  const saveEmployment = async () => {
    if (savingEmployment || employmentType === employee.employment_type) return
    try {
      setSavingEmployment(true)
      setEmploymentError('')
      setEmploymentSuccess('')
      const response = await api.put<{
        employee: Pick<OrganizationEmployee, 'position_title' | 'employment_type'>
      }>(`/employees/${employee.id}/employment`, {
        employment_type: employmentType,
      })
      onEmploymentUpdated(response.data.employee)
      setEmploymentSuccess('雇用区分を正常に更新しました。')
    } catch (error) {
      setEmploymentError(
        axios.isAxiosError(error)
          ? error.response?.data?.message ?? '雇用区分の更新に失敗しました。'
          : '雇用区分の更新に失敗しました。',
      )
    } finally {
      setSavingEmployment(false)
    }
  }

  const handleAssignTask = async () => {
    if (!taskTitle.trim() || submittingTask) return
    try {
      setSubmittingTask(true)
      setTaskError('')
      setTaskSuccess('')
      await api.post(`/employees/${employee.id}/tasks`, {
        title: taskTitle.trim(),
        description: taskNote.trim() || null,
        duration_minutes: taskDuration === 'custom' ? 60 : taskDuration,
        due_at: taskDuration === 'custom' ? buildClosestTokyoDeadline(taskDeadlineHour, taskDeadlineMinute) : null,
      })
      setTaskSuccess('業務を依頼しました。社員の画面へ即時通知されます。')
      setTaskTitle('')
      setTaskNote('')
    } catch (error) {
      setTaskError(
        axios.isAxiosError(error)
          ? error.response?.data?.message ?? '業務の依頼に失敗しました。'
          : 'サーバーとの通信に失敗しました。',
      )
    } finally {
      setSubmittingTask(false)
    }
  }

  const resetPassword = () => {
    if (resettingPassword || !employee.user_id) return
    setResetError(''); setResetSuccess(''); setTemporaryPassword('')
    resetRejection.current = null
    if (!requiresMfa) { setResetError('この操作にはMFA登録と認証済みセッションが必要です。'); return }
    setResettingPassword(true); setResetStepUp(true)
  }

  const copyTextWithFeedback = async (value: string, setCopied: (state: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const copyTemporaryPassword = async () => {
    if (!temporaryPassword) return
    try {
      await navigator.clipboard.writeText(temporaryPassword)
      setCopiedTempPassword(true)
      setResetSuccess('仮パスワードをクリップボードにコピーしました。')
      window.setTimeout(() => setCopiedTempPassword(false), 1800)
    } catch {
      setResetError('コピーに失敗しました。文字列を選択してコピーしてください。')
    }
  }

  const deleteEmployee = async () => {
    if (deletingEmployee || !canDeleteEmployee) return

    try {
      setDeletingEmployee(true)
      setDeleteError('')
      await api.delete(`/employees/${employee.id}`)
      onDeleted()
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      const messages: Record<number, string> = {
        401: 'ログインし直してから再試行してください。',
        403: 'この社員を削除する権限がありません。',
        404: '社員が見つかりません。一覧を更新してください。',
        422: '管理者アカウントを保護するため、この社員を削除できません。',
      }
      setDeleteError(messages[status ?? 0] ?? '社員を削除できませんでした。時間をおいて再試行してください。')
    } finally {
      setDeletingEmployee(false)
    }
  }

  const employmentLabel = employmentTypeLabels[employee.employment_type ?? ''] ?? '未登録'
  const orgSummaryParts = [
    employee.office?.name ?? '所属未登録',
    employee.department?.name,
    employee.position_title ?? '役職未登録',
  ].filter(Boolean)

  return <>
    <ModalShell
      isOpen
      onClose={closeEmployeeDialog}
      title={employee.full_name}
      customContent
      overlayClassName="organization-modal-backdrop flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px] sm:p-6"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="organization-employee-dialog-title"
        className="organization-modal-panel flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[640px] flex-col overflow-hidden rounded-xl border border-[var(--tm-border-strong)] bg-[var(--tm-surface)] text-[var(--tm-text-primary)] shadow-[0_20px_48px_rgba(15,23,42,0.22)] sm:max-h-[calc(100dvh-3rem)]"
      >
        {/* Executive Identity Header */}
        <header className="organization-dialog-header flex items-start justify-between gap-3 border-b border-[var(--tm-border)] bg-[var(--tm-surface)] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-3.5">
            <UserAvatar
              name={employee.full_name}
              stableKey={employee.id}
              imageSrc={getEmployeeAvatarImageUrl(employee.avatar_path)}
              imageAlt={`${employee.full_name}のプロフィール画像`}
              size="lg"
              status={employee.work_status}
            />
            <div className="min-w-0 flex-1">
              <div className="organization-dialog-title-line flex flex-wrap items-center gap-2">
                <h2
                  id="organization-employee-dialog-title"
                  className="truncate text-[16px] font-bold tracking-[-0.015em] text-[var(--tm-text-primary)]"
                >
                  {employee.full_name}
                </h2>
                <button
                  type="button"
                  onClick={() => void copyTextWithFeedback(employee.employee_code, setCopiedCode)}
                  title="社員コードをコピー"
                  aria-label={`社員コード ${employee.employee_code} をコピー`}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--tm-text-secondary)] transition hover:border-[var(--tm-primary)] hover:text-[var(--tm-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tm-border-focus)]"
                >
                  <span>{employee.employee_code}</span>
                  {copiedCode ? <Check size={11} className="text-[var(--tm-success)]" /> : <Copy size={11} className="opacity-70" />}
                </button>
              </div>

              <p className="mt-1 truncate text-xs text-[var(--tm-text-secondary)]">
                {orgSummaryParts.join(' · ')}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${status.badge}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                  <span>{status.label}</span>
                  {employee.attendance?.clock_in && (
                    <span className="font-mono text-[10px] font-medium opacity-80">
                      · {formatTime(employee.attendance.clock_in)}入室
                    </span>
                  )}
                </span>
                <EmployeeRoleBadge employee={employee} mainRolesEnabled={mainRolesEnabled} />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            data-modal-autofocus="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--tm-text-muted)] transition hover:bg-[var(--tm-surface-hover)] hover:text-[var(--tm-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tm-border-focus)]"
          >
            <X size={16} />
          </button>
        </header>

        {/* Tab Navigation */}
        <nav
          role="tablist"
          aria-label="社員詳細"
          className="organization-dialog-tabs flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--tm-border)] bg-[var(--tm-surface-elevated)]/65 px-4 sm:px-5"
        >
          <TabButton
            icon={<UserRound size={13} />}
            label="基本情報"
            isActive={activeTab === 'profile'}
            onClick={() => setActiveTab('profile')}
          />
          <TabButton
            icon={<ShieldCheck size={13} />}
            label={mainRolesEnabled ? 'ロール設定' : '権限設定'}
            isActive={activeTab === 'roles'}
            onClick={() => setActiveTab('roles')}
          />
          {canAssignTasks && (
            <TabButton
              icon={<BriefcaseBusiness size={13} />}
              label="業務依頼"
              isActive={activeTab === 'task'}
              onClick={() => setActiveTab('task')}
            />
          )}
          {hasAccountActions && (
            <TabButton
              icon={<KeyRound size={13} />}
              label="アカウント管理"
              isActive={activeTab === 'account'}
              onClick={() => setActiveTab('account')}
            />
          )}
        </nav>

        {/* Body Content */}
        <div className="organization-modal-scroll flex-1 overflow-y-auto bg-[var(--tm-bg)]/55 p-4 sm:p-5">
          {/* TAB 1: Profile & Employment */}
          {activeTab === 'profile' && (
            <div className="space-y-3.5">
              {/* Compact Live Attendance Context Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[11px] font-semibold text-[var(--tm-text-muted)]">本日の勤務状況</span>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${status.badge}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                    <span>{status.label}</span>
                  </span>
                  {employee.attendance?.clock_in && (
                    <span className="font-mono text-[11px] text-[var(--tm-text-secondary)]">
                      {formatTime(employee.attendance.clock_in)} 入室
                    </span>
                  )}
                </div>

                {employee.attendance?.outside_destination ? (
                  <div className="flex items-center gap-1.5 text-xs text-[var(--tm-text-secondary)]">
                    <MapPin size={12} className="shrink-0 text-[var(--tm-info)]" />
                    <span className="text-[11px] text-[var(--tm-text-muted)]">外出先:</span>
                    <span className="font-semibold text-[var(--tm-text-primary)]">
                      {employee.attendance.outside_destination}
                    </span>
                  </div>
                ) : employee.attendance?.current_task ? (
                  <div className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--tm-text-secondary)]">
                    <span className="text-[11px] text-[var(--tm-text-muted)]">現在の業務:</span>
                    <span className="max-w-[220px] truncate font-medium text-[var(--tm-text-primary)]">
                      {employee.attendance.current_task.task_description}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Unified Hairline Dossier Grid */}
              <div className="overflow-hidden rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] divide-y divide-[var(--tm-border)]">
                <div className="grid divide-y divide-[var(--tm-border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  <DetailItem label="社員氏名（カナ）" value={employee.full_name_kana || '未登録'} />
                  <DetailItem label="社員コード" value={employee.employee_code} mono />
                </div>

                <div className="grid divide-y divide-[var(--tm-border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  <DetailItem label="所属事務所" value={employee.office?.name || '未登録'} />
                  <DetailItem label="所属部署" value={employee.department?.name || '未登録'} />
                </div>

                <div className="grid divide-y divide-[var(--tm-border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  <DetailItem label="役職" value={employee.position_title || '未登録'} />
                  <DetailItem label="入社日" value={formatDate(employee.hire_date)} mono />
                </div>

                {/* Email & (Optional Readonly Employment Type) */}
                <div className={!canUpdateEmployment ? 'grid divide-y divide-[var(--tm-border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0' : ''}>
                  <div className="px-3.5 py-2.5">
                    <span className="flex items-center gap-1 text-[10.5px] font-medium text-[var(--tm-text-muted)]">
                      <Mail size={11} className="opacity-75" />
                      <span>業務用メールアドレス</span>
                    </span>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className={`min-w-0 truncate font-mono text-xs ${employee.work_email ? 'font-medium text-[var(--tm-text-primary)]' : 'text-[var(--tm-text-dim)]'}`}>
                        {employee.work_email
                          ? showEmail
                            ? employee.work_email
                            : maskEmail(employee.work_email)
                          : '未登録'}
                      </p>
                      {employee.work_email && (
                        <div className="flex shrink-0 items-center gap-1">
                          {showEmail && (
                            <button
                              type="button"
                              onClick={() => void copyTextWithFeedback(employee.work_email ?? '', setCopiedEmail)}
                              title="メールアドレスをコピー"
                              aria-label="メールアドレスをコピー"
                              className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] px-1.5 text-[10.5px] font-medium text-[var(--tm-text-secondary)] transition hover:border-[var(--tm-border-strong)] hover:text-[var(--tm-text-primary)]"
                            >
                              {copiedEmail ? <Check size={11} className="text-[var(--tm-success)]" /> : <Copy size={11} />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowEmail((c) => !c)}
                            className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-[var(--tm-primary)] transition hover:bg-[var(--tm-primary-muted)]"
                          >
                            {showEmail ? <EyeOff size={12} /> : <Eye size={12} />}
                            <span>{showEmail ? '隠す' : '表示'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {!canUpdateEmployment && (
                    <DetailItem label="雇用区分" value={employmentLabel} />
                  )}
                </div>
              </div>

              {/* Employment Type Editor (if permitted) */}
              {canUpdateEmployment && (
                <section className="rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--tm-text-primary)]">雇用区分の設定</h4>
                      <p className="mt-0.5 text-[11px] text-[var(--tm-text-muted)]">契約形態・勤務体系の区分を更新します</p>
                    </div>
                    <span className="rounded-full border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tm-text-primary)]">
                      {employmentLabel}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] p-1 sm:grid-cols-4">
                    {employmentTypeOptions.map(([key, label]) => {
                      const active = employmentType === key
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setEmploymentType(key)}
                          className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition ${
                            active
                              ? 'bg-[var(--tm-surface)] font-semibold text-[var(--tm-primary)] shadow-xs ring-1 ring-[var(--tm-primary)]/35'
                              : 'text-[var(--tm-text-secondary)] hover:bg-[var(--tm-surface-hover)] hover:text-[var(--tm-text-primary)]'
                          }`}
                        >
                          {active && <Check size={12} strokeWidth={2.5} />}
                          <span>{label}</span>
                        </button>
                      )
                    })}
                  </div>

                  {employmentError && (
                    <p role="alert" className="mt-2.5 rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs text-[var(--tm-danger)]">
                      {employmentError}
                    </p>
                  )}
                  {employmentSuccess && (
                    <p role="status" className="mt-2.5 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                      {employmentSuccess}
                    </p>
                  )}

                  {employmentType !== employee.employment_type && (
                    <div className="mt-3 flex items-center justify-between border-t border-[var(--tm-border)] pt-3">
                      <span className="text-[11px] text-[var(--tm-text-muted)]">
                        未保存の変更：{employmentLabel} → <strong className="text-[var(--tm-text-primary)]">{employmentTypeLabels[employmentType] ?? employmentType}</strong>
                      </span>
                      <button
                        type="button"
                        disabled={savingEmployment}
                        onClick={() => void saveEmployment()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--tm-primary)] px-3.5 text-xs font-semibold text-white transition hover:bg-[var(--tm-primary-hover)] disabled:opacity-50"
                      >
                        {savingEmployment ? <ButtonSpinner size={12} /> : <Check size={13} />}
                        <span>雇用区分を保存</span>
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* TAB 2: Roles & Permissions */}
          {activeTab === 'roles' && (
            <div className="space-y-3.5">
              {/* Current Role Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] px-3.5 py-3">
                <div className="min-w-0">
                  <span className="text-[10.5px] font-semibold text-[var(--tm-text-muted)]">
                    {mainRolesEnabled ? '現在の主ロール' : '現在のシステム権限'}
                  </span>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <EmployeeRoleBadge employee={employee} mainRolesEnabled={mainRolesEnabled} />
                    {mainRolesEnabled && !currentMainRole && employee.roles.length > 0 && (
                      <span className="text-[11px] text-[var(--tm-text-secondary)]">
                        現在の権限 · {employee.roles.map(role => role.display_name).join(' / ')}
                      </span>
                    )}
                  </div>
                </div>
                {mainRolesEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] px-2 py-1 text-[10.5px] font-medium text-[var(--tm-text-secondary)]">
                    <Lock size={11} />
                    <span>変更には追加認証が必要</span>
                  </span>
                )}
              </div>

              {roleTargetBlock && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <span>{roleTargetBlock}</span>
                </div>
              )}

              {mainRolesEnabled ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--tm-text-primary)]">主ロールを選択</h3>
                      <p className="mt-0.5 text-[11px] text-[var(--tm-text-muted)]">
                        職責に合う主ロールを1つ選択してください。
                      </p>
                    </div>
                  </div>

                  {!canManageRoles && !roleTargetBlock && (
                    <p className="rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] px-3.5 py-2.5 text-xs text-[var(--tm-text-secondary)]">
                      このアカウントではロールを変更できません。
                    </p>
                  )}

                  <div
                    role="radiogroup"
                    aria-label="主ロールを選択"
                    className="overflow-hidden rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] divide-y divide-[var(--tm-border)]"
                  >
                    {availableRoles.map((role) => {
                      const isSelected = roleIds[0] === role.id
                      const isCurrent = currentMainRole?.id === role.id
                      const isProtected = role.name === 'admin'
                      const isDisabled = !canManageRoles || !canEditRoles || !!roleStepUp || !role.assignable

                      return (
                        <button
                          key={role.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          disabled={isDisabled}
                          onClick={() => !isDisabled && toggleRole(role.id)}
                          className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition ${
                            isSelected
                              ? 'bg-[var(--tm-primary-muted)]/80'
                              : 'hover:bg-[var(--tm-surface-hover)]'
                          } disabled:cursor-not-allowed disabled:opacity-55`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                              isSelected
                                ? 'border-[var(--tm-primary)] bg-[var(--tm-primary)] text-white'
                                : 'border-[var(--tm-border-strong)] bg-[var(--tm-surface)]'
                            }`}
                          >
                            {isSelected && <Check size={10} strokeWidth={3} />}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-[var(--tm-text-primary)]">
                                {role.display_name}
                              </span>
                              <span className="font-mono text-[10px] uppercase text-[var(--tm-text-muted)]">
                                {role.name}
                              </span>
                              {isCurrent && (
                                <span className="rounded-full border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--tm-text-secondary)]">
                                  現在
                                </span>
                              )}
                              {isProtected && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--tm-danger)]">
                                  <Lock size={9} />
                                  <span>保護対象</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--tm-text-primary)]">システムアクセス権限（ロール）</h3>
                    <p className="mt-0.5 text-[11px] text-[var(--tm-text-muted)]">
                      職責に応じた最小限の権限レベルを選択してください。
                    </p>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="システムアクセス権限"
                    className="overflow-hidden rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] divide-y divide-[var(--tm-border)]"
                  >
                    {availableRoles.map((role) => {
                      const levelKey = role.name as keyof typeof accessLevelGuide
                      const guide = accessLevelGuide[levelKey]
                      const visual = rolePresentation[levelKey as keyof typeof rolePresentation]
                      const Icon = visual?.icon ?? ShieldCheck
                      const isChecked = roleIds.includes(role.id)
                      const isDisabled = !canManageRoles || !canEditRoles

                      return (
                        <button
                          key={role.id}
                          type="button"
                          role="radio"
                          aria-checked={isChecked}
                          disabled={isDisabled}
                          onClick={() => !isDisabled && toggleRole(role.id)}
                          className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition ${
                            isChecked
                              ? 'bg-[var(--tm-primary-muted)]/75'
                              : 'hover:bg-[var(--tm-surface-hover)]'
                          } disabled:cursor-not-allowed disabled:opacity-65`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                              isChecked
                                ? visual?.checkClass ?? 'border-[var(--tm-primary)] bg-[var(--tm-primary)] text-white'
                                : 'border-[var(--tm-border-strong)] bg-[var(--tm-surface)]'
                            }`}
                          >
                            {isChecked && <Check size={10} strokeWidth={3} />}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`flex h-5 w-5 items-center justify-center rounded-md ${visual?.iconClass ?? 'bg-[var(--tm-surface-elevated)] text-[var(--tm-text-secondary)]'}`}>
                                <Icon size={12} />
                              </span>
                              <span className="text-xs font-semibold text-[var(--tm-text-primary)]">
                                {guide?.title ?? role.display_name}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--tm-text-muted)]">
                                {visual?.caption ?? role.name}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[var(--tm-text-secondary)]">
                              {guide?.description ?? '業務権限'}
                            </p>
                            {guide?.capabilities && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {guide.capabilities.map((cap) => (
                                  <span
                                    key={cap}
                                    className="rounded border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--tm-text-secondary)]"
                                  >
                                    {cap}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {rolesError && (
                <p role="alert" className="rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-[var(--tm-danger)]">
                  {rolesError}
                </p>
              )}
              {rolesSuccess && (
                <p role="status" className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                  {rolesSuccess}
                </p>
              )}

              {canManageRoles && canEditRoles && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={!canSaveRoles}
                    onClick={() => void saveRoles()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--tm-primary)] px-4 text-xs font-semibold text-white transition hover:bg-[var(--tm-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {savingRoles ? <ButtonSpinner size={14} /> : <Check size={14} />}
                    <span>{savingRoles ? '保存中…' : mainRolesEnabled ? '認証してロールを保存' : '権限設定を保存'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Assign Task */}
          {activeTab === 'task' && canAssignTasks && (
            <div className="space-y-3.5">
              {!isEmployeeOnline ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">現在オフラインのため業務を依頼できません</p>
                    <p className="mt-0.5 opacity-90">社員の入室（勤務開始）後に再度お試しください。</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] p-4">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--tm-text-primary)]">業務（クエスト）の依頼</h3>
                    <p className="mt-0.5 text-[11px] text-[var(--tm-text-muted)]">
                      勤務中の社員に新しい業務を即時通知で割り当てます。
                    </p>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--tm-text-secondary)]">
                      業務タイトル <span className="text-[var(--tm-danger)]">*</span>
                    </span>
                    <input
                      type="text"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder="例：A社様契約書の修正案作成"
                      className="h-9 w-full rounded-lg border border-[var(--tm-border)] bg-[var(--tm-control)] px-3 text-xs text-[var(--tm-text-primary)] outline-none transition placeholder:text-[var(--tm-text-dim)] focus:border-[var(--tm-primary)] focus:ring-2 focus:ring-[var(--tm-primary)]/15"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--tm-text-secondary)]">
                      業務詳細・指示事項
                    </span>
                    <textarea
                      value={taskNote}
                      onChange={(e) => setTaskNote(e.target.value)}
                      rows={3}
                      placeholder="例：修正点を赤字でマークし、完了後に報告をお願いします。"
                      className="w-full rounded-lg border border-[var(--tm-border)] bg-[var(--tm-control)] px-3 py-2 text-xs text-[var(--tm-text-primary)] outline-none transition placeholder:text-[var(--tm-text-dim)] focus:border-[var(--tm-primary)] focus:ring-2 focus:ring-[var(--tm-primary)]/15"
                    />
                  </label>

                  {/* Task Duration Presets */}
                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-[var(--tm-text-secondary)]">
                      想定作業時間
                    </span>
                    <div className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] p-1">
                      {([30, 60, 120] as const).map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setTaskDuration(mins)}
                          className={`h-8 rounded-md px-2 text-xs font-medium transition ${
                            taskDuration === mins
                              ? 'bg-[var(--tm-surface)] font-semibold text-[var(--tm-primary)] shadow-xs ring-1 ring-[var(--tm-primary)]/35'
                              : 'text-[var(--tm-text-secondary)] hover:bg-[var(--tm-surface-hover)] hover:text-[var(--tm-text-primary)]'
                          }`}
                        >
                          {formatTaskDuration(mins)}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setTaskDuration('custom')}
                        className={`h-8 rounded-md px-2 text-xs font-medium transition ${
                          taskDuration === 'custom'
                            ? 'bg-[var(--tm-surface)] font-semibold text-[var(--tm-primary)] shadow-xs ring-1 ring-[var(--tm-primary)]/35'
                            : 'text-[var(--tm-text-secondary)] hover:bg-[var(--tm-surface-hover)] hover:text-[var(--tm-text-primary)]'
                        }`}
                      >
                        時刻指定
                      </button>
                    </div>

                    {taskDuration === 'custom' && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <Clock3 size={13} className="text-[var(--tm-text-muted)]" />
                        <select
                          value={taskDeadlineHour}
                          onChange={(e) => setTaskDeadlineHour(e.target.value)}
                          className="h-8 rounded-md border border-[var(--tm-border)] bg-[var(--tm-control)] px-2 font-mono text-xs font-medium text-[var(--tm-text-primary)]"
                        >
                          <option value="">時</option>
                          {taskHours.map((h) => (
                            <option key={h} value={String(h).padStart(2, '0')}>{String(h).padStart(2, '0')}</option>
                          ))}
                        </select>
                        <span className="font-mono text-xs text-[var(--tm-text-muted)]">:</span>
                        <select
                          value={taskDeadlineMinute}
                          onChange={(e) => setTaskDeadlineMinute(e.target.value)}
                          className="h-8 rounded-md border border-[var(--tm-border)] bg-[var(--tm-control)] px-2 font-mono text-xs font-medium text-[var(--tm-text-primary)]"
                        >
                          <option value="">分</option>
                          {taskMinutes.map((m) => (
                            <option key={m} value={String(m).padStart(2, '0')}>{String(m).padStart(2, '0')}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {taskError && (
                    <p role="alert" className="rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-[var(--tm-danger)]">
                      {taskError}
                    </p>
                  )}
                  {taskSuccess && (
                    <p role="status" className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                      {taskSuccess}
                    </p>
                  )}

                  <div className="flex justify-end border-t border-[var(--tm-border)] pt-3">
                    <button
                      type="button"
                      disabled={submittingTask || !taskTitle.trim()}
                      onClick={() => void handleAssignTask()}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--tm-primary)] px-4 text-xs font-semibold text-white transition hover:bg-[var(--tm-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {submittingTask ? <ButtonSpinner size={14} /> : <Play size={13} />}
                      <span>{submittingTask ? '送信中…' : '業務を依頼する'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Account & Security */}
          {activeTab === 'account' && hasAccountActions && (
            <div className="space-y-3.5">
              {canIssueActivationInvite && employee.user_id && (
                <EmployeeActivationInvite employeeId={employee.id} userId={employee.user_id} />
              )}

              {canResetPassword && employee.user_id && (
                <section className="rounded-lg border border-[var(--tm-border)] bg-[var(--tm-surface)] p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-300">
                      <KeyRound size={15} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-xs font-semibold text-[var(--tm-text-primary)]">
                        ログインアカウントのパスワード再設定
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--tm-text-secondary)]">
                        仮パスワードを発行すると本人の現在のセッションは終了し、次回ログイン時にパスワード変更が必須となります。二段階認証は保持され、設定済みの場合は本人の認証コードも必要です。
                      </p>

                      <div className="mt-3">
                        <button
                          type="button"
                          disabled={resettingPassword}
                          onClick={() => void resetPassword()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/15 disabled:opacity-50 dark:text-amber-200"
                        >
                          <KeyRound size={13} />
                          <span>{resettingPassword ? '発行中...' : '仮パスワードを生成'}</span>
                        </button>
                      </div>

                      {temporaryPassword && (
                        <div className="mt-3 rounded-lg border border-amber-500/30 bg-[var(--tm-surface-elevated)] p-3">
                          <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                            発行された仮パスワード（閉じると再表示されません）
                          </span>
                          <div className="mt-1.5 flex items-center gap-2">
                            <code className="min-w-0 flex-1 rounded-md border border-[var(--tm-border)] bg-[var(--tm-surface)] px-2.5 py-1.5 font-mono text-sm font-bold text-[var(--tm-text-primary)] select-all">
                              {temporaryPassword}
                            </code>
                            <button
                              type="button"
                              onClick={() => void copyTemporaryPassword()}
                              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[var(--tm-border)] bg-[var(--tm-surface)] px-2.5 text-xs font-medium text-[var(--tm-text-primary)] transition hover:bg-[var(--tm-surface-hover)]"
                            >
                              {copiedTempPassword ? <Check size={13} className="text-[var(--tm-success)]" /> : <Copy size={13} />}
                              <span>{copiedTempPassword ? 'コピー済み' : 'コピー'}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {resetError && (
                        <p role="alert" className="mt-2.5 text-xs text-[var(--tm-danger)]">{resetError}</p>
                      )}
                      {resetSuccess && (
                        <p role="status" className="mt-2.5 text-xs text-emerald-700 dark:text-emerald-300">{resetSuccess}</p>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {canDeleteEmployee && (
                <section className="rounded-lg border border-rose-500/30 bg-rose-500/[0.03] p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/25 bg-rose-500/10 text-[var(--tm-danger)]">
                      <Trash2 size={15} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-xs font-semibold text-[var(--tm-danger)]">社員の削除</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--tm-text-secondary)]">
                        {employee.user_id && 'ログインを無効化し、'}社員を一覧から削除します。過去の業務履歴は保持されます。
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError('')
                          setShowDeleteConfirmation(true)
                        }}
                        className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/35 bg-[var(--tm-surface)] px-3 text-xs font-semibold text-[var(--tm-danger)] transition hover:bg-rose-500/10"
                      >
                        <Trash2 size={13} />
                        <span>社員を削除</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between border-t border-[var(--tm-border)] bg-[var(--tm-surface)] px-4 py-3 sm:px-5">
          <span className="font-mono text-[11px] text-[var(--tm-text-dim)]">
            {employee.employee_code}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[var(--tm-border-strong)] bg-[var(--tm-surface)] px-4 text-xs font-medium text-[var(--tm-text-primary)] transition hover:bg-[var(--tm-surface-hover)]"
          >
            閉じる
          </button>
        </footer>
      </div>

      {showDeleteConfirmation && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-[2px]"
          onClick={closeEmployeeDialog}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-employee-title"
            aria-describedby="delete-employee-description"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-rose-500/30 bg-[var(--tm-surface)] p-5 shadow-2xl"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-rose-500/25 bg-rose-500/10 text-[var(--tm-danger)]">
              <Trash2 size={18} />
            </span>
            <h2 id="delete-employee-title" className="mt-3.5 text-base font-semibold text-[var(--tm-text-primary)]">
              社員を削除しますか？
            </h2>
            <p id="delete-employee-description" className="mt-1.5 text-xs leading-6 text-[var(--tm-text-secondary)]">
              「<strong className="text-[var(--tm-text-primary)]">{employee.full_name}</strong>」を社員一覧から削除します。
              {employee.user_id && ' ログインは無効になり、現在のセッションはすべて終了します。'}
              過去の業務履歴は保持されます。
            </p>

            {deleteError && (
              <p role="alert" className="mt-3 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2.5 text-xs text-[var(--tm-danger)]">
                {deleteError}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                disabled={deletingEmployee}
                onClick={() => {
                  setShowDeleteConfirmation(false)
                  setDeleteError('')
                }}
                className="h-9 rounded-lg border border-[var(--tm-border-strong)] bg-[var(--tm-surface)] px-4 text-xs font-medium text-[var(--tm-text-primary)] transition hover:bg-[var(--tm-surface-hover)] disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={deletingEmployee}
                onClick={() => void deleteEmployee()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingEmployee ? <ButtonSpinner size={14} /> : <Trash2 size={14} />}
                <span>{deletingEmployee ? '削除中…' : '削除を確定'}</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </ModalShell>
    {resetStepUp && employee.user_id && <StepUpDialog
      language="ja"
      operation={{ action: 'employee.reset_password', scope: { user_id: employee.user_id, employee_id: employee.id } }}
      description="本人へ安全に引き渡す仮パスワードを発行します。有効期間は15分です。本人のセッションは無効になり、二段階認証は保持されます。"
      mutate={async () => {
        let response
        try {
          response = await api.put<unknown>(`/employees/${employee.id}/password-reset`, undefined, { timeout: 30_000 })
        } catch (error) {
          resetRejection.current = employeePasswordResetRejection(error)
          throw error
        }
        if (response.status !== 200 || !record(response.data) || typeof response.data.temporary_password !== 'string'
          || typeof response.data.expires_at !== 'string' || typeof response.data.message !== 'string') throw new AuthFailure()
        return response.data
      }}
      onComplete={result => {
        const handover = result as { temporary_password: string; message: string }
        setTemporaryPassword(handover.temporary_password); setResetSuccess(handover.message)
        setResetStepUp(false); setResettingPassword(false)
      }}
      onCancel={() => { setResetStepUp(false); setResettingPassword(false) }}
      onMutationError={message => {
        setResetStepUp(false); setResettingPassword(false)
        setResetError(resetRejection.current ?? message); resetRejection.current = null
      }}
    />}
    {roleStepUp && <StepUpDialog
      language="ja"
      operation={{ action: 'role.assign', scope: { user_id: roleStepUp.userId, role_id: roleStepUp.roleId } }}
      description={`${employee.full_name} さんのロールを「${availableRoles.find(role => role.id === roleStepUp.roleId)?.display_name ?? '選択したロール'}」に変更します。`}
      mutate={async () => {
        const response = await api.put<unknown>(`/employees/${employee.id}/roles`, { role_ids: [roleStepUp.roleId] }, { timeout: 30_000 })
        if (response.status !== 200 || !record(response.data) || !Array.isArray(response.data.roles)) throw new AuthFailure()
        return response.data
      }}
      onComplete={result => {
        onRolesUpdated((result as { roles: RoleOption[] }).roles)
        setRoleStepUp(null); setRolesSuccess('アクセス権限を正常に更新しました。')
      }}
      onCancel={() => setRoleStepUp(null)}
      onMutationError={message => { setRoleStepUp(null); setRolesError(message) }}
    />}
  </>
}

function TabButton({
  icon,
  label,
  isActive,
  onClick,
}: {
  icon?: React.ReactNode
  label: string
  isActive: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={onClick}
      className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tm-border-focus)] ${
        isActive
          ? 'border-[var(--tm-primary)] font-semibold text-[var(--tm-text-primary)]'
          : 'border-transparent font-medium text-[var(--tm-text-muted)] hover:text-[var(--tm-text-primary)]'
      }`}
    >
      {icon && <span className={isActive ? 'text-[var(--tm-primary)]' : 'opacity-75'}>{icon}</span>}
      <span>{label}</span>
    </button>
  )
}

function DetailItem({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  const isEmpty = value === '未登録'
  return (
    <div className="px-3.5 py-2.5">
      <span className="block text-[10.5px] font-medium text-[var(--tm-text-muted)]">{label}</span>
      <p
        className={`mt-0.5 truncate text-xs ${mono ? 'font-mono tabular-nums' : ''} ${
          isEmpty ? 'font-normal text-[var(--tm-text-dim)]' : 'font-semibold text-[var(--tm-text-primary)]'
        }`}
        title={value}
      >
        {value}
      </p>
    </div>
  )
}

/* ========================================================================= */
/* Create Employee Modal                                                     */
/* ========================================================================= */

function CreateEmployeeModal({
  offices,
  onClose,
  onCreated,
}: {
  offices: Array<NonNullable<OrganizationEmployee['office']>>
  onClose: () => void
  onCreated: () => void
}) {
  useOrganizationDialog(onClose)

  const [fullName, setFullName] = useState('')
  const [fullNameKana, setFullNameKana] = useState('')
  const [officeId, setOfficeId] = useState(() => String(offices[0]?.id ?? ''))
  const [positionTitle, setPositionTitle] = useState('')
  const [workEmail, setWorkEmail] = useState('')
  const [gender, setGender] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (saving) return

    setSaving(true)
    setError('')

    try {
      await api.post('/employees', {
        full_name: fullName.trim(),
        full_name_kana: fullNameKana.trim() || null,
        office_id: Number(officeId),
        position_title: positionTitle.trim() || null,
        work_email: workEmail.trim() || null,
        gender: gender || null,
        hire_date: new Date().toISOString().slice(0, 10),
      })
      onCreated()
    } catch (requestError) {
      const responseError = axios.isAxiosError(requestError)
        ? (requestError.response?.data?.errors as Record<string, string[]> | undefined)
        : undefined
      setError(
        responseError
          ? Object.values(responseError).flat()[0]
          : '社員の登録に失敗しました。',
      )
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white'

  return createPortal(
    <div
      className="organization-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="organization-create-dialog-title"
        onClick={(e) => e.stopPropagation()}
        className="organization-modal-panel flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="organization-dialog-header flex items-start justify-between border-b border-slate-100 p-4 dark:border-slate-800 sm:p-5">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              <Building2 size={13} />
              <span>社員台帳</span>
            </div>
            <h2 id="organization-create-dialog-title" className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
              新規社員の登録
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              基本プロフィールとログインアカウントを同時に作成します。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            autoFocus
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </header>

        <form onSubmit={submit} className="organization-modal-scroll min-h-0 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700 dark:border-rose-900/30 dark:bg-rose-950/20 dark:text-rose-300">
              {error}
            </div>
          )}

          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            社員コードは登録時に自動発行されます。新規アカウントは有効化待ちです。共通の初期パスワードはありません。本人が招待コードでパスワードを設定します。招待の発行・引渡しは承認済み手順が必要です。
          </p>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              氏名 <span className="text-rose-500">*</span>
            </span>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="例：山田 太郎"
              className={inputClass}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                フリガナ
              </span>
              <input
                value={fullNameKana}
                onChange={(e) => setFullNameKana(e.target.value)}
                placeholder="例：ヤマダ タロウ"
                className={inputClass}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                所属事務所 <span className="text-rose-500">*</span>
              </span>
              <select
                required
                value={officeId}
                onChange={(e) => setOfficeId(e.target.value)}
                className={inputClass}
              >
                <option value="" disabled>事務所を選択</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                役職
              </span>
              <input
                value={positionTitle}
                onChange={(e) => setPositionTitle(e.target.value)}
                placeholder="例：弁護士、行政書士、事務員"
                className={inputClass}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                性別
              </span>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className={inputClass}
              >
                <option value="">選択しない</option>
                <option value="male">男性</option>
                <option value="female">女性</option>
                <option value="other">その他</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              業務用メールアドレス <span className="text-rose-500">*</span>
            </span>
            <input
              type="email"
              required
              value={workEmail}
              onChange={(e) => setWorkEmail(e.target.value)}
              placeholder="name@themis.local"
              className={inputClass}
            />
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={saving || offices.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-700 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              {saving ? <ButtonSpinner size={14} /> : <Plus size={14} />}
              <span>{saving ? '登録中…' : '社員を登録'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body,
  )
}
