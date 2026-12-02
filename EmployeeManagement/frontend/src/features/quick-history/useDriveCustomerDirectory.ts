import { useCallback, useEffect, useState } from 'react'
import { quickHistoryApi, type DriveHistoryClient } from './api'
import { loadDriveCustomerDirectory } from './customerDirectory'

export function useDriveCustomerDirectory(scope: string) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{scope: string; key: string; clients: DriveHistoryClient[]; loading: boolean; error: boolean} | null>(null)
  const key = `${scope}|${revision}`
  useEffect(() => {
    if (!scope) return
    const controller = new AbortController()
    void loadDriveCustomerDirectory(
      cursor => quickHistoryApi.driveClients('', controller.signal, cursor, revision > 0),
      controller.signal,
      (clients, complete) => setState({scope, key, clients, loading: !complete, error: false}),
    ).catch(() => {
      if (!controller.signal.aborted) setState(previous => ({scope, key, clients: previous?.scope === scope ? previous.clients : [], loading: false, error: true}))
    })
    return () => controller.abort()
  }, [scope, key, revision])
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const sameScope = Boolean(scope) && state?.scope === scope
  return {
    clients: sameScope ? state.clients : [],
    loading: Boolean(scope) && (state?.key !== key || Boolean(state?.loading)),
    error: sameScope && state.key === key && state.error,
    refresh,
  }
}

export type DriveCustomerDirectory = ReturnType<typeof useDriveCustomerDirectory>
