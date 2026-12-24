import {computed, ref, watch, type ComputedRef} from 'vue'
import {home} from './home'

export interface Source {
  key: string
  name: string
  brand: string
}
export interface Group {
  name: string
  members: Source[]
}

const storageKey = `smart-home:rooms:v1:${location.pathname}:${home.replace(/\/$/, '')}`

function load(): Group[] | null {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (Array.isArray(data) && data.every(g => typeof g?.name === 'string' &&
      Array.isArray(g.members) && g.members.length >= 2 && g.members.every((m: Source) =>
        typeof m?.key === 'string' && typeof m.name === 'string' && typeof m.brand === 'string'))) return data
  } catch { /* Storage may be disabled. */ }
  return null
}

export function useRooms(cards: ComputedRef<readonly {room:string, brand:string, brandKey:string, areaId?:string}[]>) {
  const stored = load()
  const groups = ref<Group[]>(stored ?? [])
  const warning = ref('')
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

  function save(next: Group[]) {
    groups.value = next
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      warning.value = ''
    } catch {
      warning.value = '无法保存房间设置，本次修改仅在当前页面有效。'
    }
  }

  // Bootstrap only unambiguous pairs. A saved empty list means the user split all groups.
  if (stored === null) {
    const stop = watch(sources, map => {
      if (!map.size) return
      stop()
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
      if (initial.length) save(initial)
    }, {flush: 'post'})
  }

  const assignments = computed(() => new Map(groups.value.flatMap(g =>
    g.members.map(m => [m.key, g.name] as const))))
  return {groups, warning, sources, save, assignments, sourceKey}
}
