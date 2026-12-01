import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowDown, ArrowUp, RefreshCw, X } from 'lucide-react'
import { useInternalChat } from './useInternalChat'
import ChatHeader from './ChatHeader'
import MessageList from './MessageList'
import ChatComposer from './ChatComposer'
import MessageBubble from './MessageBubble'
import type { ChatReply, InternalChatMessage } from './types'
import type { ChatMessageListHandle } from './useChatMessageWindow'

export default function InternalChatPanel({
  variant = 'embedded',
  onClose,
}: {
  variant?: 'embedded' | 'drawer'
  onClose?: () => void
}) {
  const chat = useInternalChat()
  const markVisibleRead = chat.markVisibleRead
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const messageListRef = useRef<ChatMessageListHandle | null>(null)
  const [windowRevision, setWindowRevision] = useState(0)
  const onWindowChange = useCallback(() => setWindowRevision(current => current + 1), [])
  const [readingAt, setReadingAt] = useState<number | null>(null)
  const [jumpId, setJumpId] = useState<number | null>(null)
  const [loadingUnread, setLoadingUnread] = useState(false)
  const unreadRow = useRef<number | null>(null)
  const [jumpResult, setJumpResult] = useState<{ id: number; revision: number; message: InternalChatMessage | null }>()
  const oldest = chat.messages[0]?.id
  const latest = chat.messages.at(-1)?.id
  const nearBottom = useRef(true)
  const setReply = chat.setReply
  const { actionRevision, loadMessage } = chat
  const onReply = useCallback((reply: ChatReply) => {
    setReply(reply)
    composerRef.current?.focus()
  }, [setReply])

  const jumpToMessage = useCallback((id: number) => {
    if (messageListRef.current?.scrollToMessage(id)) {
      setJumpId(null)
    } else {
      setJumpResult(undefined)
      setJumpId(id)
    }
  }, [])

  useEffect(() => {
    if (jumpId === null) return
    const controller = new AbortController()
    void loadMessage(jumpId, controller.signal).then(message => {
      if (!controller.signal.aborted) setJumpResult({ id: jumpId, revision: actionRevision, message })
    }).catch(() => {
      if (!controller.signal.aborted) setJumpResult({ id: jumpId, revision: actionRevision, message: null })
    })
    return () => controller.abort()
  }, [jumpId, actionRevision, loadMessage])
  const focusedMessage = jumpResult?.id === jumpId && jumpResult.revision === actionRevision ? jumpResult : undefined
  const { focusedMessageId, clearMessageFocus } = chat
  useEffect(() => {
    if (!focusedMessageId) return
    jumpToMessage(focusedMessageId)
    clearMessageFocus()
  }, [focusedMessageId, clearMessageFocus, jumpToMessage])

  const loadOlder = async () => {
    if (!oldest || !chat.hasOlder || chat.isLoadingOlder) return
    await chat.loadOlder()
  }

  const jumpToLatest = () => {
    const list = scrollRef.current
    if (!list) return
    list.focus({ preventScroll: true })
    list.scrollTo({
      top: list.scrollHeight,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }

  const scrollToUnreadRow = useCallback((id: number) => {
    // Jump directly so messages passed over are not observed as read.
    return messageListRef.current?.scrollToMessage(id, 'start') ?? false
  }, [])

  const jumpToUnread = async () => {
    const id = chat.firstUnreadId
    if (!id || loadingUnread) return
    nearBottom.current = false
    if (scrollToUnreadRow(id)) return
    setLoadingUnread(true)
    if (await chat.loadOlder(id)) unreadRow.current = id
    else void chat.retry()
    setLoadingUnread(false)
  }

  useLayoutEffect(() => {
    if (unreadRow.current !== null && scrollToUnreadRow(unreadRow.current)) unreadRow.current = null
  }, [loadingUnread, oldest, scrollToUnreadRow])

  useEffect(() => {
    const list = scrollRef.current
    if (!list || jumpId !== null || loadingUnread || typeof IntersectionObserver === 'undefined') return

    let observing = true
    const queuedIds = new Set<number>()
    let readTimer: number | undefined
    const cancelQueuedRead = () => {
      window.clearTimeout(readTimer)
      readTimer = undefined
      queuedIds.clear()
    }
    const flushVisibleReads = () => {
      const bounds = list.getBoundingClientRect()
      const ids = [...queuedIds].filter(id => {
        const row = list.querySelector<HTMLElement>(`[data-chat-readable-id="${id}"]`)
        if (!row) return false
        const rect = row.getBoundingClientRect()
        return rect.bottom > Math.max(0, bounds.top) && rect.top < Math.min(window.innerHeight, bounds.bottom)
          && rect.right > Math.max(0, bounds.left) && rect.left < Math.min(window.innerWidth, bounds.right)
      })
      cancelQueuedRead()
      if (observing && document.visibilityState === 'visible' && list.isConnected && ids.length) {
        void markVisibleRead(ids)
      }
    }
    const queueVisibleReads = (ids: number[]) => {
      ids.forEach((id) => queuedIds.add(id))
      readTimer ??= window.setTimeout(flushVisibleReads, 250)
    }
    const onIntersection = (entries: IntersectionObserverEntry[]) => {
      if (!observing || document.visibilityState !== 'visible' || !list.isConnected) return
      const visibleIds = entries.filter((entry) => entry.isIntersecting && entry.intersectionRect.height > 0)
        .map((entry) => Number((entry.target as HTMLElement).dataset.chatReadableId))
      if (visibleIds.length) queueVisibleReads(visibleIds)
    }
    const observer = new IntersectionObserver(onIntersection)
    const observeVisibleTab = () => {
      cancelQueuedRead()
      observer.disconnect()
      if (document.visibilityState === 'visible') {
        list.querySelectorAll('[data-chat-readable-id]').forEach((message) => observer.observe(message))
      }
    }
    observeVisibleTab()
    document.addEventListener('visibilitychange', observeVisibleTab)
    return () => {
      observing = false
      cancelQueuedRead()
      observer.disconnect()
      document.removeEventListener('visibilitychange', observeVisibleTab)
    }
  }, [chat.messages, windowRevision, markVisibleRead, jumpId, loadingUnread])

  return (
    <section
      className={`internal-chat-panel internal-chat-panel--${variant}`}
      aria-label="社内チャット"
    >
      <ChatHeader unreadCount={chat.unreadCount} memberSummary={chat.memberSummary}
        onRetry={() => void chat.retry()} onClose={variant === 'drawer' ? onClose : undefined}
        showPins={chat.actionsEnabled} actionRevision={actionRevision} loadPins={chat.loadPins}
        canPin={chat.canPin} onAction={chat.messageAction} onJump={jumpToMessage} />

      {/* Error notification bar with retry */}
      {chat.error && (
        <div className="internal-chat-error-bar" role="alert">
          <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
          <span className="flex-1 min-w-0">{chat.error}</span>
          <button
            type="button"
            onClick={() => void chat.retry()}
            className="internal-chat-retry-btn"
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>再試行</span>
          </button>
        </div>
      )}

      {chat.isReconnecting && (
        <div className="flex items-center justify-between gap-2 px-3 py-1 text-xs text-[var(--tm-text-muted)]" role="status">
          <span>接続を再確認しています…</span>
          <button type="button" onClick={() => void chat.retry()} className="internal-chat-retry-btn">再試行</button>
        </div>
      )}

      {jumpId === null && Boolean(chat.firstUnreadId || loadingUnread) && (
        <div className="internal-chat-new-messages internal-chat-unread-jump">
          <button type="button" onClick={() => void jumpToUnread()} disabled={loadingUnread || chat.isLoadingOlder}>
            <ArrowUp size={14} aria-hidden="true" />
            {loadingUnread ? '未読メッセージを読み込み中…' : `未読メッセージへ（${chat.unreadCount}件）`}
          </button>
        </div>
      )}
      <div className="internal-chat-history">
      <MessageList messages={chat.messages} receipts={chat.receipts} scrollRef={scrollRef} windowRef={messageListRef} onWindowChange={onWindowChange} error={chat.error}
        actionsEnabled={chat.actionsEnabled} hideEnabled={chat.hideEnabled} canPin={chat.canPin} onAction={chat.messageAction}
        translationPair={chat.translationPair} onTranslate={chat.translateMessage}
        onReply={onReply} onJump={jumpToMessage}
        isInitialLoading={chat.isInitialLoading} hasOlder={chat.hasOlder} isLoadingOlder={chat.isLoadingOlder}
        onLoadOlder={() => void loadOlder()} onScroll={(event) => {
          const list = event.currentTarget
          nearBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48
          setReadingAt(current => nearBottom.current ? null : (current ?? latest ?? null))
          if (list.scrollTop <= 96 && !nearBottom.current && !chat.error && !loadingUnread) void loadOlder()
        }} />
      {jumpId === null && readingAt !== null && latest !== undefined && (
        <div className="internal-chat-new-messages">
          <button type="button" onClick={jumpToLatest}>
            {latest > readingAt ? '新しいメッセージ' : '最新のメッセージへ'}
            <ArrowDown size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {jumpId !== null && <section className="internal-chat-message-preview" aria-label="元のメッセージ">
        <header><strong>元のメッセージ</strong>
          <button type="button" className="internal-chat-icon-btn" aria-label="元のメッセージを閉じる" onClick={() => {
            setJumpId(null)
            scrollRef.current?.focus({ preventScroll: true })
          }}><X size={16} aria-hidden="true" /></button>
        </header>
        {!focusedMessage && <p role="status">読み込み中...</p>}
        {focusedMessage?.message === null && <p role="status">メッセージを表示できません。</p>}
        {focusedMessage?.message && <MessageBubble message={focusedMessage.message} translationPair={chat.translationPair} preview />}
      </section>}
      </div>

      <ChatComposer variant={variant} draft={chat.draft} isSending={chat.isSending}
        translationPair={chat.translationPair} onTranslationPair={chat.setTranslationPair}
        mentions={chat.draftMentions} onMentionDraft={chat.setMentionDraft}
        files={chat.files} onFiles={chat.setFiles} sendError={chat.sendError}
        inputRef={composerRef} reply={chat.reply} onCancelReply={() => chat.setReply(null)}
        onDraft={chat.setDraft} onSend={() => void chat.send()} />
    </section>
  )
}
