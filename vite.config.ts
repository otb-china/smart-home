import {createMiotProbe} from './miotLink'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

const run = promisify(execFile)
async function networkId() {
  if (process.platform !== 'darwin') return ''
  const route = await run('/sbin/route', ['-n','get','default'], {timeout:1500})
  const gateway = route.stdout.match(/gateway: (\d+\.\d+\.\d+\.\d+)/)?.[1]
  if (!gateway) return ''
  const arp = await run('/usr/sbin/arp', ['-n',gateway], {timeout:1500})
  const mac = arp.stdout.match(/at ([0-9a-f:]+) on /)?.[1]
  return mac ? createHash('sha256').update('smart-home-v1:'+mac).digest('hex') : ''
}

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'local-network-label',
      apply: 'serve',
      configureServer(server) {
        const env = loadEnv(server.config.mode, server.config.root, 'SMART_HOME_')
        const office = env.SMART_HOME_OFFICE
        const probe = createMiotProbe(env.SMART_HOME_UTM_ID)
        server.middlewares.use('/__smart_home/network', async (req,res) => {
          if (req.method !== 'GET' || req.socket.remoteAddress !== '127.0.0.1' ||
              !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.writeHead(403).end()
            return
          }
          const [id,link] = await Promise.all([networkId().catch(() => ''),probe()])
          res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'})
          res.end(JSON.stringify({id,link,office:!!id && id===office}))
        })
      },
    },
  ],
  server: {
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
