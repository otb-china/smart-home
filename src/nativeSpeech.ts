import {voiceTicket} from './voiceTicket'
import {features} from './features'
export interface SuishoukaiSpeechBridge {
  start(lang?: string): void
  stop(): void
  cancel(): void
  isAvailable?: () => boolean
}

export interface SuishoukaiTTSBridge {
  speak(text: string): void
  stop(): void
  isAvailable?: () => boolean
}

export type NativeSpeechEvent =
  | {type: 'start'}
  | {type: 'partial', text: string}
  | {type: 'final', text: string}
  | {type: 'volume', level: number}
  | {type: 'error', code: string, message?: string}
  | {type: 'end'}

export interface SpeechCallbacks {
  onStart?: () => void
  onPartial: (text: string) => void
  onFinal: (text: string) => void
  onVolume?: (level: number, bars: number[]) => void
  onError: (code: string, message?: string) => void
  onEnd: () => void
}

export interface SpeechSession {
  readonly source: 'native' | 'web'
  stop: () => void
  cancel: () => void
}

interface SpeechResultEvent {
  results: ArrayLike<{isFinal: boolean, 0: {transcript: string}}>
}

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: ((event: {error?: string}) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

interface SpeechWindow extends Window {
  SuishoukaiSpeech?: SuishoukaiSpeechBridge
  SuishoukaiTTS?: SuishoukaiTTSBridge
  __qiguangSpeechEvent?: (event: NativeSpeechEvent) => void
  SpeechRecognition?: new () => SpeechRecognitionLike
  webkitSpeechRecognition?: new () => SpeechRecognitionLike
  AudioContext?: typeof AudioContext
  webkitAudioContext?: typeof AudioContext
}

function getSpeechWindow(): SpeechWindow {
  return window as unknown as SpeechWindow
}

export function getNativeSpeechBridge(): SuishoukaiSpeechBridge | null {
  const bridge=getSpeechWindow().SuishoukaiSpeech
  if (!bridge || typeof bridge.start!=='function' || typeof bridge.stop!=='function' || typeof bridge.cancel!=='function') {
    return null
  }
  if (typeof bridge.isAvailable==='function') {
    try {
      if (!bridge.isAvailable()) return null
    } catch {
      return null
    }
  }
  return bridge
}

export function hasNativeSpeech(): boolean {
  return !!getNativeSpeechBridge()
}

export function hasWebSpeech(): boolean {
  const w=getSpeechWindow()
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition)
}

export type SpeechEngineKind = 'harmony' | 'safari' | 'edge' | 'chrome' | 'web' | 'none'

export interface SpeechEngineInfo {
  kind: SpeechEngineKind
  label: string
  networkHint: string
}

