import type { DriveHistoryClient } from './api'

export function filterDriveCustomers(clients: DriveHistoryClient[], query: string): DriveHistoryClient[] {
  const term = query.normalize('NFKC').trim().toLocaleLowerCase()
  return term ? clients.filter(client => `${client.name} ${client.name_kana ?? ''}`.normalize('NFKC').toLocaleLowerCase().includes(term)) : clients
}

/** One sequential catalog load; typing never starts or aborts provider requests. */
export async function loadDriveCustomerDirectory(
  fetchPage: (cursor?: string) => Promise<{clients: DriveHistoryClient[]; next_page_token: string | null}>,
  signal: AbortSignal,
  onPage: (clients: DriveHistoryClient[], complete: boolean) => void,
): Promise<void> {
  const clients = new Map<string, DriveHistoryClient>()
  const cursors = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await fetchPage(cursor)
    if (signal.aborted) return
    for (const client of page.clients) clients.set(client.id, client)
    if (page.next_page_token && cursors.has(page.next_page_token)) throw new Error('Repeated Drive cursor')
    onPage([...clients.values()], !page.next_page_token)
    cursor = page.next_page_token ?? undefined
    if (cursor) cursors.add(cursor)
  } while (cursor && !signal.aborted)
}
