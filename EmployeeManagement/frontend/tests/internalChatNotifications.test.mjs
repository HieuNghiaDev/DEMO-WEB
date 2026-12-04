import assert from 'node:assert/strict'
import test from 'node:test'
import { chatAlertFor, listenForChatAudioGesture, notifyIncomingChat, setChatNotificationEnabled, testChatNotificationSound } from '../src/features/internal-chat/chatNotifications.ts'

const mention = user_id => ({ type: 'user', user_id })

test('alert targets the last personal mention and ignores own, recalled and already handled messages', () => {
  assert.deepEqual(chatAlertFor([
    { id: 2, mentions: [mention(1)] },
    { id: 3, is_mine: true, mentions: [mention(1)] },
    { id: 4, mentions: [mention(1)] },
    { id: 5, recalled_at: 'now', mentions: [mention(1)] },
    { id: 6, mentions: [mention(2)] },
  ], 1, 2), { latestId: 6, targetId: 4, mention: true })
  assert.equal(chatAlertFor([{ id: 6 }], 1, 6), null)
  assert.deepEqual(chatAlertFor([{ id: 7, mentions: [{ type: 'all' }] }], 1, 6), { latestId: 7, targetId: 7, mention: true })
})

test('muting ordinary chat leaves personal mention sound enabled and keeps system notifications private', async (t) => {
  const settings = new Map()
  const shown = []
  const notes = []
  const browser = new EventTarget()
  const page = { visibilityState: 'visible', hasFocus: () => true }
  class TestAudio {
    state = 'running'
    currentTime = 0
    createOscillator() {
      return { frequency: {}, connect: volume => volume, start: () => notes.push('note'), stop() {} }
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }
    }
    async close() {}
  }
  Object.assign(browser, { AudioContext: TestAudio, isSecureContext: true, Notification: {} })
  const globals = {
    window: browser, document: page, AudioContext: TestAudio, Notification: { permission: 'granted' },
    localStorage: { getItem: key => settings.get(key), setItem: (key, value) => settings.set(key, value) },
    navigator: { serviceWorker: { register: async () => ({
      active: true, showNotification: async (title, options) => shown.push({ title, ...options }),
    }) } },
  }
  let stop
  t.after(() => stop?.())
  for (const [key, value] of Object.entries(globals)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : delete globalThis[key])
  }
  stop = listenForChatAudioGesture()
  browser.dispatchEvent(new Event('pointerdown'))
  const signal = new AbortController().signal
  setChatNotificationEnabled(8, 'sound', false)
  await notifyIncomingChat(8, [{ id: 9 }], true, signal)
  assert.equal(notes.length, 0)
  await notifyIncomingChat(8, [{ id: 10, mentions: [mention(8)] }], true, signal)
  assert.equal(notes.length, 2)
  assert.equal(shown.length, 0)

  setChatNotificationEnabled(8, 'system', true)
  page.visibilityState = 'hidden'
  await notifyIncomingChat(8, [{ id: 11, original_text: 'private text' }], false, signal)
  await notifyIncomingChat(8, [{ id: 11 }], false, signal)
  await notifyIncomingChat(8, [{ id: 12, mentions: [mention(8)] }], false, signal)
  assert.deepEqual(shown.map(({ body, silent, renotify, data }) => ({ body, silent, renotify, data })), [
    { body: '新しいメッセージがあります。', silent: true, renotify: false, data: { messageId: 11 } },
    { body: 'あなた宛てのメンションがあります。', silent: true, renotify: true, data: { messageId: 12 } },
  ])
  assert.equal(notes.length, 4, 'background mention plays actual Web Audio instead of relying on OS notification sound')
  await notifyIncomingChat(8, [{ id: 13, mentions: [{ type: 'all' }] }], false, signal)
  assert.equal(notes.length, 6)
  assert.equal(shown.at(-1).silent, true, 'avoid duplicate page and OS sounds')
  page.visibilityState = 'visible'
  setChatNotificationEnabled(8, 'sound', true)
  await notifyIncomingChat(8, [{ id: 14 }], true, signal)
  assert.equal(notes.length, 7, 'ordinary incoming message sounds while reading the chat')
  await notifyIncomingChat(8, [{ id: 15 }], false, signal)
  assert.equal(notes.length, 8, 'ordinary incoming message sounds while chat is collapsed')
  const aborted = new AbortController()
  aborted.abort()
  await notifyIncomingChat(8, [{ id: 16 }], false, aborted.signal)
  await notifyIncomingChat(8, [{ id: 17, is_mine: true }, { id: 18, recalled_at: 'now' }], false, signal)
  assert.equal(notes.length, 8, 'aborted, own and recalled messages stay silent')
  assert.equal(await testChatNotificationSound(), true)
  assert.equal(notes.length, 9, 'settings preview uses the actual chat notification sound pipeline')
})

test('audio creation failures are safe and a suspended context resumes after interaction', async t => {
  const isolated = await import('../src/features/internal-chat/chatNotifications.ts?audio-resume-test')
  const events = new EventTarget()
  const settings = new Map()
  let context, starts = 0, resumes = 0, failCreation = true
  let stop
  t.after(() => stop?.())
  class TestAudio {
    state = 'suspended'
    currentTime = 0
    constructor() {
      if (failCreation) throw new Error('Audio unavailable')
      context = this
    }
    async resume() { resumes++; this.state = 'running' }
    async close() { this.state = 'closed' }
    createOscillator() { return { frequency: {}, connect: gain => gain, start: () => starts++, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
  }
  Object.assign(events, { AudioContext: TestAudio, isSecureContext: false })
  for (const [key, value] of Object.entries({ window: events, document: { visibilityState: 'hidden', hasFocus: () => false },
    navigator: {}, localStorage: { getItem: key => settings.get(key), setItem: (key, value) => settings.set(key, value) } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key])
  }
  assert.equal(await isolated.testChatNotificationSound(), false)
  stop = isolated.listenForChatAudioGesture()
  events.dispatchEvent(new Event('pointerdown'))
  failCreation = false
  assert.equal(await isolated.testChatNotificationSound(), true)
  assert.equal(starts, 1)
  context.state = 'suspended'
  await isolated.notifyIncomingChat(91, [{ id: 1 }], false, new AbortController().signal)
  assert.equal(resumes, 2)
  assert.equal(starts, 2)
  await isolated.notifyIncomingChat(91, [{ id: 1 }], false, new AbortController().signal)
  assert.equal(starts, 2, 'a repeated poll does not replay the alert')
  context.createOscillator = () => { throw new Error('Audio output failed') }
  assert.equal(await isolated.testChatNotificationSound(), false, 'settings reports a playback failure without an unhandled rejection')
})
