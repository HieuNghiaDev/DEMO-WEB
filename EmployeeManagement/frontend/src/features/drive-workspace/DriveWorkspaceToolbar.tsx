import { ChevronDown, FolderPlus, Plus, Search, Trash2, Upload, X } from 'lucide-react'
import { Button } from '../../components/ui'
import type { DriveAction, DriveCaseType } from './api'
import type { DriveKindFilter } from './listPagination'

export default function DriveWorkspaceToolbar({
  search,
  query,
  onSearch,
  onSubmit,
  onClear,
  casePrefix,
  onCasePrefix,
  isAtRoot,
  caseTypes,
  kind,
  onKind,
  counts,
  ready,
  trashed,
  onTrash,
  canAdd,
  onCreate,
}: {
  search: string
  query: string
  onSearch: (value: string) => void
  onSubmit: () => void
  onClear: () => void
  casePrefix: string
  onCasePrefix: (value: string) => void
  isAtRoot: boolean
  caseTypes: DriveCaseType[]
  kind: DriveKindFilter
  onKind: (kind: DriveKindFilter) => void
  counts: { total: number; folders: number; files: number }
  ready: boolean
  trashed: boolean
  onTrash: (value: boolean) => void
  canAdd: boolean
  onCreate: (action: DriveAction) => void
}) {
  return (
    <div className="drive-v2-toolbar">
      <div className="drive-v2-toolbar-top">
        <form
          className="drive-v2-search-form"
          onSubmit={event => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <label className="drive-v2-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              aria-label="このフォルダー内の名前を検索"
              placeholder="フォルダー名・ファイル名・顧客コードで検索…"
              value={search}
              onChange={event => onSearch(event.target.value)}
            />
            {search && (
              <button
                type="button"
                className="drive-v2-search-clear"
                aria-label="検索入力をクリア"
                onClick={onClear}
              >
                <X size={13} />
              </button>
            )}
          </label>
          <Button variant="outline" type="submit" size="sm" className="drive-v2-search-submit">
            検索
          </Button>
          {query && (
            <Button variant="ghost" size="sm" onClick={onClear}>
              解除
            </Button>
          )}
        </form>

        {!trashed && ready && canAdd && (
          <div className="drive-v2-create-actions" role="group" aria-label="項目を追加">
            <Button
              variant="outline"
              size="sm"
              icon={<FolderPlus size={15} />}
              onClick={() => onCreate('create_folder')}
            >
              フォルダー
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={<Upload size={15} />}
              onClick={() => onCreate('upload')}
            >
              アップロード
            </Button>
            {isAtRoot && (
              <Button
                variant="primary"
                size="sm"
                className="drive-v2-add-customer"
                icon={<Plus size={16} />}
                onClick={() => onCreate('create_client')}
              >
                顧客を追加
              </Button>
            )}
          </div>
        )}
      </div>

      <div className={`drive-v2-toolbar-filters ${isAtRoot ? 'has-category' : ''}`}>
        {isAtRoot && (
          <label className={`drive-v2-category-filter ${casePrefix ? 'is-filtered' : ''}`}>
            <span className="drive-v2-category-prefix">種別</span>
            <select
              value={casePrefix}
              onChange={event => onCasePrefix(event.target.value)}
              aria-label="案件種別で絞り込み"
            >
              <option value="">すべての種別</option>
              {caseTypes.map(type => (
                <option key={type.prefix} value={type.prefix}>
                  {type.prefix}・{type.name}
                </option>
              ))}
              <option value="unclassified">未分類</option>
            </select>
            <ChevronDown size={13} className="drive-v2-category-chevron" aria-hidden="true" />
          </label>
        )}

        <div className="drive-v2-kind-tabs" role="group" aria-label="表示種別">
          {(['all', 'folders', 'files'] as const).map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              className={`drive-v2-kind-tab ${kind === value ? 'is-active' : ''}`}
              onClick={() => onKind(value)}
            >
              <span>{{ all: 'すべて', folders: 'フォルダー', files: 'ファイル' }[value]}</span>
              {ready && (
                <span className="drive-v2-kind-count">
                  {value === 'all' ? counts.total : counts[value]}
                </span>
              )}
            </button>
          ))}
        </div>

        <Button
          variant="outline"
          size="sm"
          className={`drive-v2-trash-toggle ${trashed ? 'is-active' : ''}`}
          aria-pressed={trashed}
          icon={<Trash2 size={14} />}
          onClick={() => onTrash(!trashed)}
        >
          ゴミ箱
        </Button>
      </div>
    </div>
  )
}
