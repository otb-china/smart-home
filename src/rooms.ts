import {computed, type ComputedRef} from 'vue'
import {savedRooms,savePreference} from './preferences'

export interface Source {
  key: string
  name: string
  brand: string
}
export interface Group {
  name: string
  members: Source[]
}

export function useRooms(cards: ComputedRef<readonly {room:string, brand:string, brandKey:string, areaId?:string}[]>) {
  const sourceKey = (card: typeof cards.value[number]) =>
    // Keep the original room keys when a platform gains a localized name.
    JSON.stringify([['xiaomi_home','haier'].includes(card.brandKey) ? card.brand : card.brandKey, card.areaId ? 'area' : 'fallback', card.areaId || card.room])
  const sources = computed(() => {
    const map = new Map<string, Source & {count:number}>()
    for (const card of cards.value) {
      const key = sourceKey(card)
      const source = map.get(key)
      if (source) source.count++
      else map.set(key, {key, name:card.room, brand:card.brand, count:1})
    }
    return map
  })

  function save(next:Group[]){savePreference('rooms',next)}

  // Do not upload inferred defaults over an account's explicit room choices.
  const groups=computed(()=>{
    if(savedRooms.value!==null) return savedRooms.value
    const map=sources.value
    const initial: Group[] = []
    for (const [name, haier] of [['厨房','厨房'], ['洗漱区','干区']] as const) {
      const matches = (brand:string, room:string) => [...map.values()].filter(s =>
        s.brand === brand && s.name.trim().split(/\s+/).pop() === room)
      const mi = matches('米家', name)
      const other = matches('海尔智家', haier)
      if (mi.length === 1 && other.length === 1) {
        initial.push({name, members:[mi[0]!,other[0]!].map(({key,name,brand})=>({key,name,brand}))})
      }
    }
    return initial
  })

  const assignments = computed(() => new Map(groups.value.flatMap(g =>
    g.members.map(m => [m.key, g.name] as const))))
  return {groups, sources, save, assignments, sourceKey}
}
