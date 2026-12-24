import {createMiotProbe} from './miotLink'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'local-miot-link',
      apply: 'serve',
      configureServer(server) {
        const env = loadEnv(server.config.mode, server.config.root, 'SMART_HOME_')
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