export function getSpeechEngineInfo(): SpeechEngineInfo {
  if (hasNativeSpeech()) {
    return {
      kind: 'harmony',
      label: '鸿蒙原生语音',
      networkHint: '语音服务暂时不可用，请稍后重试。'
    }
  }
  if (!hasWebSpeech()) {
    return {
      kind: 'none',
      label: '当前浏览器不支持语音',
      networkHint: '当前环境不支持语音识别，请直接输入文字，或在随手开 / Safari / Edge 中使用。'
    }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const isChromium = typeof window !== 'undefined' && 'chrome' in window
  if (/\bEdg\//.test(ua)) {
    return {
      kind: 'edge',
      label: 'Edge 语音',
      networkHint: 'Edge 语音服务连接失败，请检查网络或直接输入文字。'
    }
  }
  if (isChromium || /\bChrome\/|\bChromium\/|\bCriOS\//.test(ua)) {
    return {
      kind: 'chrome',
      label: 'Chrome 语音',
      networkHint: 'Chrome 语音依赖 Google 服务，国内易连接失败；建议改用 Safari / Edge、直接打字，或在手机「随手开」中使用。'
    }
  }
  if (/\bSafari\//.test(ua) && !/\bOPR\//.test(ua)) {
    return {
      kind: 'safari',
      label: 'Safari 语音',
      networkHint: 'Safari 语音服务连接失败，请检查系统听写/麦克风权限或直接输入文字。'
    }
  }
  return {
    kind: 'web',
    label: '浏览器语音',
    networkHint: '当前浏览器语音服务连接失败，建议改用随手开、Safari / Edge 或直接输入文字。'
  }
}

export function getNativeTTSBridge(): SuishoukaiTTSBridge | null {
  const bridge=getSpeechWindow().SuishoukaiTTS
  if (!bridge || typeof bridge.speak!=='function' || typeof bridge.stop!=='function') {
    return null
  }
  if (typeof bridge.isAvailable==='function') {
    try {
      if (!bridge.isAvailable()) return null
    } catch {
      return null
    }
  }
  return bridge
}

export function hasNativeTTS(): boolean {
  return !!getNativeTTSBridge()
}

export type TtsVoiceId = 'claire' | 'diana' | 'anna' | 'bella' | 'charles' | 'alex' | 'david' | 'system'

export interface TtsVoiceOption {
  id: TtsVoiceId
  label: string
  cloud: boolean
}

export const TTS_VOICES: readonly TtsVoiceOption[] = [
  {id: 'claire', label: '温柔女声', cloud: true},
  {id: 'diana', label: '轻快女声', cloud: true},
  {id: 'charles', label: '磁性男声', cloud: true},
  {id: 'alex', label: '沉稳男声', cloud: true},
  {id: 'anna', label: '沉稳女声', cloud: true},
  {id: 'david', label: '轻快男声', cloud: true},
  {id: 'bella', label: '元气女声', cloud: true},
  {id: 'system', label: '系统语音', cloud: false}
]

const TTS_ENABLED_KEY = 'smart-home:voice-tts:v1'
const TTS_VOICE_KEY = 'smart-home:tts-voice:v1'
const VALID_TTS_VOICE_IDS = new Set<string>(TTS_VOICES.map(v => v.id))

export function getSavedTtsEnabled(): boolean {
  try {
    return localStorage.getItem(TTS_ENABLED_KEY) === 'on'
  } catch {
    return false
  }
}

export function setSavedTtsEnabled(enabled: boolean): void {
  try { localStorage.setItem(TTS_ENABLED_KEY, enabled ? 'on' : 'off') } catch { /* ignore */ }
}

export function getSavedTtsVoice(): TtsVoiceId {
  try {
    const saved = localStorage.getItem(TTS_VOICE_KEY)
    if (saved && VALID_TTS_VOICE_IDS.has(saved)) return saved as TtsVoiceId
  } catch { /* ignore */ }
  return 'claire'
}

export function setSavedTtsVoice(id: TtsVoiceId): void {
  try { localStorage.setItem(TTS_VOICE_KEY, id) } catch { /* ignore */ }
}

function resolveTtsEndpoint(): string | null {
  if (!features.cloudAI) return null
  const direct = (import.meta.env.VITE_TTS_URL as string | undefined)?.trim()
  const aiUrl = (import.meta.env.VITE_AI_URL as string | undefined)?.trim()
  const raw = direct || aiUrl
  if (raw) {
    try {
      const u = direct ? new URL(direct) : new URL('/tts', raw)
      const securePage = typeof window !== 'undefined' && window.location.protocol === 'https:'
      if (securePage && u.protocol !== 'https:') return null
      if (!['http:', 'https:'].includes(u.protocol)) return null
      return u.toString()
    } catch {
      return null
    }
  }
  if (import.meta.env.DEV) return '/__smart_home/tts'
  return null
}

export function hasCloudTtsEndpoint(): boolean {
  return !!resolveTtsEndpoint()
}

export function hasAnyTTS(): boolean {
  return hasCloudTtsEndpoint() || hasNativeTTS() || (typeof window!=='undefined' && 'speechSynthesis' in window)
}

export function cleanSpeechTranscript(raw: string): string {
  return raw
    .normalize('NFKC')
    .trim()
    .replace(/([\u3400-\u9fff\uf900-\ufaff])[\s\u200b]+(?=[\u3400-\u9fff\uf900-\ufaff\d])/g, '$1')
    .replace(/(\d)[\s\u200b]+(?=[\u3400-\u9fff\uf900-\ufaff%℃°])/g, '$1')
    .replace(/\s+/g, ' ')
}

export function formatSpokenText(raw: string): string {
  return raw
    .replace(/[「」『』【】]/g, '')
    .replace(/\s*·\s*/g, '，')
    .replace(/(-?\d+(?:\.\d+)?)\s*[～~]\s*(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/gi, (_, a: string, b: string) => {
      const fmt = (n: string) => n.startsWith('-') ? `零下${n.slice(1)}` : n
      return `${fmt(a)}到${fmt(b)}度`
    })
    .replace(/(-?\d+(?:\.\d+)?)\s*(?:°C|℃)/gi, (_, n: string) => (n.startsWith('-') ? `零下${n.slice(1)}度` : `${n}度`))
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '百分之$1')
    .replace(/(\d+(?:\.\d+)?)\s*m²/gi, '$1平方米')
    .replace(/PM\s*2\.?5/gi, 'PM二点五')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

// ── Cloud TTS Playback & Smart LRU Cache (SiliconFlow CosyVoice2 with seamless local fallback) ──
const TTS_CACHE_MAX = 40
const ttsAudioCache = new Map<string, ArrayBuffer>()
let playbackCtx: AudioContext | null = null
let activeSource: AudioBufferSourceNode | null = null
let activeAudioEl: HTMLAudioElement | null = null
let activeAudioUrl: string | null = null
let activeTtsAbort: AbortController | null = null
let nativePlayTimer: number | undefined
let speakSeq = 0
let lastCloudTtsNotice: 'ready' | 'unconfigured' | 'fallback' | 'idle' = 'idle'
const cloudTtsListeners = new Set<(state: typeof lastCloudTtsNotice) => void>()

export type TtsPlayState = 'idle' | 'loading' | 'playing'
let ttsPlayState: TtsPlayState = 'idle'
const ttsPlayListeners = new Set<(state: TtsPlayState) => void>()

export function getTtsPlayState(): TtsPlayState {
  return ttsPlayState
}

export function onTtsPlayState(fn: (state: TtsPlayState) => void): () => void {
  ttsPlayListeners.add(fn)
  return () => { ttsPlayListeners.delete(fn) }
}

function setTtsPlayState(next: TtsPlayState) {
  if (ttsPlayState === next) return
  ttsPlayState = next
  for (const fn of ttsPlayListeners) {
    try { fn(next) } catch { /* ignore */ }
  }
}

export function getCloudTtsState() {
  return lastCloudTtsNotice
}

export function onCloudTtsState(fn: (state: typeof lastCloudTtsNotice) => void): () => void {
  cloudTtsListeners.add(fn)
  return () => { cloudTtsListeners.delete(fn) }
}

function setCloudTtsState(next: typeof lastCloudTtsNotice) {
  if (lastCloudTtsNotice === next) return
  lastCloudTtsNotice = next
  for (const fn of cloudTtsListeners) {
    try { fn(next) } catch { /* ignore */ }
  }
}

export function primeAudioPlayback(): void {
  if (typeof window === 'undefined') return
  const w = getSpeechWindow()
  const AudioCtx = w.AudioContext || w.webkitAudioContext
  if (!AudioCtx) return
  try {
    if (!playbackCtx || playbackCtx.state === 'closed') {
      playbackCtx = new AudioCtx()
    }
    if (playbackCtx.state === 'suspended') {
      playbackCtx.resume().catch(() => { /* ignore */ })
    }
  } catch { /* ignore */ }
}

function stopCloudAudio() {
  if (nativePlayTimer !== undefined) {
    window.clearTimeout(nativePlayTimer)
    nativePlayTimer = undefined
  }
  if (activeTtsAbort) {
    activeTtsAbort.abort()
    activeTtsAbort = null
  }
  if (activeSource) {
    try { activeSource.stop() } catch { /* ignore */ }
    try { activeSource.disconnect() } catch { /* ignore */ }
    activeSource = null
  }
  if (activeAudioEl) {
    try { activeAudioEl.pause() } catch { /* ignore */ }
    activeAudioEl.src = ''
    activeAudioEl = null
  }
  if (activeAudioUrl) {
    try { URL.revokeObjectURL(activeAudioUrl) } catch { /* ignore */ }
    activeAudioUrl = null
  }
}

function pickBestLocalVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices?.() ?? []
  if (!voices.length) return null
  const zh = voices.filter(v => /^zh(?:[-_](?:CN|Hans|SG))?/i.test(v.lang))
  if (!zh.length) return null
  const score = (v: SpeechSynthesisVoice): number => {
    const n = `${v.name} ${v.voiceURI}`.toLowerCase()
    if (/xiaoyi|晓伊/.test(n)) return 100
    if (/xiaoxiao|晓晓/.test(n)) return 98
    if (/yunxi|云希|yunyang|云扬/.test(n)) return 92
    if (/natural|neural|online/.test(n)) return 88
    if (/enhanced|premium|siri|tingting|婷婷|meijia|sinji/.test(n)) return 80
    if (/zh[-_]?cn/i.test(v.lang)) return 50
    return 20
  }
  return [...zh].sort((a, b) => score(b) - score(a))[0] ?? null
}

function speakLocalFallback(text: string, seq: number): boolean {
  const native=getNativeTTSBridge()
  if (native) {
    try {
      native.speak(text)
      setTtsPlayState('playing')
      if (nativePlayTimer !== undefined) window.clearTimeout(nativePlayTimer)
      // 原生桥没有结束事件。短句预留启动时间，长句避免在 14 秒时提前开麦。
      const estMs = Math.min(60000, Math.max(1800, 550 + text.length * 255))
      nativePlayTimer = window.setTimeout(() => {
        nativePlayTimer = undefined
        if (seq === speakSeq) setTtsPlayState('idle')
      }, estMs)
      return true
    } catch {
      if (seq === speakSeq) setTtsPlayState('idle')
      return false
    }
  }
  if (typeof window!=='undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
      const utter=new SpeechSynthesisUtterance(text)
      utter.lang='zh-CN'
      utter.rate=1.06
      const best = pickBestLocalVoice()
      if (best) utter.voice = best
      utter.onstart = () => {
        if (seq === speakSeq) setTtsPlayState('playing')
      }
      utter.onend = () => {
        if (seq === speakSeq) setTtsPlayState('idle')
      }
      utter.onerror = () => {
        if (seq === speakSeq) setTtsPlayState('idle')
      }
      setTtsPlayState('playing')
      window.speechSynthesis.speak(utter)
      return true
    } catch {
      if (seq === speakSeq) setTtsPlayState('idle')
      return false
    }
  }
  if (seq === speakSeq) setTtsPlayState('idle')
  return false
}

