import type { DriveCaseType, DriveClientDraft } from './api'

import { normalizeKana } from './clientFields'

export default function DriveWorkspaceClientFields({ value, onChange, types, disabled, errors }: {
  value: DriveClientDraft; onChange: (draft: DriveClientDraft) => void; types: DriveCaseType[]; disabled: boolean
  errors: Partial<Record<keyof DriveClientDraft, string>>
}) {
  const field = (key: keyof DriveClientDraft) => ({
    id: `drive-client-${key}`, disabled, value: value[key], required: true,
    'aria-labelledby': `drive-client-${key}-label`,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `drive-client-${key}-error` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({...value, [key]: event.target.value}),
  })
  const error = (key: keyof DriveClientDraft) => errors[key] && <small id={`drive-client-${key}-error`} className="drive-v2-field-error">{errors[key]}</small>
  const typeName = types.find(type => type.prefix === value.case_prefix)?.name ?? '案件種別'
  return <>
    <div className="drive-v2-client-grid">
      <label className="drive-v2-field"><span id="drive-client-client_name-label" className="drive-v2-field-label">氏名 <small>必須</small></span>
        <input {...field('client_name')} autoFocus maxLength={80} autoComplete="off" placeholder="例：TRAN CHI CUONG" />{error('client_name')}
      </label>
      <label className="drive-v2-field"><span id="drive-client-client_name_kana-label" className="drive-v2-field-label">フリガナ（カタカナ） <small>必須</small></span>
        <input {...field('client_name_kana')} maxLength={80} autoComplete="off" placeholder="例：チャン チー クオン" onBlur={() => onChange({...value, client_name_kana: normalizeKana(value.client_name_kana)})} />{error('client_name_kana')}
      </label>
      <label className="drive-v2-field"><span id="drive-client-case_prefix-label" className="drive-v2-field-label">案件種別 <small>必須</small></span>
        <select {...field('case_prefix')}><option value="">種別を選択してください</option>{types.map(type => <option key={type.prefix} value={type.prefix}>{type.prefix}・{type.name}</option>)}</select>{error('case_prefix')}
      </label>
      <label className="drive-v2-field"><span className="drive-v2-field-label">顧客コード（自動採番）</span>
        <input readOnly value={value.case_prefix ? `${value.case_prefix}-…` : '種別を選択すると採番されます'} /><small>既存の番号を確認し、作成時に確定します。</small>
      </label>
    </div>
    <label className="drive-v2-field"><span id="drive-client-client_address-label" className="drive-v2-field-label">住所 <small>必須</small></span>
      <input {...field('client_address')} maxLength={120} autoComplete="off" placeholder="例：大阪府大阪市北区…" />{error('client_address')}
    </label>
    <div className="drive-v2-callout"><strong>作成するフォルダー名</strong><p>{value.case_prefix || 'R'}-XXX {value.client_name.trim() || '氏名'}（{normalizeKana(value.client_name_kana) || 'フリガナ'}・{value.client_address.trim() || '住所'}・{typeName}）</p><small>XXXは自動採番です。入力情報はDriveの説明にも保存されます。</small></div>
  </>
}
