import api from '../../services/api'

export type MatchProfile = { scenario: string; tags: string[]; stage: string }
export type PatternSuggestion = { id: number; name: string; source_code: string | null; item_count: number; created_at: string; level: 'high' | 'medium'; reasons: string[]; differences: string[]; profile: MatchProfile }
export type PatternOverview = {
  profile: MatchProfile | null; profile_revision: string; source_revision: string; can_save: boolean
  options: { family: { id: number; prefix: string; name: string } | null; scenarios: Record<string, string>; tags: Record<string, string>; stages: Record<string, string> }
  eligible_documents: { id: number; code: string | null; title: string; description: string | null }[]
  suggestions: PatternSuggestion[]
}
export type PatternPreview = {
  pattern: { id: number; name: string; source_code: string | null }; revision: string
  items: { key: string; code: string | null; title: string; description: string | null; state: 'selectable' | 'already_required' | 'blocked'; reason: string }[]
}
const path = (caseId: number) => `/case-files/${caseId}/document-patterns`
export const documentPatternApi = {
  async overview(id: number, signal?: AbortSignal) { return (await api.get<PatternOverview>(path(id), { signal })).data },
  async profile(id: number, profile: MatchProfile, revision: string) { return (await api.put<PatternOverview>(`${path(id)}/profile`, { profile, revision })).data },
  async save(id: number, payload: { name: string; document_ids: number[]; revision: string; confirmed_generic: boolean; request_key: string }) {
    return (await api.post<{ pattern_id: number; replayed: boolean }>(path(id), payload)).data
  },
  async preview(id: number, patternId: number) { return (await api.get<PatternPreview>(`${path(id)}/${patternId}/preview`)).data },
  async apply(id: number, patternId: number, payload: { revision: string; selected_keys: string[]; request_key: string }) {
    return (await api.post<{ changed_count: number; replayed: boolean }>(`${path(id)}/${patternId}/apply`, payload)).data
  },
  async explain(id: number) { return (await api.post<{ available: boolean; message?: string; notes: { pattern_id: number; text: string }[] }>(`${path(id)}/explain`, {})).data },
}