async function playMp3Buffer(buf: ArrayBuffer, seq: number): Promise<boolean> {
  if (seq !== speakSeq) return true
  const w = getSpeechWindow()
  const AudioCtx = w.AudioContext || w.webkitAudioContext
  if (AudioCtx) {
    try {
      if (!playbackCtx || playbackCtx.state === 'closed') {
        playbackCtx = new AudioCtx()
      }
      if (playbackCtx.state === 'suspended') {
        await playbackCtx.resume()
      }
      // Copy buffer because decodeAudioData detaches the passed ArrayBuffer
      const decoded = await playbackCtx.decodeAudioData(buf.slice(0))
      if (seq !== speakSeq || !playbackCtx) return true
      const source = playbackCtx.createBufferSource()
      source.buffer = decoded
      source.connect(playbackCtx.destination)
      source.onended = () => {
        if (activeSource === source) activeSource = null
        if (seq === speakSeq) setTtsPlayState('idle')
      }
      activeSource = source
      setTtsPlayState('playing')
      source.start(0)
      return true
    } catch {
      // Fall through to HTMLAudioElement fallback
    }
  }

  if (seq !== speakSeq || typeof Audio === 'undefined') return false
  try {
    const blob = new Blob([buf], {type: 'audio/mpeg'})
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    activeAudioEl = audio
    activeAudioUrl = url
    audio.onended = () => {
      if (activeAudioUrl === url) {
        URL.revokeObjectURL(url)
        activeAudioUrl = null
        activeAudioEl = null
      }
      if (seq === speakSeq) setTtsPlayState('idle')
    }
    audio.onerror = () => {
      if (activeAudioUrl === url) {
        URL.revokeObjectURL(url)
        activeAudioUrl = null
        activeAudioEl = null
      }
      if (seq === speakSeq) setTtsPlayState('idle')
    }
    setTtsPlayState('playing')
    await audio.play()
    return true
  } catch {
    stopCloudAudio()
    if (seq === speakSeq) setTtsPlayState('idle')
    return false
  }
}

