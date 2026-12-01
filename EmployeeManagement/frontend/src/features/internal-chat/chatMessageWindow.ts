// Bound mounted rows, not conversation history. Height estimates are replaced as rows are measured.
export const CHAT_MAX_MOUNTED_MESSAGES = 80
export const CHAT_WINDOW_OVERSCAN = 8
export const CHAT_ESTIMATED_ROW_HEIGHT = 116

export function messageOffsets(ids: number[], heights: ReadonlyMap<number, number>): number[] {
  const offsets = [0]
  for (const id of ids) offsets.push(offsets[offsets.length - 1] + (heights.get(id) ?? CHAT_ESTIMATED_ROW_HEIGHT))
  return offsets
}

export function messageIndexAt(offsets: number[], top: number): number {
  let low = 0
  let high = Math.max(0, offsets.length - 2)
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2)
    if (offsets[mid] <= top) low = mid
    else high = mid - 1
  }
  return low
}

export function messageWindow(offsets: number[], top: number, height: number) {
  const count = offsets.length - 1
  if (!count) return { start: 0, end: 0 }
  const first = messageIndexAt(offsets, Math.max(0, top))
  const last = messageIndexAt(offsets, Math.max(0, top) + height)
  const start = Math.max(0, first - CHAT_WINDOW_OVERSCAN)
  return { start, end: Math.min(count, start + CHAT_MAX_MOUNTED_MESSAGES, last + CHAT_WINDOW_OVERSCAN + 1) }
}
