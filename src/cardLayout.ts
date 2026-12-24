import {ref} from 'vue'
import {home} from './home'
import type {Size} from './lampLayout'

export type {Size}
export const LIGHTING_CARD_ID='__lighting__'

type CardLayout={
  sizes:Record<string,Size>
  order:string[]
}

const key='smart-home:card-layout:v1:'+location.pathname+':'+home.replace(/\/$/,'')

function load():CardLayout {
  const layout:CardLayout={sizes:{},order:[]}
  try {
    const stored=localStorage.getItem(key)
    if(!stored) return layout
    const data=JSON.parse(stored)
    for(const [id,v] of Object.entries(data.sizes??{})) {
      if(typeof id==='string' && id && (v==='mini'||v==='square'||v==='wide')) layout.sizes[id]=v
    }
    if(Array.isArray(data.order)) {
      layout.order=data.order.filter((v:unknown):v is string=>typeof v==='string' && !!v)
    }
  } catch { /* Storage may be disabled. */ }
  return layout
}

export function useCardLayout() {
  const layout=ref<CardLayout>(load())
  const warning=ref('')
  let saved=''

  function begin() {
    saved=JSON.stringify(layout.value)
  }

  function finish(save:boolean) {
    if(!save) {
      if(saved) layout.value=JSON.parse(saved)
      return
    }
    try {
      localStorage.setItem(key,JSON.stringify(layout.value))
      warning.value=''
    } catch {
      warning.value='浏览器无法保存，卡片布局仅本次有效。'
    }
  }

  return {layout,warning,begin,finish}
}