function cachePut(key: string, buf: ArrayBuffer) {
  if (ttsAudioCache.has(key)) ttsAudioCache.delete(key)
  ttsAudioCache.set(key, buf)
  if (ttsAudioCache.size > TTS_CACHE_MAX) {
    const oldest = ttsAudioCache.keys().next().value
    if (oldest !== undefined) ttsAudioCache.delete(oldest)
  }
}

export function stopSpeaking(): void {
  speakSeq += 1
  stopCloudAudio()
  setTtsPlayState('idle')
  const native=getNativeTTSBridge()
  if (native) {
    try { native.stop() } catch { /* ignore */ }
  }
  if (typeof window!=='undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel() } catch { /* ignore */ }
  }
}

export function speakText(raw: string, voiceOverride?: TtsVoiceId): boolean {
  const text=formatSpokenText(raw)
  if (!text) return false
  stopSpeaking()
  const seq = speakSeq

  const voice = voiceOverride ?? getSavedTtsVoice()
  const endpoint = resolveTtsEndpoint()
  if (voice === 'system' || !endpoint) {
    return speakLocalFallback(text, seq)
  }

  const cacheKey = `${voice}:${text}`
  const cached = ttsAudioCache.get(cacheKey)
  if (cached) {
    setCloudTtsState('ready')
    setTtsPlayState('loading')
    void playMp3Buffer(cached, seq).then(ok => {
      if (!ok && seq === speakSeq) speakLocalFallback(text, seq)
    })
    return true
  }

  setTtsPlayState('loading')
  const controller = new AbortController()
  activeTtsAbort = controller
  void (async () => {
    try {
      const res = await fetch(endpoint, {
        redirect: 'error', credentials: 'omit',
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({text, voice, ...await voiceTicket(endpoint, 'tts')}),
        signal: controller.signal
      })
      if (seq !== speakSeq) return
      const ct = (res.headers.get('content-type') || '').toLowerCase()
      if (res.ok && ct.startsWith('audio/')) {
        const buf = await res.arrayBuffer()
        if (seq !== speakSeq) return
        if (buf.byteLength > 0) {
          cachePut(cacheKey, buf)
          setCloudTtsState('ready')
          const played = await playMp3Buffer(buf, seq)
          if (!played && seq === speakSeq) speakLocalFallback(text, seq)
          return
        }
      } else if (ct.includes('application/json')) {
        const meta = await res.json().catch(() => null) as {reason?: string} | null
        if (meta?.reason === 'missing_tts_api_key') {
          setCloudTtsState('unconfigured')
        } else {
          setCloudTtsState('fallback')
        }
      } else {
        setCloudTtsState('fallback')
      }
    } catch {
      if (seq !== speakSeq) return
      setCloudTtsState('fallback')
    } finally {
      if (activeTtsAbort === controller) activeTtsAbort = null
    }
    if (seq === speakSeq) speakLocalFallback(text, seq)
  })()

  return true
}

