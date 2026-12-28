import {readFile} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {gateway} from './gateway.mjs'
import {monitor} from './snapshot.mjs'
import {payload} from './publish.mjs'

async function run() {
  const {password}=JSON.parse(await readFile('/data/options.json','utf8'))
  const token=process.env.SUPERVISOR_TOKEN
  if(!password || !token) {
    console.log('请在应用配置中填写普通 user 密码，保存并启动。')
    return
  }
  // 浏览器进程不继承 Supervisor 凭据，先读取配置再降权。
  process.setgroups([])
  process.setgid('node')
  process.setuid('node')
  const browser=await chromium.launch({executablePath:'/usr/bin/chromium',
    headless:true,env:{PATH:process.env.PATH,HOME:'/tmp',LANG:'C.UTF-8'}})
  try {
    const client=await gateway(browser)
    const check=monitor()
    let lastLogin=0
    async function login() {
      lastLogin=Date.now()
      await client.login(password)
      console.log('已进入普通账户状态页')
    }
    await login()
    for(;;) {
      if(await client.page.locator('#normalphoto').isVisible()) {
        if(Date.now()-lastLogin<900000) throw Error()
        await login()
      }
      const data=await client.sample()
      const body=JSON.stringify(payload(data,check(data)))
      try {
        const response=await fetch('http://supervisor/core/api/states/sensor.qiguang_fttr',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body})
        if(!response.ok) throw Error()
        await response.text()
        console.log('已同步家庭网络状态')
      } catch {
        console.warn('HA 暂不可用，本轮未同步')
      }
      await sleep(120000)
    }
  } finally {
    await browser.close()
  }
}
run().catch(()=>console.error('已停止采集，请检查家庭网关连接、普通账号和应用配置。'))
