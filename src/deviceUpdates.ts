import {computed, type ComputedRef} from 'vue'
import type {HassEntities} from 'home-assistant-js-websocket'

// HA's compressed subscription replaces changed entity objects. Keep the previous
// subset for devices unaffected by a push, including additions and removals.
export function deviceStates(ids:string[], read:()=>HassEntities) {
  return computed<HassEntities>(previous=>{
    const all=read()
    if(previous && ids.every(id=>previous[id]===all[id])) return previous
    const result:HassEntities={}
    for(const id of ids) if(all[id]) result[id]=all[id]!
    return result
  })
}

// Each card tracks its own reactive dependencies (including room and online changes).
export function mapCards<T extends object,U>(source:ComputedRef<T[]>, project:(item:T)=>U) {
  const cache=new WeakMap<T,ComputedRef<U>>()
  return computed(()=>source.value.map(item=>{
    let entry=cache.get(item)
    if(!entry) {
      entry=computed(()=>project(item))
      cache.set(item,entry)
    }
    return entry.value
  }))
}