const ZERO_BARS = [0, 0, 0, 0, 0]
const BAR_WEIGHTS = [0.64, 0.88, 1.0, 0.88, 0.64] as const

function normalizeExternalVolume(raw: number): number {
  if (!Number.isFinite(raw)) return 0
  if (raw < 0) {
    // dBFS-style input (e.g. -60..0)
    return Math.min(1, Math.max(0, (raw + 55) / 48))
  }
  if (raw > 1) {
    // Percentage-style input (e.g. 0..100)
    return Math.min(1, raw / 100)
  }
  return Math.min(1, Math.max(0, raw))
}

interface CadenceMeter {
  pulse: (intensity?: number) => void
  setDirectLevel: (raw: number) => void
  stop: () => void
}

function createCadenceMeter(onSample: (level: number, bars: number[]) => void): CadenceMeter {
  let stopped = false
  let raf = 0
  let energy = 0.08
  let directTarget: number | null = null
  let smoothLevel = 0
  const smoothBars = [0, 0, 0, 0, 0]
  const startedAt = performance.now()
  let lastEmit = 0

  function frame(now: number) {
    if (stopped) return
    raf = window.requestAnimationFrame(frame)
    if (now - lastEmit < 32) return
    lastEmit = now

    const t = (now - startedAt) / 1000
    let targetLevel: number
    if (directTarget !== null) {
      targetLevel = directTarget
      directTarget *= 0.92
    } else {
      energy = Math.max(0.06, energy * 0.91)
      const idleBreath = 0.04 + 0.04 * (0.5 + 0.5 * Math.sin(t * 3.1))
      targetLevel = Math.max(idleBreath, energy)
    }

    const alpha = targetLevel > smoothLevel ? 0.42 : 0.16
    smoothLevel += (targetLevel - smoothLevel) * alpha

    const bars = BAR_WEIGHTS.map((w, idx) => {
      const ripple = 0.72 + 0.28 * Math.sin(t * (7.2 + idx * 1.4) + idx * 1.25)
      const target = Math.min(1, smoothLevel * w * (0.78 + 0.42 * ripple))
      const ba = target > smoothBars[idx]! ? 0.45 : 0.18
      smoothBars[idx] = smoothBars[idx]! + (target - smoothBars[idx]!) * ba
      return smoothBars[idx]!
    })
    onSample(smoothLevel, bars)
  }

  raf = window.requestAnimationFrame(frame)

  return {
    pulse(intensity = 0.82) {
      if (stopped) return
      directTarget = null
      energy = Math.max(energy, Math.min(1, intensity))
    },
    setDirectLevel(raw: number) {
      if (stopped) return
      directTarget = normalizeExternalVolume(raw)
    },
    stop() {
      if (stopped) return
      stopped = true
      if (raf) {
        window.cancelAnimationFrame(raf)
        raf = 0
      }
    }
  }
}

