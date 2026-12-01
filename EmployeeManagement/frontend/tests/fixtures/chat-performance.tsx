import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import InternalChatPanel from '../../src/features/internal-chat/InternalChatPanel'
import ChatAttachment from '../../src/features/internal-chat/ChatAttachment'
import { fetchChatMessages } from '../../src/features/internal-chat/api'
import api from '../../src/services/api'
import { InternalChatContext, type InternalChatContextValue } from '../../src/features/internal-chat/useInternalChat'
import type { ChatAttachment as Attachment, ChatReply, InternalChatMessage } from '../../src/features/internal-chat/types'
import '../../src/index.css'
import '../../src/features/internal-chat/internalChat.css'

if (!import.meta.env.DEV || !['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local development QA only')

function ExistingLocalImage() {
  const [image, setImage] = useState<{ id: number; file: Attachment } | null>(null)
  const [status, setStatus] = useState('')
  const load = async () => {
    const base = new URL(api.defaults.baseURL ?? '', location.origin)
    if (!['localhost', '127.0.0.1'].includes(base.hostname)) { setStatus('Local API required'); return }
    try {
      const page = await fetchChatMessages({ limit: 50 })
      for (const message of page.messages) {
        const file = message.attachments?.find(file => file.mime_type.startsWith('image/'))
        if (file) { setImage({ id: message.id, file }); setStatus('Existing image loaded; no message/read-state writes'); return }
      }
      setStatus('No image in the latest 50 messages')
    } catch { setStatus('Sign in locally first') }
  }
  return <section className="internal-chat-panel" style={{ marginTop: 12, padding: 12 }}>
    <button onClick={() => void load()}>Load existing local image</button><p>{status}</p>
    {image && <ul><ChatAttachment messageId={image.id} file={image.file} /></ul>}
  </section>
}

const message = (id: number): InternalChatMessage => ({
  id, client_message_id: `synthetic-${id}`, sender: { id: 1, name: 'QA sender', employee_code: null, avatar_path: null },
  is_mine: id % 3 === 0, original_text: `QA message ${id}: ${id % 7 === 0 ? '長い履歴も、元のメッセージを残したまま表示します。\n'.repeat(6) : 'Tin nhắn kiểm tra · 日本語の連絡です。'}`,
  source_language: 'ja', japanese_content: null, vietnamese_content: null, translations: {},
  translation_status: 'completed', translation_provider: 'identity', translation_error_category: null,
  created_at: new Date(Date.UTC(2026, 10, 25, 0, id)).toISOString(),
  ...(id === 10999 ? { reply_to: { id: 5000, sender_name: 'QA sender', excerpt: 'Jump to older loaded message 5000' } } : {}),
})

function Harness() {
  const [messages, setMessages] = useState(() => Array.from({ length: 10_000 }, (_, index) => message(index + 1001)))
  const [focusedMessageId, setFocus] = useState<number | null>(null)
  const [reply, setReply] = useState<ChatReply | null>(null)
  const [draft, setDraft] = useState('')
  const [stats, setStats] = useState('')
  const [reads, setReads] = useState<number[]>([])
  const [dark, setDark] = useState(false)
  const clearMessageFocus = useCallback(() => setFocus(null), [])
  const markVisibleRead = useCallback(async (ids: number[]) => setReads(ids), [])
  const loadOlder = useCallback(async () => {
    setMessages(current => [...Array.from({ length: 20 }, (_, index) => message(current[0].id - 20 + index)), ...current])
    return true
  }, [])
  const loadMessage = useCallback(async (id: number) => message(id), [])
  const loadPins = useCallback(async () => [{ ...message(5000), pinned_at: '2026-11-25T12:00:00Z' }], [])

  useEffect(() => {
    const list = document.querySelector<HTMLElement>('[role="log"]')!
    const inspect = () => {
      const rows = [...list.querySelectorAll<HTMLElement>('[data-chat-row-id]')]
      const bounds = list.getBoundingClientRect()
      const visible = rows.find(row => row.getBoundingClientRect().bottom > bounds.top + 1)
      setStats(JSON.stringify({ total: messages.length, mounted: rows.length,
        firstVisible: visible?.dataset.chatRowId, offset: visible ? Math.round(visible.getBoundingClientRect().top - bounds.top) : null,
        top: Math.round(list.scrollTop), height: list.scrollHeight }))
    }
    const observer = new MutationObserver(inspect)
    observer.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] })
    list.addEventListener('scroll', inspect)
    inspect()
    return () => { observer.disconnect(); list.removeEventListener('scroll', inspect) }
  }, [messages])

  const chat = {
    messages, receipts: {}, draft, setDraft, draftMentions: [], setMentionDraft: setDraft,
    focusedMessageId, clearMessageFocus, openMessage: setFocus, files: [], setFiles() {}, sendError: '', reply, setReply,
    unreadCount: 8000, firstUnreadId: 3001, memberSummary: { member_count: 2, online_count: 2 },
    actionsEnabled: true, hideEnabled: true, canPin: true, actionRevision: 0, loadPins, loadMessage,
    messageAction: async (id, action) => {
      setMessages(current => action === 'hide' ? current.filter(item => item.id !== id)
        : current.map(item => item.id !== id ? item : action === 'recall' ? { ...item, recalled_at: new Date().toISOString(), original_text: '' }
          : { ...item, pinned_at: action === 'pin' ? new Date().toISOString() : null }))
      return true
    },
    translationPair: 'ja-vi', setTranslationPair() {}, translateMessage: async (id) => {
      setMessages(current => current.map(item => item.id === id ? { ...item, translations: { 'ja-vi': { status: 'completed', revision: 1, language: 'vi', text: 'Bản dịch QA' } } } : item))
      return true
    },
    isInitialLoading: false, isLoadingOlder: false, isSending: false, hasOlder: true, error: '', isReconnecting: false,
    hasEmbeddedChat: true, drawerOpen: false, setDrawerOpen() {}, loadOlder, markVisibleRead,
    send: async () => {
      setMessages(current => [...current, { ...message(current.at(-1)!.id + 1), original_text: draft, is_mine: true }]); setDraft('')
    }, retry: async () => {},
  } satisfies InternalChatContextValue
  const scroll = (position: 'top' | 'middle' | 'bottom') => {
    const list = document.querySelector<HTMLElement>('[role="log"]')!
    list.scrollTop = position === 'top' ? 0 : position === 'bottom' ? list.scrollHeight : list.scrollHeight / 2
  }
  return <main style={{ padding: 12, maxWidth: 740, margin: 'auto' }}>
    <h1>Local QA · 10,000 messages · no API writes</h1>
    <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBlock: 8 }}>
      <button onClick={() => scroll('top')}>Top</button><button onClick={() => scroll('middle')}>Middle</button><button onClick={() => scroll('bottom')}>Bottom</button>
      <button onClick={() => setFocus(5000)}>Jump 5000</button><button onClick={() => setFocus(20)}>Outside history</button>
      <button onClick={() => void loadOlder()}>Prepend 20</button>
      <button onClick={() => setMessages(current => [...current, ...Array.from({ length: 20 }, (_, index) => message(current.at(-1)!.id + index + 1))])}>Append 20</button>
      <button onClick={() => { document.documentElement.classList.toggle('dark'); setDark(!dark) }}>{dark ? 'Light' : 'Dark'}</button>
    </nav>
    <output data-testid="chat-performance-stats" style={{ display: 'block', fontSize: 12, overflowWrap: 'anywhere' }}>{stats}</output>
    <output data-testid="chat-read-ids" style={{ display: 'block', fontSize: 12 }}>Read batch: {reads.join(',')}</output>
    <InternalChatContext.Provider value={chat}><InternalChatPanel /></InternalChatContext.Provider>
    <ExistingLocalImage />
  </main>
}
createRoot(document.getElementById('root')!).render(<Harness />)
