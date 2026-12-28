import {chromium} from 'playwright-core'
import {setTimeout as sleep} from 'node:timers/promises'
import {snapshot,monitor} from './snapshot.mjs'

import {authorize} from './publish.mjs'

let ha
const origin = 'http://192.168.1.1'
const browser = await chromium.launch({channel:'chrome', headless:false, chromiumSandbox:true})
try {
  if(process.argv.includes('--ha')) ha=await authorize(browser)
  const context = await browser.newContext({serviceWorkers:'block'})
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(3500)
  await page.goto(origin, {waitUntil:'domcontentloaded'})
  console.log('请在独立窗口用普通账户登录，等待状态页出现。')
  async function find(label, timeout = 8000) {
    const until = Date.now()+timeout
    do {
      for (const frame of page.frames()) {
        const item = frame.getByText(label,{exact:true}).first()
        if (await item.isVisible().catch(()=>false)) return item
      }
      await sleep(300)
    } while (!page.isClosed() && Date.now()<until)
    throw Error('未找到'+label)
  }
  async function read(label, marker) {
    await (await find(label)).click()
    for (let n=0;n<30;n++) {
      await sleep(350)
      for (const frame of page.frames()) {
        const text = await frame.locator('body').innerText({timeout:700}).catch(()=>'')
        if (marker.test(text)) return text
      }
    }
    throw Error('未读到'+label)
  }
  await find('用户侧信息',300000)
  const watch=!!ha || process.argv.includes('--watch')
  const check=monitor()
  for (let i=0;watch || i<3;i++) {
    await (await find('用户侧信息')).click()
    const clients = await read('用户设备信息', /(?:在线|离线)\s*(?:SSID|ONU|LAN)/i)
    const mesh = await read('家庭网络信息', /离线AP\s*[:：]\s*\d+/i)
    await (await find('网络侧信息')).click()
    const optical = await read('上行接口信息', /工作温度\s*[:：]?\s*[-\d]+/)
    const result = snapshot(clients,mesh,optical)
    console.log('第',i+1,'次读取，当前页已识别',result.online,'台在线，在线 AP',result.aps,'离线 AP',result.offline,
      '接收光功率',result.rx,'dBm，温度',result.temp,'℃')
    if(process.argv.includes('--list')) {
      for(const device of result.devices.values()) {
        const name=device.name.replace(/[\x00-\x1f\x7f-\x9f]/g,'')
        console.log(name,device.online?'在线':'离线',device.port,device.duration)
      }
    }
    if(watch) {
      const notices=check(result)
      if(ha) await ha.write(result,notices)
      for(const message of notices) console.log('本地提醒',message)
    }
    if(watch || i<2) await page.waitForEvent('close',{timeout:watch?120000:30000}).catch(e=>{
      if(e.name!=='TimeoutError') throw e
    })
    if(page.isClosed()) break
  }
} catch (e) {
  console.error(/^(HA |未找到|未读到|无法解析)/.test(e.message)?e.message:'读取中断，请确认窗口及登录状态')
  process.exitCode=1
} finally {
  if(ha) await ha.close().catch(()=>console.error('请在 HA 个人资料中撤销本次授权'))
  await browser.close()
}