interface MicMeter {
  stop: () => void
}

function createMicMeter(
  onSample: (level: number, bars: number[]) => void,
  onReady: () => void
): MicMeter {
  const w = getSpeechWindow()
  const AudioCtx = w.AudioContext || w.webkitAudioContext
  if (!AudioCtx || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {stop() {}}
  }

  let stopped = false
  let raf = 0
  let stream: MediaStream | null = null
  let ctx: AudioContext | null = null
  let source: MediaStreamAudioSourceNode | null = null
  let analyser: AnalyserNode | null = null

  try {
    ctx = new AudioCtx()
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => { /* ignore */ })
    }
  } catch {
    return {stop() {}}
  }

  function release() {
    if (raf) {
      window.cancelAnimationFrame(raf)
      raf = 0
    }
    if (source) {
      try { source.disconnect() } catch { /* ignore */ }
      source = null
    }
    analyser = null
    if (stream) {
      for (const track of stream.getTracks()) {
        try { track.stop() } catch { /* ignore */ }
      }
      stream = null
    }
    if (ctx) {
      const c = ctx
      ctx = null
      c.close().catch(() => { /* ignore */ })
    }
  }

  navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  }).then(mediaStream => {
    if (stopped || !ctx) {
      for (const track of mediaStream.getTracks()) {
        try { track.stop() } catch { /* ignore */ }
      }
      return
    }
    stream = mediaStream
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => { /* ignore */ })
    }
    source = ctx.createMediaStreamSource(mediaStream)
    analyser = ctx.createAnalyser()
    analyser.fftSize = 256
    analyser.smoothingTimeConstant = 0.62
    source.connect(analyser)

    const timeBuf = new Uint8Array(analyser.fftSize)
    const freqBuf = new Uint8Array(analyser.frequencyBinCount)
    // Symmetric vocal-band slices across ~180Hz..3300Hz (center holds primary voice formants)
    const bandRanges: readonly [number, number][] = [
      [7, 12],
      [1, 3],
      [3, 7],
      [4, 9],
      [10, 18]
    ]
    let noiseFloor = 0.012
    let smoothLevel = 0
    const smoothBars = [0, 0, 0, 0, 0]
    let lastEmit = 0

    onReady()

    function loop(now: number) {
      if (stopped || !analyser) return
      raf = window.requestAnimationFrame(loop)
      if (now - lastEmit < 28) return
      lastEmit = now

      analyser.getByteTimeDomainData(timeBuf)
      let sumSq = 0
      for (let i = 0; i < timeBuf.length; i++) {
        const sample = (timeBuf[i]! - 128) / 128
        sumSq += sample * sample
      }
      const rms = Math.sqrt(sumSq / timeBuf.length)

      // Adaptive noise floor: settles down fast in silence, tracks steady room hum slowly
      if (rms < noiseFloor) {
        noiseFloor += (rms - noiseFloor) * 0.16
      } else if (rms < noiseFloor * 2.1) {
        noiseFloor += (rms - noiseFloor) * 0.012
      }
      const above = Math.max(0, rms - noiseFloor * 1.15)
      const rawLevel = Math.min(1, Math.pow(above / 0.13, 0.66))
      const lvAlpha = rawLevel > smoothLevel ? 0.45 : 0.17
      smoothLevel += (rawLevel - smoothLevel) * lvAlpha

      analyser.getByteFrequencyData(freqBuf)
      const bars = bandRanges.map(([lo, hi], idx) => {
        let sum = 0
        const end = Math.min(hi, freqBuf.length - 1)
        for (let b = lo; b <= end; b++) sum += freqBuf[b]!
        const avg = sum / Math.max(1, end - lo + 1) / 255
        const shaped = Math.min(1, Math.pow(Math.max(0, avg - 0.06) / 0.62, 0.78))
        const target = Math.min(1, (smoothLevel * 0.52 + shaped * 0.62) * BAR_WEIGHTS[idx]!)
        const ba = target > smoothBars[idx]! ? 0.48 : 0.2
        smoothBars[idx] = smoothBars[idx]! + (target - smoothBars[idx]!) * ba
        return smoothBars[idx]!
      })

      onSample(smoothLevel, bars)
    }

    raf = window.requestAnimationFrame(loop)
  }).catch(() => {
    release()
  })

  return {
    stop() {
      if (stopped) return
      stopped = true
      release()
    }
  }
}

