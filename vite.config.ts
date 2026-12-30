import {resolveFeatures} from './src/featurePolicy'
import {createMiotProbe} from './miotLink'
import {parseIntentWithLlm, type AiIntentRequest} from './server/llmIntent'
import {synthesizeSpeechWithSiliconFlow, type TtsRequest} from './server/tts'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {rename, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type UserConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const appVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {version?: string}).version || '1.0.0'

export default defineConfig(({command, mode}) => {
  const settings = loadEnv(mode, process.cwd(), 'QIGUANG_')
  const edition = settings.QIGUANG_EDITION ?? (command === 'serve' ? 'personal' : 'commercial')
  if (!['personal','commercial'].includes(edition)) throw new Error('未知的栖光部署版本')
  return siteConfig(resolveFeatures(edition, settings.QIGUANG_GRANTS))
})

const siteConfig = (features: ReturnType<typeof resolveFeatures>): UserConfig => ({
  define: {
    __QG_FEATURES__: JSON.stringify(features),
    __APP_VERSION__: JSON.stringify(appVersion)
  },
  plugins: [
    vue(),
    {
      name: 'local-miot-link',
      apply: 'serve',
      configureServer(server) {
        const calls = new Map<string, number[]>()
        server.middlewares.use('/__smart_home', (req, res, next) => {
          res.setHeader('Cache-Control', 'no-store')
          if (req.method !== 'POST') return next()
          if (req.headers.origin !== 'http://' + req.headers.host ||
              !req.headers['content-type']?.startsWith('application/json')) {
            res.writeHead(403).end()
            return
          }
          const route = req.url?.split('?')[0] || ''
          if (route === '/ai-intent' || route === '/tts') {
            const now = Date.now()
            const recent = (calls.get(route) || []).filter(t => now - t < 60000)
            if (recent.length >= (route === '/tts' ? 30 : 15)) {
              res.writeHead(429).end()
              return
            }
            calls.set(route, [...recent, now])
          }
          next()
        })
        const env = loadEnv(server.config.mode, server.config.root, 'SMART_HOME_')
        const llmFileEnv = loadEnv(server.config.mode, server.config.root, 'LLM_')
        const llmEnv = {
          LLM_BASE_URL: llmFileEnv.LLM_BASE_URL || process.env.LLM_BASE_URL,
          LLM_API_KEY: llmFileEnv.LLM_API_KEY || process.env.LLM_API_KEY,
          LLM_MODEL: llmFileEnv.LLM_MODEL || process.env.LLM_MODEL
        }
        const ttsFileEnv = loadEnv(server.config.mode, server.config.root, 'TTS_')
        const ttsEnv = {
          TTS_BASE_URL: ttsFileEnv.TTS_BASE_URL || process.env.TTS_BASE_URL,
          TTS_API_KEY: ttsFileEnv.TTS_API_KEY || process.env.TTS_API_KEY,
          TTS_MODEL: ttsFileEnv.TTS_MODEL || process.env.TTS_MODEL,
          TTS_VOICE: ttsFileEnv.TTS_VOICE || process.env.TTS_VOICE
        }
        const probe = createMiotProbe(env.SMART_HOME_UTM_ID)
        server.middlewares.use('/__smart_home/network', async (req,res) => {
          if (req.method !== 'GET' || req.socket.remoteAddress !== '127.0.0.1' ||
              !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.writeHead(403).end()
            return
          }
          const link = await probe()
          res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'})
          res.end(JSON.stringify({link}))
        })
        server.middlewares.use('/__smart_home/image-proxy', async (req, res) => {
          const remote = req.socket.remoteAddress ?? ''
          const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
          if (req.method !== 'GET' || !isLocal ||
              !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.writeHead(403).end()
            return
          }
          try {
            const parsedReq = new URL(req.url ?? '', 'http://127.0.0.1')
            const targetRaw = parsedReq.searchParams.get('url') ?? ''
            const target = new URL(targetRaw)
            const host = target.hostname.toLowerCase()
            const allowedHost = host === 'ha.otblab.cc' || host.endsWith('.local') ||
              /^192\.168\.\d+\.\d+$/.test(host) || /^10\.\d+\.\d+\.\d+$/.test(host) ||
              /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) || host === '127.0.0.1' || host === 'localhost'
            if (!['http:', 'https:'].includes(target.protocol) || !allowedHost || !target.pathname.startsWith('/api/image_proxy/image.')) {
              res.writeHead(400).end()
              return
            }
            const upstream = await fetch(target.toString(), {redirect: 'error'})
            const ct = (upstream.headers.get('content-type') ?? '').toLowerCase()
            if (!upstream.ok || !ct.startsWith('image/')) {
              res.writeHead(upstream.ok ? 415 : upstream.status).end()
              return
            }
            const buf = Buffer.from(await upstream.arrayBuffer())
            res.writeHead(200, {'Content-Type': ct, 'Cache-Control': 'no-store'})
            res.end(buf)
          } catch {
            res.writeHead(502).end()
          }
        })
        server.middlewares.use('/__smart_home/dev-snapshot', (req, res) => {
          const remote = req.socket.remoteAddress ?? ''
          const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
          if (req.method !== 'POST' || !isLocal ||
              !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.writeHead(403).end()
            return
          }
          const chunks: Buffer[] = []
          let bytes = 0
          const MAX_BYTES = 4 * 1024 * 1024
          req.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > MAX_BYTES) {
              res.writeHead(413).end()
              req.destroy()
              return
            }
            chunks.push(chunk)
          })
          req.on('end', async () => {
            if (res.writableEnded) return
            try {
              const raw = Buffer.concat(chunks).toString('utf8')
              const parsed = JSON.parse(raw) as {devices?: unknown[]}
              const outPath = resolve(server.config.root, '.dev-ha-snapshot.local.json')
              const temp = outPath + '.' + randomUUID() + '.local'
              await writeFile(temp, JSON.stringify(parsed, null, 2), {flag:'wx', mode:0o600})
              await rename(temp, outPath)
              res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'})
              res.end(JSON.stringify({ok: true, count: Array.isArray(parsed.devices) ? parsed.devices.length : 0}))
            } catch {
              res.writeHead(400, {'Content-Type':'application/json'}).end(JSON.stringify({ok: false}))
            }
          })
        })
        server.middlewares.use('/__smart_home/ai-intent', (req, res) => {
          if (!features.cloudAI) { res.statusCode = 403; res.end(); return }
          const remote = req.socket.remoteAddress ?? ''
          const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
          if (req.method !== 'POST' || !isLocal ||
              !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.writeHead(403).end()
            return
          }
          const chunks: Buffer[] = []
          let bytes = 0
          const MAX_BYTES = 32 * 1024
          req.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > MAX_BYTES) {
              res.writeHead(413).end()
              req.destroy()
              return
            }
            chunks.push(chunk)
          })
          req.on('end', async () => {
            if (res.writableEnded) return
            try {
              const raw = Buffer.concat(chunks).toString('utf8')
              const parsed = JSON.parse(raw) as AiIntentRequest
              const result = await parseIntentWithLlm(parsed, llmEnv)
              res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
              res.end(JSON.stringify(result))
            } catch {
              res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'})
                .end(JSON.stringify({ok: false, fallback: true, reason: 'bad_request'}))
            }
          })
        })
        server.middlewares.use('/__smart_home/tts', (req, res) => {
          if (!features.cloudAI) { res.statusCode = 403; res.end(); return }
          const remote = req.socket.remoteAddress ?? ''
          const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
          if (!isLocal ||
              !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.writeHead(403).end()
            return
          }
          if (req.method === 'GET') {
            res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
            res.end(JSON.stringify({ok: true, configured: Boolean(ttsEnv.TTS_API_KEY?.trim())}))
            return
          }
          if (req.method !== 'POST') {
            res.writeHead(405).end()
            return
          }
          const chunks: Buffer[] = []
          let bytes = 0
          const MAX_BYTES = 4 * 1024
          req.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > MAX_BYTES) {
              res.writeHead(413).end()
              req.destroy()
              return
            }
            chunks.push(chunk)
          })
          req.on('end', async () => {
            if (res.writableEnded) return
            try {
              const raw = Buffer.concat(chunks).toString('utf8')
              const parsed = JSON.parse(raw) as TtsRequest
              const result = await synthesizeSpeechWithSiliconFlow(parsed, ttsEnv)
              if (result.ok) {
                res.writeHead(200, {
                  'Content-Type': result.contentType,
                  'Cache-Control': 'no-store'
                })
                res.end(Buffer.from(result.audio))
              } else {
                res.writeHead(result.status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
                res.end(JSON.stringify({ok: false, fallback: true, reason: result.reason}))
              }
            } catch {
              res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'})
                .end(JSON.stringify({ok: false, fallback: true, reason: 'bad_request'}))
            }
          })
        })
      },
    },
  ],
  server: {
    fs: {deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.dev-ha-snapshot.local.json*', '**/*.bundle', '**/*.bak']},
    host: '127.0.0.1', // 仅本机测试
    port: 5186,      // 指定端口号(可选)
  },
  base: './',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
  },
  build: {
    outDir: "docs",
  },
})
