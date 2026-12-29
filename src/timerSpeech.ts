export type TimerIntent = {kind:'start',seconds:number}|{kind:'cancel'|'query'|'invalid'}

function number(text:string):number {
  if(/^\d+$/.test(text))return Number(text)
  const digits='零一二三四五六七八九'
  const value=text.replace(/两/g,'二').replace(/〇/g,'零')
  if(/^[零一二三四五六七八九]+$/.test(value))return Number([...value].map(c=>digits.indexOf(c)).join(''))
  const m=value.match(/^(?:([一二三四五六七八九])百零?)?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九]?)$/)
  if(!m || !value)return NaN
  return (m[1]?digits.indexOf(m[1])*100:0)+(m[2]!==undefined?(m[2]?digits.indexOf(m[2]):1)*10:0)+(m[3]?digits.indexOf(m[3]):0)
}

/**
 * 解析中文或数字时长为秒数：
 * - 返回 > 0：合法时长（1 秒 ～ 24 小时）
 * - 返回 -1：格式是时长但超出 1 秒 ～ 24 小时范围
 * - 返回 null：不是纯时长表达
 */
export function parseDurationSeconds(raw:string):number|null {
  const duration=raw.normalize('NFKC').replace(/[\s,，。!！?？]+/g,'')
    .replace(/个/g,'')
    .replace(/([零〇一二两三四五六七八九十百\d])半小时/g,'$1小时30分钟')
    .replace(/^半小时$/,'30分钟').replace(/小时半/g,'小时30分钟')
    .replace(/([零〇一二两三四五六七八九十百\d])刻钟?/g,(_,n:string)=>{
      const v=number(n)
      return Number.isFinite(v)?`${v*15}分钟`:`${n}刻`
    })
    .replace(/^半分钟$/,'30秒').replace(/分钟?半$/,'分30秒')
    .replace(/(?:小时|钟头)零?([一二两三四五六七八九十\d]+)$/,'小时$1分钟')
    .replace(/分钟?零?([一二两三四五六七八九十\d]+)$/,'分$1秒')
  if(!duration)return null
  const decimal=duration.match(/^(\d+\.\d+)(小时|分钟?)$/)
  if(decimal){
    const rawSec=Number(decimal[1])*(decimal[2]==='小时'?3600:60)
    const rounded=Math.round(rawSec)
    return Math.abs(rawSec-rounded)<1e-6 && rounded>0 && rounded<=86400 ? rounded : -1
  }
  const token=/([\d零〇一二两三四五六七八九十百]+)(小时|钟头|分钟?|秒钟?)/gy
  let seconds=0,index=0,previous=Infinity
  while(index<duration.length){
    const m=token.exec(duration)
    if(!m)return null
    const unit=/小时|钟头/.test(m[2]!)?3600:m[2]!.startsWith('分')?60:1
    if(unit>=previous)return null
    previous=unit
    const value=number(m[1]!)
    if(!Number.isFinite(value))return null
    seconds+=value*unit
    index=token.lastIndex
  }
  return Number.isSafeInteger(seconds)&&seconds>0&&seconds<=86400?seconds:-1
}

export function parseTimer(raw:string):TimerIntent|undefined {
  const text=raw.normalize('NFKC').replace(/[\s,，。!！?？]+/g,'').replace(/\.$/,'')
    .replace(/^(?:请问|请|帮我|给我|麻烦|小栖|栖光)+/,'').replace(/(?:一下|吧|呢|了)$/,'')
  const key='(?:倒计时|计时器?|定时器|定时|闹钟)'
  if(new RegExp('^(?:把)?(?:当前|这个|刚才的|一次(?:性)?)?'+key+'(?:取消|停止|结束|关掉|关闭)$|^(?:取消|停止|结束|关掉|关闭)(?:当前|这个|刚才的|一次(?:性)?)?'+key+'$').test(text))return {kind:'cancel'}
  const query=text.replace(/^(?:查看|查询|看看|当前)?(?:倒计时|计时器?|定时器|定时|闹钟)/,'')
  if(query!==text && (/^(?:还剩|还有|剩余|剩下|还要|剩|还需)(?:多久|多少时间|多少分钟|多长时间|几分钟|多少秒|时间)(?:到期|结束|才到|到时间)?$/.test(query)
    || /^(?:时间到了吗|到时间了吗|到了吗|结束了吗|多久了|剩余时间)$/.test(query)
    || (!query && /^(?:查看|查询|看看|当前)(?:倒计时|计时器?|定时器)$/.test(text))))return {kind:'query'}

  // 1. 显式倒计时 / 计时器 / 定时器
  const strictPrefix=/^(?:开始|设置|设|定|开|启动|来)?(?:一次|一次性|一个(?!半(?:小时|钟头|分钟?))|个)?(?:倒计时|计时器?|定时器)(?:为|一下|个)?/
  const strictSuffix=/(?:的)?(?:一次|一次性)?(?:倒计时|计时器|定时器)$/
  if(strictPrefix.test(text)||strictSuffix.test(text)){
    const duration=text.replace(strictPrefix,'').replace(strictSuffix,'')
      .replace(/^(?:开始|设置|设|定|来|开)(?:一次|一次性|一个(?!半(?:小时|钟头|分钟?))|个)?/,'')
    const seconds=parseDurationSeconds(duration)
    return seconds && seconds>0 ? {kind:'start',seconds} : {kind:'invalid'}
  }

  // 2. 口语「定时 / 闹钟 / 定个X分钟」：仅在剩余部分确为纯时长时接管，避免误拦「定时23点关灯」类自动化
  const flexPrefix=/^(?:开始|设置|设|定|开|启动|来)?(?:一次|一次性|一个(?!半(?:小时|钟头|分钟?))|个)?(?:定时|闹钟)(?:为|一下|个)?/
  const flexSuffix=/(?:的)?(?:一次|一次性)?(?:定时|闹钟)$/
  const bareSet=/^(?:定|设|设置)(?:一次|一次性|一个|个)/
  if(flexPrefix.test(text)||flexSuffix.test(text)||bareSet.test(text)){
    const duration=text
      .replace(flexPrefix,'')
      .replace(flexSuffix,'')
      .replace(/^(?:开始|设置|设|定|来|开)?(?:一次|一次性|一个(?!半(?:小时|钟头|分钟?))|个)?/,'')
    const seconds=parseDurationSeconds(duration)
    if(seconds===null)return
    return seconds>0 ? {kind:'start',seconds} : {kind:'invalid'}
  }
}

export function durationLabel(seconds:number) {
  return [[Math.floor(seconds/3600),'小时'],[Math.floor(seconds%3600/60),'分钟'],[seconds%60,'秒']]
    .filter(([n])=>n).map(([n,label])=>String(n)+label).join('')||'0秒'
}
