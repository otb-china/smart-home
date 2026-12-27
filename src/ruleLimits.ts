import {sameConfig} from './automationLighting'

export type Limits={cooldown?:number,daily?:{id:string,max:number}}
type Block=Record<string,unknown>
export function limitBlocks({cooldown,daily}:Limits){
  const conditions:Block[]=[], actions:Block[]=[]
  if(cooldown){
    if(!Number.isInteger(cooldown)||cooldown<1)throw new Error('冷却时间应为正整数分钟')
    conditions.push({alias:'栖光冷却 '+cooldown,condition:'template',value_template:
      "{{ as_timestamp(now()) - as_timestamp(this.attributes.last_triggered, 0) >= "+cooldown*60+" }}"})
  }
  if(daily){
    const {id,max}=daily
    if(!/^counter\.[a-z0-9_]+$/.test(id)||!Number.isSafeInteger(max)||max<=0)throw new Error('请选择专用计数器并填写每日次数')
    const today="as_timestamp(this.attributes.last_triggered, 0) >= as_timestamp(today_at('00:00'))"
    const used="(states('"+id+"') | int(0) if "+today+" else 0)"
    conditions.push({alias:'栖光每日 '+id+' '+max,condition:'template',value_template:
      "{{ is_number(states('"+id+"')) and "+used+" < "+max+" }}"})
    actions.push({alias:'栖光执行计数',action:'counter.set_value',target:{entity_id:id},data:{value:'{{ '+used+' + 1 }}'}})
  }
  return {conditions,actions}
}
export function readLimits(conditions:Block[],actions:Block[]){
  const options:Limits={}
  const tagged=conditions.filter(c=>String(c.alias).startsWith('栖光冷却 ')||String(c.alias).startsWith('栖光每日 '))
  for(const c of tagged){
    const [kind,id,max]=String(c.alias).split(' ')
    if(kind==='栖光冷却')options.cooldown=Number(id)
    else options.daily={id:id!,max:Number(max)}
  }
  const expected=limitBlocks(options)
  if(!sameConfig(expected.conditions,tagged)||!sameConfig(actions.slice(0,expected.actions.length),expected.actions))throw new Error()
  return {options,conditions:conditions.filter(c=>!tagged.includes(c)),actions:actions.slice(expected.actions.length)}
}
