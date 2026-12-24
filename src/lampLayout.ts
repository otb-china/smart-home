import {ref} from 'vue'
import {home} from './home'

export type Size='wide'|'square'|'mini'
type Layout={sizes:Record<string,Size>,order:string[],rooms:Record<string,string>,custom:Record<string,string>}
const suffix=location.pathname+':'+home.replace(/\/$/,'')
const key='smart-home:lamp-layout:v2:'+suffix
function load():Layout {
  const layout:Layout={sizes:{},order:[],rooms:{},custom:{}}
  try {
    const stored=localStorage.getItem(key)
    if(!stored){
      const old=JSON.parse(localStorage.getItem('smart-home:lamp-sizes:v1:'+suffix)||'{}')
      for(const [id,v] of Object.entries(old)) if(id.startsWith('light.') && typeof v==='boolean') layout.sizes[id]=v?'wide':'square'
      return layout
    }
    const data=JSON.parse(stored)
    for(const [id,v] of Object.entries(data.sizes??{}))
      if(id.startsWith('light.') && (v==='mini'||v==='square'||v==='wide')) layout.sizes[id]=v
    if(Array.isArray(data.order)) layout.order=data.order.filter((v:unknown)=>typeof v==='string' && v.startsWith('light.'))
    for(const [id,v] of Object.entries(data.rooms??{})) if(id.startsWith('light.') && typeof v==='string') layout.rooms[id]=v
    for(const [id,v] of Object.entries(data.custom??{})) if(id.startsWith('custom:') && typeof v==='string') layout.custom[id]=v
  } catch { /* Storage may be disabled. */ }
  return layout
}
export function useLampLayout(){
  const layout=ref(load())
  const warning=ref('')
  let saved=''
  function begin(){ saved=JSON.stringify(layout.value) }
  function finish(save:boolean){
    if(!save){ layout.value=JSON.parse(saved); return }
    try{
      localStorage.setItem(key,JSON.stringify(layout.value))
      warning.value=''
    }catch{warning.value='浏览器无法保存，灯光布局仅本次有效。'}
  }
  return {layout,warning,begin,finish}
}
