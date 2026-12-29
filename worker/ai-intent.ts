import {resolveFeatures} from '../src/featurePolicy'
import {parseIntentWithLlm, type AiIntentRequest, type LlmEnv} from '../server/llmIntent'

interface WorkerEnv extends LlmEnv {
  ALLOWED_ORIGIN?: string
  QIGUANG_EDITION?: string
  QIGUANG_GRANTS?: string
}

const DEFAULT_ORIGIN = 'https://otb-china.github.io'
const MAX_BODY_BYTES = 32 * 1024

function resolveAllowedOrigin(request: Request, env: WorkerEnv): string | null {
  const origin = request.headers.get('Origin') || ''
  if (!origin) return null
  const allowed = (env.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  if (allowed.includes(origin)) return origin
  return null
}

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    ...(origin ? {'Access-Control-Allow-Origin': origin, Vary: 'Origin'} : {}),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store'
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (!resolveFeatures(env.QIGUANG_EDITION, env.QIGUANG_GRANTS).cloudAI) {
      return new Response(null, {status:403})
    }
    const allowedOrigin = resolveAllowedOrigin(request, env)
    const headers = corsHeaders(allowedOrigin)

    if (request.method === 'OPTIONS') {
      return new Response(null, {status: allowedOrigin ? 204 : 403, headers})
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ok: false, fallback: true, reason: 'method_not_allowed'}), {
        status: 405,
        headers: {...headers, 'Content-Type': 'application/json; charset=utf-8'}
      })
    }

    if (!allowedOrigin) {
      return new Response(JSON.stringify({ok: false, fallback: true, reason: 'forbidden_origin'}), {
        status: 403,
        headers: {...headers, 'Content-Type': 'application/json; charset=utf-8'}
      })
    }

    const len = Number(request.headers.get('Content-Length') || '0')
    if (len > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ok: false, fallback: true, reason: 'payload_too_large'}), {
        status: 413,
        headers: {...headers, 'Content-Type': 'application/json; charset=utf-8'}
      })
    }

    try {
      const raw = await request.text()
      if (raw.length > MAX_BODY_BYTES) {
        return new Response(JSON.stringify({ok: false, fallback: true, reason: 'payload_too_large'}), {
          status: 413,
          headers: {...headers, 'Content-Type': 'application/json; charset=utf-8'}
        })
      }
      const parsed = JSON.parse(raw) as AiIntentRequest
      const result = await parseIntentWithLlm(parsed, env)
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: {...headers, 'Content-Type': 'application/json; charset=utf-8'}
      })
    } catch {
      return new Response(JSON.stringify({ok: false, fallback: true, reason: 'bad_request'}), {
        status: 400,
        headers: {...headers, 'Content-Type': 'application/json; charset=utf-8'}
      })
    }
  }
}
