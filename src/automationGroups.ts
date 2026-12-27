import {allActions} from './automationOptions'
import {computed, ref, shallowRef, watch} from 'vue'
import {haAutomations, electricityAccounts, type HaAutomation, type ApplianceType} from './home'
import type {RuleHealth} from './ruleHealth'
import {upgradePayload, type SmartAutomationDraft} from './automationApi'
import type {VoiceCard} from './voice'

const applianceLabels: Record<ApplianceType, string> = {
  kettle: '电水壶', cooker: '电饭锅', fridge: '冰箱', water_heater: '热水器', washer: '洗衣机',
  dryer: '干衣机', hood: '吸油烟机', climate: '空调', fan: '风扇 / 净化器', humidifier: '加湿器',
  cover: '窗帘 / 晾衣架', media: '电视 / 音箱'
}

function category(c: VoiceCard) {
  if (c.presence) return '人在传感器'
  if (c.isThermometer) return '温湿度计'
  if (c.isPlug) return '智能插座'
  if (c.isVacuum) return '扫地机器人'
  if (c.isWirelessSwitch) return '无线开关'
  if (c.rockers.length) return '墙壁开关'
  if (c.isBathHeater) return '浴霸'
  if (c.applianceType) return applianceLabels[c.applianceType]
  if (c.isLamp) return '灯光'
  if (c.isGateway) return '网关'
  return c.name
}

type Links = {canUpgrade?:boolean, pause?:number, sources: string[], targets: string[], draft?: SmartAutomationDraft, presence?: SmartAutomationDraft}
function links(draft: SmartAutomationDraft, unsupported = false): Links {
  return {
    pause:draft.pauseUntil,
    draft: unsupported ? undefined : draft,
    presence: !unsupported && draft.triggers.length === 1 && draft.triggers[0]?.type === 'presence' ? draft : undefined,
    sources: draft.triggers.flatMap(t => 'entityId' in t ? [t.entityId] : []),
    targets: allActions(draft).flatMap(a => 'entityIds' in a ? a.entityIds : 'entityId' in a ? [a.entityId] : [])
  }
}

export const groupViews = ['按房间', '按设备', '全部'] as const

export function useAutomationGroups(online: () => boolean, cards: () => readonly VoiceCard[], roomOf: (c: VoiceCard) => string, health: RuleHealth) {
  const view = ref<typeof groupViews[number]>('按房间')
  const refs = shallowRef(new Map<string, Links>())
  const loading = ref(false)
  const revision = ref(0)
  const key = (a: HaAutomation) => JSON.stringify([a.id, a.configId, a.name])
  // 每次进入页面按需读取配置。状态、启停和触发时间更新不重新请求。
  watch([online, () => JSON.stringify(haAutomations.value.map(key).sort()), revision], async ([connected], old, cleanup) => {
    let active = true
    cleanup(() => { active = false })
    loading.value = false
    if (!connected) return
    const next = new Map<string, Links>()
    const queue = haAutomations.value.filter(a => {
      const known = old[0] && refs.value.get(key(a))
      if (known) next.set(key(a), known)
      return !known
    })
    loading.value = !!queue.length
    async function read() {
      while (active && queue.length) {
        const a = queue.shift()!
        try {
          const result = await health.read(a)
          const entry = links(result.draft, result.unsupported)
          next.set(key(a), entry)
          if (entry.presence && a.isQiguang) entry.canUpgrade = !!upgradePayload(a, result)
        } catch {
          // 无配置读取权限的规则也保留在列表里。
          if (!next.has(key(a))) next.set(key(a), {sources: [], targets: []})
        }
      }
    }
    await Promise.all([read(), read(), read()])
    if (active) {
      refs.value = next
      loading.value = false
    }
  }, {immediate: true})

  function saved(draft: SmartAutomationDraft) {
    health.refresh()
    const current = haAutomations.value.find(a => a.id === draft.entityId)
    if (!current) return
    refs.value = new Map(refs.value).set(key(current), links(draft))
    if (loading.value) revision.value++
  }

  const catalog = computed(() => {
    const byId = new Map<string, {room: string, device: string}>()
    for (const c of cards()) {
      const room = roomOf(c)
      const device = category(c)
      for (const i of c.items) byId.set(i.id, {room, device: i.light ? '灯光' : device})
    }
    for (const a of electricityAccounts.value) {
      for (const id of a.entityIds) byId.set(id, {room: '全屋', device: '电表'})
    }
    return byId
  })

  const groups = computed(() => {
    const list = haAutomations.value
    if (!list.length) return []
    if (view.value === '全部' || (loading.value && !refs.value.size)) return [{name: '', items: list}]
    const byRoom = view.value === '按房间'
    const buckets = new Map<string, HaAutomation[]>()
    for (const rule of list) {
      const entry = refs.value.get(key(rule))
      const labels = (ids: string[]) => ids.flatMap(id => {
        const info = catalog.value.get(id)
        if (!info) return []
        const text = byRoom ? info.room : info.device
        return text && text !== '未分区' ? [text] : []
      })
      const primary = labels(entry?.sources ?? [])
      const names = new Set(primary.length ? primary : labels(entry?.targets ?? []))
      const name = names.size > 1 ? (byRoom ? '多房间' : '多种设备') : [...names][0] ?? '未分类'
      const bucket = buckets.get(name) ?? []
      bucket.push(rule)
      buckets.set(name, bucket)
    }
    return Array.from(buckets, ([name, items]) => ({name, items}))
      .sort((a,b) => Number(a.name === '未分类') - Number(b.name === '未分类') || a.name.localeCompare(b.name, 'zh-CN'))
  })
  function presenceRule(rule: HaAutomation) {
    return refs.value.get(key(rule))?.presence
  }
  function ruleDraft(rule: HaAutomation) {
    return refs.value.get(key(rule))?.draft
  }
  function reload(){health.refresh();refs.value=new Map();revision.value++}
  const pauseTime=(rule:HaAutomation)=>refs.value.get(key(rule))?.pause
  const upgradeable = computed(() => online() && !loading.value
    ? haAutomations.value.filter(a => a.isQiguang && refs.value.get(key(a))?.canUpgrade)
    : [])
  return {view, groups, upgradeable, saved, loading, presenceRule, ruleDraft, pauseTime, reload}
}
