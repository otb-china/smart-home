import {setTimeout as sleep} from 'node:timers/promises'
import {snapshot} from './snapshot.mjs'

const origin='http://192.168.1.1'
export async function gateway(browser) {
  const context = await browser.newContext({serviceWorkers:'block'})
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(3500)
  await page.goto(origin, {waitUntil:'domcontentloaded'})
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
  async function login(password) {
    await page.locator('#normalphoto').click({timeout:10000})
    if(new URL(page.url()).origin!==origin || !(await page.locator('body').innerText()).includes('内蒙古')) {
      throw Error('网关不匹配')
    }
    await page.locator('#txt_normalUsername').fill('user')
    await page.locator('#txt_normalPassword').fill(password)
    await page.locator('#btnsubmitform').click()
    await find('用户侧信息',15000)
  }
  async function sample() {
    await (await find('用户侧信息')).click()
    const clients = await read('用户设备信息', /(?:在线|离线)\s*(?:SSID|ONU|LAN)/i)
    const mesh = await read('家庭网络信息', /离线AP\s*[:：]\s*\d+/i)
    await (await find('网络侧信息')).click()
    const optical = await read('上行接口信息', /工作温度\s*[:：]?\s*[-\d]+/)
    return snapshot(clients,mesh,optical)
  }
  return {page,login,sample,waitForLogin:()=>find('用户侧信息',300000)}
}