function startNativeSession(bridge: SuishoukaiSpeechBridge, callbacks: SpeechCallbacks, lang: string): SpeechSession {
  const w=getSpeechWindow()
  let closed=false
  let stopTimer: number | undefined
  const cadence = callbacks.onVolume ? createCadenceMeter(callbacks.onVolume) : null

  function stopVolume() {
    if (cadence) cadence.stop()
    callbacks.onVolume?.(0, [...ZERO_BARS])
  }

  function cleanup() {
    if (closed) return
    closed=true
    stopVolume()
    if (stopTimer!==undefined) {
      window.clearTimeout(stopTimer)
      stopTimer=undefined
    }
    if (w.__qiguangSpeechEvent===dispatch) delete w.__qiguangSpeechEvent
    window.removeEventListener('suishoukai-speech', onCustomEvent)
  }

  function finish() {
    if (closed) return
    cleanup()
    callbacks.onEnd()
  }

  function dispatch(raw: NativeSpeechEvent) {
    if (closed || !raw || typeof raw!=='object') return
    switch (raw.type) {
      case 'start':
        callbacks.onStart?.()
        break
      case 'volume':
        if (typeof raw.level === 'number') cadence?.setDirectLevel(raw.level)
        break
      case 'partial':
        if (typeof raw.text==='string') {
          cadence?.pulse(0.76)
          callbacks.onPartial(cleanSpeechTranscript(raw.text))
        }
        break
      case 'final':
        if (typeof raw.text==='string') {
          cadence?.pulse(0.88)
          callbacks.onFinal(cleanSpeechTranscript(raw.text))
        }
        break
      case 'error':
        cleanup()
        callbacks.onError(raw.code || 'internal', raw.message)
        break
      case 'end':
        finish()
        break
    }
  }

  function onCustomEvent(event: Event) {
    const detail=(event as CustomEvent<NativeSpeechEvent>).detail
    if (detail) dispatch(detail)
  }

  w.__qiguangSpeechEvent=dispatch
  window.addEventListener('suishoukai-speech', onCustomEvent)

  try {
    bridge.start(lang)
  } catch (err) {
    cleanup()
    throw err
  }

  return {
    source: 'native',
    stop() {
      if (closed) return
      stopVolume()
      try { bridge.stop() } catch { finish(); return }
      // Safety net in case the native engine already ended without emitting `end`.
      if (stopTimer!==undefined) window.clearTimeout(stopTimer)
      stopTimer=window.setTimeout(() => {
        finish()
      }, 3000)
    },
    cancel() {
      if (closed) return
      cleanup()
      try { bridge.cancel() } catch { /* ignore */ }
    }
  }
}

