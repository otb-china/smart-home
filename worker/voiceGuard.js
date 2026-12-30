// Dashboard embeds this block verbatim. Checked by tests/voice-security.mjs.
const recentTickets = new Map()
const budgets = new Map()
function takeVoiceSlot(key, max, now) {
  const start = Math.floor(now / 60)
  if (budgets.size >= 2048) {
    for (const [name, row] of budgets) if (row.start !== start) budgets.delete(name)
    if (budgets.size >= 2048 && !budgets.has(key)) return false
  }
  let row = budgets.get(key)
  if (!row || row.start !== start) budgets.set(key, row = {start, count: 0})
  return ++row.count <= max
}

function decodeVoicePart(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
}

async function voiceGuard(request, env, scope, headers) {
  const deny = status => new Response(null, {status, headers})
  const now = Math.floor(Date.now() / 1000)
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  if (!takeVoiceSlot('ip:' + ip, 60, now)) return deny(429)
  if (!env.VOICE_PUBLIC_KEY) return deny(503)
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return deny(415)
  const limit = scope === 'tts' ? 4096 : 32768
  if (Number(request.headers.get('content-length')) > limit) return deny(413)
  try {
    const reader = request.body.getReader()
    const buffer = new Uint8Array(limit)
    let size = 0
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      if (size + value.length > limit) {
        void reader.cancel()
        return deny(413)
      }
      buffer.set(value, size)
      size += value.length
    }
    const decoder = new TextDecoder()
    const body = JSON.parse(decoder.decode(buffer.subarray(0, size)))
    const token = body?.voiceTicket
    if (typeof token !== 'string' || token.length > 768 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return deny(401)
    const [h, p, sig] = token.split('.')
    const json = part => JSON.parse(decoder.decode(decodeVoicePart(part)))
    if (json(h).alg !== 'ES256') return deny(401)
    const key = await crypto.subtle.importKey('spki', decodeVoicePart(env.VOICE_PUBLIC_KEY.trim()),
      {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify'])
    if (!await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, key, decodeVoicePart(sig),
      new TextEncoder().encode(h + '.' + p))) return deny(401)
    const c = json(p)
    if (c.iss !== 'qiguang-ha' || c.aud !== 'qiguang-voice' || c.scope !== scope ||
        !Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp) || c.iat > now + 5 ||
        c.exp <= now || c.exp <= c.iat || c.exp - c.iat > 45 || typeof c.jti !== 'string' || !c.jti) return deny(401)
    for (const [id, expiry] of recentTickets) if (expiry <= now) recentTickets.delete(id)
    if (recentTickets.has(c.jti)) return deny(401)
    if (!takeVoiceSlot(scope, scope === 'tts' ? 30 : 15, now)) return deny(429)
    recentTickets.set(c.jti, c.exp)
    if (env.VOICE_LIMIT && !(await env.VOICE_LIMIT.limit({key: scope})).success) return deny(429)
    delete body.voiceTicket
    return body
  } catch {
    return deny(401)
  }
}
export {voiceGuard}
