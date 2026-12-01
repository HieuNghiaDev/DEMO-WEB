import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from 'react'
import { messageIndexAt, messageOffsets, messageWindow } from './chatMessageWindow'

export type ChatMessageListHandle = { scrollToMessage: (id: number, align?: 'start' | 'center') => boolean }

export function useChatMessageWindow(ids: number[], scrollRef: RefObject<HTMLDivElement | null>, handleRef: Ref<ChatMessageListHandle> | undefined, onWindowChange?: () => void) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [heights, setHeights] = useState(() => new Map<number, number>())
  const [jumpRevision, setJumpRevision] = useState(0)
  const [viewport, setViewport] = useState({ top: Number.MAX_SAFE_INTEGER, height: 600 })
  const anchor = useRef<{ id?: number; within: number; bottom: boolean }>({ within: 0, bottom: true })
  const pendingJump = useRef<{ id: number; align: 'start' | 'center'; within?: number } | null>(null)
  const layoutWidth = useRef<number | null>(null)
  const previousOffsets = useRef<number[] | null>(null)
  const offsets = useMemo(() => messageOffsets(ids, heights), [ids, heights])
  const { start, end } = messageWindow(offsets, viewport.top, viewport.height)

  const contentTop = useCallback(() => {
    const list = scrollRef.current
    const content = contentRef.current
    return list && content ? content.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop : 0
  }, [scrollRef])

  const captureViewport = useCallback(() => {
    const list = scrollRef.current
    if (!list) return
    if (layoutWidth.current !== null && layoutWidth.current !== list.clientWidth) return
    const top = list.scrollTop - contentTop()
    const index = messageIndexAt(offsets, top)
    const bounds = list.getBoundingClientRect()
    const visible = [...(contentRef.current?.querySelectorAll<HTMLElement>('[data-chat-row-id]') ?? [])]
      .find(row => row.getBoundingClientRect().bottom > bounds.top)
    anchor.current = {
      id: visible ? Number(visible.dataset.chatRowId) : ids[index],
      within: visible ? bounds.top - visible.getBoundingClientRect().top : top - (offsets[index] ?? 0),
      bottom: list.scrollHeight - list.scrollTop - list.clientHeight < 48,
    }
    setViewport(current => current.top === top && current.height === list.clientHeight
      ? current : { top, height: list.clientHeight })
  }, [scrollRef, contentTop, ids, offsets])

  useImperativeHandle(handleRef, () => ({
    scrollToMessage(id, align = 'center') {
      const index = ids.indexOf(id)
      const list = scrollRef.current
      if (index < 0 || !list) return false
      pendingJump.current = { id, align }
      setJumpRevision(current => current + 1)
      anchor.current.bottom = false
      // Render the destination before focusing it. No intermediate messages count as read.
      setViewport({ top: offsets[index], height: list.clientHeight })
      return true
    },
  }), [ids, offsets, scrollRef])

  useLayoutEffect(() => {
    const list = scrollRef.current
    const content = contentRef.current
    if (!list || !content) return
    if (layoutWidth.current !== null && layoutWidth.current !== list.clientWidth && !anchor.current.bottom && anchor.current.id !== undefined) {
      pendingJump.current ??= { id: anchor.current.id, align: 'start', within: anchor.current.within }
    }
    layoutWidth.current = list.clientWidth
    const jump = pendingJump.current
    if (jump) {
      const index = ids.indexOf(jump.id)
      const row = content.querySelector<HTMLElement>(`[data-chat-row-id="${jump.id}"]`)
      if (index >= 0 && row) {
        list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top
          + (jump.within ?? 0)
          - (jump.align === 'center' ? Math.max(0, (list.clientHeight - row.offsetHeight) / 2) : 0)
        row.focus({ preventScroll: true })
      }
    } else if (previousOffsets.current !== offsets) {
      if (anchor.current.bottom) list.scrollTop = list.scrollHeight
      else {
        const index = ids.indexOf(anchor.current.id ?? -1)
        if (index >= 0) list.scrollTop = contentTop() + offsets[index] + anchor.current.within
      }
    }
    previousOffsets.current = offsets
    captureViewport()

    let observing = true
    const measure = () => {
      if (!observing) return
      const changes: [number, number][] = []
      for (const row of content.querySelectorAll<HTMLElement>('[data-chat-row-id]')) {
        const id = Number(row.dataset.chatRowId)
        const height = row.getBoundingClientRect().height
        if (height > 0 && Math.abs((heights.get(id) ?? 0) - height) > 0.5) changes.push([id, height])
      }
      if (changes.length) setHeights(current => new Map([...current, ...changes]))
      else pendingJump.current = null
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    content.querySelectorAll('[data-chat-row-id]').forEach(row => observer?.observe(row))
    return () => { observing = false; observer?.disconnect() }
  }, [start, end, ids, heights, offsets, jumpRevision, scrollRef, captureViewport, contentTop])

  useLayoutEffect(() => {
    const list = scrollRef.current
    if (!list || typeof ResizeObserver === 'undefined') return
    let width = list.clientWidth
    const observer = new ResizeObserver(() => {
      if (width !== list.clientWidth) {
        width = list.clientWidth
        // Wrapping has already changed DOM heights; keep the anchor captured before this resize.
        setHeights(new Map())
        return
      }
      captureViewport()
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [scrollRef, captureViewport])

  useLayoutEffect(() => { onWindowChange?.() }, [start, end, ids, onWindowChange])

  return { start, end, contentRef, onScroll: captureViewport, topSpace: offsets[start], bottomSpace: offsets[ids.length] - offsets[end] }
}
