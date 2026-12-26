export interface TtsEnv {
  TTS_API_KEY?: string
  TTS_BASE_URL?: string
  TTS_MODEL?: string
  TTS_VOICE?: string
}

export interface TtsRequest {
  text?: unknown
  voice?: unknown
  speed?: unknown
}

export type TtsResult =
  | {ok: true, audio: ArrayBuffer, contentType: string, voice: string}
  | {ok: false, status: number, reason: string}

export const DEFAULT_TTS_BASE_URL = 'https://api.siliconflow.cn/v1'
export const DEFAULT_TTS_MODEL = 'FunAudioLLM/CosyVoice2-0.5B'
export const DEFAULT_TTS_VOICE = 'claire'

export const ALLOWED_TTS_VOICES = new Set([
  'claire',
  'diana',
  'anna',
  'bella',
  'charles',
  'alex',
  'david',
  'benjamin'
])

function isAllowedBaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:') return true
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true
    return false
  } catch {
    return false
  }
}

function resolveVoiceParam(requested: unknown, model: string, envDefault?: string): string {
  if (typeof requested === 'string') {
    const key = requested.trim().toLowerCase()
    if (ALLOWED_TTS_VOICES.has(key)) {
      return `${model}:${key}`
    }
  }
  const configured = envDefault?.trim()
  if (configured) {
    return configured.includes(':') ? configured : `${model}:${configured}`
  }
  return `${model}:${DEFAULT_TTS_VOICE}`
}

export async function synthesizeSpeechWithSiliconFlow(
  req: TtsRequest,
  env: TtsEnv
): Promise<TtsResult> {
  const apiKey = env.TTS_API_KEY?.trim() || ''
  if (!apiKey) {
    return {ok: false, status: 200, reason: 'missing_tts_api_key'}
  }

  const baseUrl = (env.TTS_BASE_URL?.trim() || DEFAULT_TTS_BASE_URL).replace(/\/+$/, '')
  if (!isAllowedBaseUrl(baseUrl)) {
    return {ok: false, status: 200, reason: 'invalid_base_url'}
  }

  const text = typeof req.text === 'string' ? req.text.trim().slice(0, 200) : ''
  if (!text) {
    return {ok: false, status: 400, reason: 'empty_text'}
  }

  const model = env.TTS_MODEL?.trim() || DEFAULT_TTS_MODEL
  const voice = resolveVoiceParam(req.voice, model, env.TTS_VOICE)
  const rawSpeed = typeof req.speed === 'number' ? req.speed : 1.04
  const speed = Number.isFinite(rawSpeed) ? Math.min(1.5, Math.max(0.7, rawSpeed)) : 1.04

  try {
    const upstream = await fetch(`${baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        input: text,
        voice,
        response_format: 'mp3',
        sample_rate: 32000,
        speed,
        gain: 0
      }),
      signal: AbortSignal.timeout(8000)
    })

    if (!upstream.ok) {
      return {ok: false, status: 200, reason: `upstream_http_${upstream.status}`}
    }

    const audio = await upstream.arrayBuffer()
    if (!audio.byteLength) {
      return {ok: false, status: 200, reason: 'empty_audio'}
    }

    const contentType = upstream.headers.get('content-type') || 'audio/mpeg'
    return {ok: true, audio, contentType, voice}
  } catch {
    return {ok: false, status: 200, reason: 'request_failed'}
  }
}
