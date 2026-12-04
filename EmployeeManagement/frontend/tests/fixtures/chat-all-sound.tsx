import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import ChatComposer from '../../src/features/internal-chat/ChatComposer'
import ChatMentionText from '../../src/features/internal-chat/ChatMentionText'
import { editMentions, trimmedMentions } from '../../src/features/internal-chat/chatMentions'
import { listenForChatAudioGesture, notifyIncomingChat, setChatNotificationEnabled, testChatNotificationSound } from '../../src/features/internal-chat/chatNotifications'
import type { ChatDraftMention, ChatMention, InternalChatMessage } from '../../src/features/internal-chat/types'
import { Button } from '../../src/components/ui'
import api from '../../src/services/api'
import '../../src/index.css'
import '../../src/features/internal-chat/internalChat.css'

if (!import.meta.env.DEV || !['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local QA only')
api.defaults.adapter = async config => {
  if (config.method !== 'get' || config.url !== '/internal-chat/members') throw new Error('Real API transport blocked in this QA page')
  return { config, status: 200, statusText: 'OK', headers: {}, data: { members: [
    { user_id: 2, employee_id: 2, name: 'QA 山田', employee_code: 'QA-2', avatar_path: null },
  ] } }
}

const qaUser = 900004
let scheduledNotes = 0
const NativeAudio = window.AudioContext
if (NativeAudio) window.AudioContext = class extends NativeAudio {
  createOscillator() {
    const oscillator = super.createOscillator()
    const start = oscillator.start.bind(oscillator)
    oscillator.start = (time = 0) => {
      start(time)
      scheduledNotes++
      window.dispatchEvent(new Event('qa-chat-tone'))
    }
    return oscillator
  }
}

export function Harness() {
  const [draft, setDraft] = useState('')
  const [mentions, setMentions] = useState<ChatDraftMention[]>([])
  const [sent, setSent] = useState<{ text: string; mentions: ChatMention[] }>()
  const [notes, setNotes] = useState(0)
  const [status, setStatus] = useState('Ready — fake members only, no real messages or notifications')
  const [muted, setMuted] = useState(false)
  const [dark, setDark] = useState(false)
  const sequence = useRef(1)
  useEffect(() => {
    setChatNotificationEnabled(qaUser, 'sound', true)
    setChatNotificationEnabled(qaUser, 'system', false)
    const stop = listenForChatAudioGesture()
    const update = () => setNotes(scheduledNotes)
    window.addEventListener('qa-chat-tone', update)
    return () => {
      stop()
      window.removeEventListener('qa-chat-tone', update)
      for (const setting of ['sound', 'system', 'last-alert']) localStorage.removeItem(`themis.chat.notifications.${qaUser}.${setting}`)
    }
  }, [])
  const incoming = async (all: boolean) => {
    const id = ++sequence.current
    await notifyIncomingChat(qaUser, [{ id, is_mine: false, mentions: all ? [{ type: 'all', name: 'all', start: 0, end: 4 }] : [] } as unknown as InternalChatMessage], false, new AbortController().signal)
    setStatus(`${all ? '@all' : 'Ordinary'} incoming simulated`)
  }
  return <main style={{ maxWidth: 800, margin: '24px auto', padding: 12 }}>
    <h1>Chat @all / sound QA</h1>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBlock: 16 }}>
      <Button variant="secondary" onClick={() => void testChatNotificationSound().then(played => setStatus(played ? 'Actual notification tone scheduled' : 'Audio blocked'))}>通知音をテスト</Button>
      <Button variant="secondary" onClick={() => void incoming(false)}>通常の受信</Button>
      <Button variant="secondary" onClick={() => void incoming(true)}>@all を受信</Button>
      <Button variant="secondary" onClick={() => { setMuted(!muted); setChatNotificationEnabled(qaUser, 'sound', muted) }}>{muted ? '通常音をオン' : '通常音をオフ'}</Button>
      <Button variant="secondary" onClick={() => { document.documentElement.classList.toggle('dark', !dark); setDark(!dark) }}>テーマを切替</Button>
    </div>
    <p role="status">{status}</p><output aria-label="Scheduled audio tones">Scheduled audio tones: {notes}</output>
    <section className="internal-chat-panel" style={{ marginTop: 20 }}>
      <div style={{ minHeight: 190, padding: 16 }}>
        <p>「@」で候補、「@all」で全員への通知。</p>
        {sent && <><ChatMentionText text={sent.text} mentions={sent.mentions} /><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(sent.mentions)}</pre></>}
      </div>
      <ChatComposer variant="embedded" draft={draft} files={[]} onFiles={() => {}} sendError="" isSending={false}
        mentions={mentions} onMentionDraft={(text, tags) => { setDraft(text); setMentions(tags) }}
        onDraft={next => { setMentions(editMentions(draft, next, mentions)); setDraft(next) }}
        onSend={() => { setSent({ text: draft.trim(), mentions: trimmedMentions(draft, mentions).map(mention => ({ ...mention, name: mention.type === 'all' ? 'all' : 'QA 山田' })) }); setDraft(''); setMentions([]) }} />
    </section>
  </main>
}

createRoot(document.getElementById('root')!).render(<Harness />)