function startWebSession(callbacks: SpeechCallbacks, lang: string): SpeechSession {
  const w=getSpeechWindow()
  const Ctor=w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) throw new Error('unsupported')

  const engine = getSpeechEngineInfo()
  let closed=false
  let gotResult=false
  let stopTimer: number | undefined
  let micReady=false
  let cadence = callbacks.onVolume ? createCadenceMeter(callbacks.onVolume) : null
  const mic = callbacks.onVolume
    ? createMicMeter(
        callbacks.onVolume,
        () => {
          micReady = true
          if (cadence) {
            cadence.stop()
            cadence = null
          }
        }
      )
    : null

  function stopMeters() {
    mic?.stop()
    if (cadence) {
      cadence.stop()
      cadence = null
    }
    callbacks.onVolume?.(0, [...ZERO_BARS])
  }

  const rec=new Ctor()
  rec.lang=lang
  rec.interimResults=true
  rec.continuous=false
  rec.maxAlternatives=1

  function clearStopTimer() {
    if (stopTimer!==undefined) {
      window.clearTimeout(stopTimer)
      stopTimer=undefined
    }
  }

  rec.onresult=(event) => {
    if (closed) return
    let combined=''
    for (let i=0; i<event.results.length; i++) {
      const res=event.results[i]
      if (res?.[0]?.transcript) combined+=res[0].transcript
    }
    const text=cleanSpeechTranscript(combined)
    if (!text) return
    gotResult=true
    if (!micReady) cadence?.pulse(0.8)
    if (event.results[event.results.length - 1]?.isFinal) {
      callbacks.onFinal(text)
    } else {
      callbacks.onPartial(text)
    }
  }

  rec.onerror=(event) => {
    if (closed) return
    clearStopTimer()
    stopMeters()
    const code = event.error || 'internal'
    callbacks.onError(code, code === 'network' ? engine.networkHint : undefined)
  }

  rec.onend=() => {
    if (closed) return
    closed=true
    clearStopTimer()
    stopMeters()
    callbacks.onEnd()
  }

  try {
    rec.start()
  } catch (err) {
    closed=true
    stopMeters()
    throw err
  }

  return {
    source: 'web',
    stop() {
      if (closed) return
      stopMeters()
      try {
        rec.stop()
      } catch {
        closed=true
        clearStopTimer()
        callbacks.onEnd()
        return
      }
      // Safety net: if Chrome's Google speech backend hangs silently after stop(), avoid getting stuck forever.
      clearStopTimer()
      stopTimer=window.setTimeout(() => {
        if (closed) return
        closed=true
        try { rec.abort() } catch { /* ignore */ }
        if (!gotResult && engine.kind === 'chrome') {
          callbacks.onError('network', engine.networkHint)
        } else {
          callbacks.onEnd()
        }
      }, 2500)
    },
    cancel() {
      if (closed) return
      closed=true
      clearStopTimer()
      stopMeters()
      try { rec.abort() } catch { /* ignore */ }
    }
  }
}

export function startSpeechSession(callbacks: SpeechCallbacks, lang = 'zh-CN'): SpeechSession {
  const nativeBridge=getNativeSpeechBridge()
  if (nativeBridge) return startNativeSession(nativeBridge, callbacks, lang)
  return startWebSession(callbacks, lang)
}
