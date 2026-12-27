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

export function parseTimer(raw:string):TimerIntent|undefined {
  const text=raw.normalize('NFKC').replace(/[\s,，。!！?？]+/g,'').replace(/\.$/,'')
    .replace(/^(?:请问|请|帮我|给我|麻烦|小栖|栖光)+/,'').replace(/(?:一下|吧|呢|了)$/,'')
  const key='(?:倒计时|计时器?|定时器)'
  if(new RegExp('^(?:把)?(?:当前|这个|刚才的)?'+key+'(?:取消|停止|结束|关掉|关闭)$|^(?:取消|停止|结束|关掉|关闭)(?:当前|这个|刚才的)?'+key+'$').test(text))return {kind:'cancel'}
  const query=text.replace(/^(?:查看|查询|看看|当前)?(?:倒计时|计时器?|定时器)/,'')
  if(query!==text && (/^(?:还剩|还有|剩余|剩下|还要|剩|还需)(?:多久|多少时间|多少分钟|多长时间|几分钟|多少秒|时间)(?:到期|结束|才到|到时间)?$/.test(query)
    || /^(?:时间到了吗|到时间了吗|结束了吗|多久了|剩余时间)$/.test(query)
    || (!query && /^(?:查看|查询|看看|当前)/.test(text))))return {kind:'query'}
  const prefix=/^(?:开始|设置|设|开|启动|来)?(?:一个|个)?(?:倒计时|计时器?|定时器)(?:为|一下|个)?/
  const suffix=/(?:的)?(?:倒计时|计时器|定时器)$/
  if(!prefix.test(text)&&!suffix.test(text))return
  const duration=text.replace(prefix,'').replace(suffix,'').replace(/^(?:设置|设|来|开)(?:一个|个)?/,'')
    .replace(/个/g,'').replace(/([零〇一二两三四五六七八九十百\d])半小时/,'$1小时30分钟')
    .replace(/^(半小时)/,'30分钟').replace(/小时半/,'小时30分钟')
    .replace(/^半分钟$/,'30秒').replace(/分钟?半$/,'分30秒')
  const decimal=duration.match(/^(\d+\.\d+)(小时|分钟?)$/)
  if(decimal){
    const seconds=Number(decimal[1])*(decimal[2]==='小时'?3600:60)
    return seconds>0&&seconds<=86400&&Number.isInteger(seconds)?{kind:'start',seconds}:{kind:'invalid'}
  }
  const token=/([\d零〇一二两三四五六七八九十百]+)(小时|钟头|分钟?|秒钟?)/gy
  let seconds=0,index=0,previous=Infinity
  while(index<duration.length){
    const m=token.exec(duration)
    if(!m)return {kind:'invalid'}
    const unit=/小时|钟头/.test(m[2]!)?3600:m[2]!.startsWith('分')?60:1
    if(unit>=previous)return {kind:'invalid'}
    previous=unit
    seconds+=number(m[1]!)*unit
    index=token.lastIndex
  }
  return Number.isSafeInteger(seconds)&&seconds>0&&seconds<=86400?{kind:'start',seconds}:{kind:'invalid'}
}

export function durationLabel(seconds:number) {
  return [[Math.floor(seconds/3600),'小时'],[Math.floor(seconds%3600/60),'分钟'],[seconds%60,'秒']]
    .filter(([n])=>n).map(([n,label])=>String(n)+label).join('')||'0秒'
}
