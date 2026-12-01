import { useNavigate } from 'react-router-dom'
import { FolderSync, LockKeyhole } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { Button, EmptyState, PageHeader } from '../../components/ui'

export default function CaseManagementPaused() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const canUseDrive = user?.permission_names.includes('case.view') ?? false
  return <div className="p-4 sm:p-6">
    <PageHeader title="案件管理" description="旧案件管理" />
    <div className="mt-5" role="status">
      <EmptyState title="案件管理は一時停止中です" icon={<LockKeyhole size={22} aria-hidden="true"/>}
        description="現在、旧案件管理画面の利用を一時停止しています。再開まで「デモ：案件管理 v2」をご利用ください。"
        action={canUseDrive
          ? <Button icon={<FolderSync size={16}/>} onClick={() => navigate('/drive-workspace-v2')}>デモ：案件管理 v2を開く</Button>
          : <Button variant="outline" onClick={() => navigate('/')}>社員ルームへ戻る</Button>} />
    </div>
  </div>
}
