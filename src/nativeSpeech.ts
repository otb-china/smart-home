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
  | {type: 'error', code: string, message?: string}
  | {type: 'end'}

export interface SpeechCallbacks {
  onStart?: () => void
  onPartial: (text: string) => void
  onFinal: (text: string) => void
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

export function hasAnyTTS(): boolean {
  return hasNativeTTS() || (typeof window!=='undefined' && 'speechSynthesis' in window)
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

export function stopSpeaking(): void {
  const native=getNativeTTSBridge()
  if (native) {
    try { native.stop() } catch { /* ignore */ }
  }
  if (typeof window!=='undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel() } catch { /* ignore */ }
  }
}

export function speakText(raw: string): boolean {
  const text=formatSpokenText(raw)
  if (!text) return false
  const native=getNativeTTSBridge()
  if (native) {
    try {
      native.speak(text)
      return true
    } catch {
      return false
    }
  }
  if (typeof window!=='undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
      const utter=new SpeechSynthesisUtterance(text)
      utter.lang='zh-CN'
      utter.rate=1.08
      window.speechSynthesis.speak(utter)
      return true
    } catch {
      return false
    }
  }
  return false
}

function startNativeSession(bridge: SuishoukaiSpeechBridge, callbacks: SpeechCallbacks, lang: string): SpeechSession {
  const w=getSpeechWindow()
  let closed=false
  let stopTimer: number | undefined

  function cleanup() {
    if (closed) return
    closed=true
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
      case 'partial':
        if (typeof raw.text==='string') callbacks.onPartial(raw.text)
        break
      case 'final':
        if (typeof raw.text==='string') callbacks.onFinal(raw.text)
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

  let closed=false
  const rec=new Ctor()
  rec.lang=lang
  rec.interimResults=true
  rec.continuous=false
  rec.maxAlternatives=1

  rec.onresult=(event) => {
    if (closed) return
    let combined=''
    for (let i=0; i<event.results.length; i++) {
      const res=event.results[i]
      if (res?.[0]?.transcript) combined+=res[0].transcript
    }
    const text=combined.trim()
    if (!text) return
    if (event.results[event.results.length - 1]?.isFinal) {
      callbacks.onFinal(text)
    } else {
      callbacks.onPartial(text)
    }
  }

  rec.onerror=(event) => {
    if (closed) return
    callbacks.onError(event.error || 'internal')
  }

  rec.onend=() => {
    if (closed) return
    closed=true
    callbacks.onEnd()
  }

  rec.start()

  return {
    source: 'web',
    stop() {
      if (closed) return
      try { rec.stop() } catch { closed=true; callbacks.onEnd() }
    },
    cancel() {
      if (closed) return
      closed=true
      try { rec.abort() } catch { /* ignore */ }
    }
  }
}

export function startSpeechSession(callbacks: SpeechCallbacks, lang = 'zh-CN'): SpeechSession {
  const nativeBridge=getNativeSpeechBridge()
  if (nativeBridge) return startNativeSession(nativeBridge, callbacks, lang)
  return startWebSession(callbacks, lang)
}
