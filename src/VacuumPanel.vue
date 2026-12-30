<script setup lang="ts">
import DeviceRules from './DeviceRules.vue'
import {computed, ref, watch} from 'vue'
import {
  Play, Pause, Square, Home, Volume2, Check, MapPin, Pencil, RotateCcw,
  BatteryCharging, Battery, Droplets, ChevronDown, RefreshCw,
  Wand2, Route
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import SmartPicker from './SmartPicker.vue'
import CapExtrasSection from './cap/CapExtrasSection.vue'
import {
  busy, status, signPath, runVacuum, cleanVacuumRooms, enableVacuumEntities, toggle,
  fetchVacuumSegments, resolveVacuumRooms, translateRoomLabel, vacuumSegments, vacuumMapKey,
  savedVacuumMaps, saveVacuumMap, vacuumPrefsReady,
  type cards, type VacuumItem, type VacuumRoomMeta
} from './home'
import {
  parseVacuumSvgMap, parsePersistedVacuumMap,
  getCachedVacuumMap, getAnyCachedVacuumMap, setCachedVacuumMap,
  pointInFlatPoly, polyToSvgPoints,
  type MapRegion, type ParsedVacuumMap
} from './vacuumMap'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'

type Card = (typeof cards.value)[number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

const vacuum = computed(() => props.card.items.find((i): i is VacuumItem => !!i.vacuum))
const cap = computed(() => vacuum.value?.vacuum)
const state = computed(() => vacuum.value?.value ?? 'unknown')
const isCleaning = computed(() => state.value === 'cleaning')
const isReturning = computed(() => state.value === 'returning')
const isPaused = computed(() => state.value === 'paused')
const isDocked = computed(() => state.value === 'docked')

function findValid(pattern: RegExp) {
  return props.card.items.find(i => pattern.test(i.name) && !['unknown', 'unavailable'].includes(i.value))
}

const battery = computed(() => props.card.items.find(i => (i.battery || /电池/.test(i.name)) && !['unknown', 'unavailable'].includes(i.value)))
const station = computed(() => findValid(/站点状态|基站状态/))
const mop = computed(() => findValid(/附有拖把|拖布/))
const activeMap = computed(() => findValid(/活动地图|active.?map/i))
const cleanArea = computed(() => findValid(/清扫区域/))
const cleanTime = computed(() => findValid(/清扫时长/))
const cleanTimeText = computed(() => {
  const item = cleanTime.value
  if (!item) return ''
  const raw = Number.parseFloat(item.value)
  if (!Number.isFinite(raw) || raw < 0) return item.display
  const unit = (item.unit || '').toLowerCase()
  const totalMins = unit === 's' || unit === 'sec'
    ? Math.round(raw / 60)
    : unit === 'h' || unit === 'hr'
      ? Math.round(raw * 60)
      : Math.round(raw)
  const h = Math.floor(totalMins / 60)
  const m = totalMins % 60
  if (h > 0 && m > 0) return `${h}小时${m}分钟`
  if (h > 0) return `${h}小时`
  return `${m}分钟`
})
const totalArea = computed(() => findValid(/总清扫面积/))
const totalTime = computed(() => findValid(/总清洁时长/))
const totalCount = computed(() => findValid(/总清扫次数/))
const mapEntity = computed(() => props.card.items.find(i => i.imagePicture))

const headerSummary = computed(() => {
  if (!online.value) return `${props.card.room} · ${status.value}`
  const parts: string[] = []
  if (station.value) parts.push(`基站${station.value.display}`)
  if (cleanArea.value) {
    const label = isCleaning.value ? '已扫' : '上次'
    const run = cleanTimeText.value ? `${cleanArea.value.display} · ${cleanTimeText.value}` : cleanArea.value.display
    parts.push(`${label} ${run}`)
  }
  return parts.length ? parts.join(' · ') : `${props.card.room} · ${props.card.brand}`
})

// Map image loading + versioned cache (reloads only when HA map timestamp changes)
const currentMapKey = computed(() => vacuumMapKey(props.card.id, activeMap.value?.display))
const mapUrl = ref('')
const mapLoading = ref(false)
const mapFailed = ref(false)
const parsedMap = ref<ParsedVacuumMap | null>(null)
const imgAspect = ref<number | null>(null)
const showTrace = ref(true)
let mapRequestSeq = 0

watch(isCleaning, cleaning => {
  if (cleaning) showTrace.value = true
}, {immediate: true})

const mapUpdatedLabel = computed(() => {
  const raw = mapEntity.value?.value
  if (!raw) return ''
  const ts = Date.parse(raw)
  if (!Number.isFinite(ts)) return ''
  return new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false}).format(ts)
})

const activeMapSrc = computed(() => {
  const pm = parsedMap.value
  if (pm) {
    if (!showTrace.value && pm.cleanSvgUrl) return pm.cleanSvgUrl
    if (pm.svgUrl) return pm.svgUrl
  }
  return mapUrl.value
})

const savedMapAspect = computed(() => {
  const saved = savedVacuumMaps.value[currentMapKey.value]
  if (!saved) return null
  for (const m of Object.values(saved)) {
    if (typeof m?.ar === 'number' && m.ar >= 0.3 && m.ar <= 3) return m.ar
  }
  return null
})

const mapAspect = computed(() => {
  const ar = parsedMap.value?.aspectRatio || savedMapAspect.value || imgAspect.value || 1.0
  return Math.max(0.55, Math.min(2.2, ar))
})

const mapFrameStyle = computed(() => ({
  aspectRatio: `${mapAspect.value}`,
  width: `min(100%, ${(340 * mapAspect.value).toFixed(1)}px)`
}))

function onMapImgLoad(event: Event) {
  mapFailed.value = false
  const img = event.target as HTMLImageElement | null
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const ar = img.naturalWidth / img.naturalHeight
    imgAspect.value = ar
    const ent = mapEntity.value
    if (ent?.imagePicture) {
      const cached = getCachedVacuumMap(ent.id, ent.imagePicture, ent.value || '')
      if (cached && !cached.aspectRatio) cached.aspectRatio = ar
    }
  }
}

function onMapImgError() {
  // If Blob SVG failed for any reason, fall back to direct signed URL once
  if (parsedMap.value?.svgUrl && activeMapSrc.value !== mapUrl.value && mapUrl.value) {
    parsedMap.value = null
    return
  }
  mapFailed.value = true
}

function devProxyUrl(signed: string) {
  return import.meta.env.DEV ? `/__smart_home/image-proxy?url=${encodeURIComponent(signed)}` : undefined
}

function roomParseInputs() {
  return (cap.value?.rooms ?? []).map(r => ({id: r.id, rawName: r.name}))
}

async function loadMap(forceRefresh = false) {
  if (forceRefresh && online.value && vacuum.value) {
    void fetchVacuumSegments(vacuum.value.id)
  }
  const ent = mapEntity.value
  const path = ent?.imagePicture
  const version = ent?.value || ''
  if (!online.value || !ent || !path) {
    mapUrl.value = ''
    parsedMap.value = null
    return
  }

  // 1. Synchronous in-memory cache hit: instant 0ms paint with zero network when HA map version unchanged
  if (!forceRefresh) {
    const cached = getCachedVacuumMap(ent.id, path, version)
    if (cached) {
      mapFailed.value = false
      if (cached.aspectRatio) imgAspect.value = cached.aspectRatio
      parsedMap.value = cached.parsed
      mapUrl.value = cached.signedUrl
      const hasBlob = !!cached.parsed?.svgUrl
      const signedFresh = !!cached.signedUrl && Date.now() < cached.signedExpiresAt
      if (hasBlob || signedFresh) {
        mapLoading.value = false
        return
      }
    }
  }

  // Keep previous version visible on screen while loading updated map (no blank flash)
  if (!activeMapSrc.value) {
    const prev = getAnyCachedVacuumMap(ent.id)
    if (prev) {
      if (prev.aspectRatio) imgAspect.value = prev.aspectRatio
      if (prev.parsed?.svgUrl) parsedMap.value = prev.parsed
      else if (prev.signedUrl && Date.now() < prev.signedExpiresAt) mapUrl.value = prev.signedUrl
    }
  }

  const seq = ++mapRequestSeq
  mapFailed.value = false

  // 2. Persistent localStorage SVG cache hit across full page refreshes (when HA version unchanged)
  if (!forceRefresh) {
    const persisted = await parsePersistedVacuumMap(ent.id, version, roomParseInputs())
    if (seq !== mapRequestSeq) {
      persisted?.dispose()
      return
    }
    if (persisted?.svgUrl) {
      parsedMap.value = persisted
      if (persisted.aspectRatio) imgAspect.value = persisted.aspectRatio
      mapLoading.value = false
      setCachedVacuumMap({
        entityId: ent.id,
        imagePicture: path,
        version,
        signedUrl: '',
        signedExpiresAt: 0,
        parsed: persisted,
        aspectRatio: persisted.aspectRatio ?? imgAspect.value
      })
      return
    }
  }

  // 3. Fetch fresh signed map from HA (30-min signature so mobile direct <img> stays cached)
  if (!activeMapSrc.value) mapLoading.value = true
  const signed = await signPath(path, 1800)
  if (seq !== mapRequestSeq) return
  mapLoading.value = false
  if (signed) {
    const signedExpiresAt = Date.now() + 25 * 60 * 1000
    mapUrl.value = signed
    const preloadedImg = new Image()
    preloadedImg.referrerPolicy = 'no-referrer'
    preloadedImg.src = signed
    void parseVacuumSvgMap(signed, roomParseInputs(), {
      devProxyUrl: devProxyUrl(signed),
      entityId: ent.id,
      version
    }).then(parsed => {
      // Always populate module cache even if user closed sheet mid-load
      setCachedVacuumMap({
        entityId: ent.id,
        imagePicture: path,
        version,
        signedUrl: signed,
        signedExpiresAt,
        parsed,
        aspectRatio: parsed?.aspectRatio ?? imgAspect.value,
        preloadedImg
      })
      if (seq !== mapRequestSeq) return
      parsedMap.value = parsed
      if (parsed?.aspectRatio) imgAspect.value = parsed.aspectRatio
    })
  } else if (!activeMapSrc.value) {
    mapUrl.value = ''
    parsedMap.value = null
    mapFailed.value = true
  }
}

watch([online, () => mapEntity.value?.id, () => mapEntity.value?.imagePicture, () => mapEntity.value?.value], () => {
  void loadMap(false)
}, {immediate: true})

watch([online, () => vacuum.value?.id], ([isOnline, id]) => {
  if (isOnline && id && !(vacuumSegments.value[id]?.length)) void fetchVacuumSegments(id)
}, {immediate: true})

watch(() => (cap.value?.rooms.map(r => r.id) ?? []).join(','), idsStr => {
  if (!idsStr || !mapUrl.value) return
  if (parsedMap.value && (parsedMap.value.regions.length > 0 || parsedMap.value.corsBlocked)) return
  const ent = mapEntity.value
  if (!ent?.imagePicture) return
  const seq = mapRequestSeq
  const version = ent.value || ''
  void parseVacuumSvgMap(mapUrl.value, roomParseInputs(), {
    devProxyUrl: devProxyUrl(mapUrl.value),
    entityId: ent.id,
    version
  }).then(parsed => {
    if (seq !== mapRequestSeq || !parsed) {
      parsed?.dispose()
      return
    }
    parsedMap.value = parsed
    if (parsed.aspectRatio) imgAspect.value = parsed.aspectRatio
    const existing = getCachedVacuumMap(ent.id, ent.imagePicture!, version)
    setCachedVacuumMap({
      entityId: ent.id,
      imagePicture: ent.imagePicture!,
      version,
      signedUrl: mapUrl.value,
      signedExpiresAt: existing?.signedExpiresAt ?? (Date.now() + 25 * 60 * 1000),
      parsed,
      aspectRatio: parsed.aspectRatio ?? imgAspect.value,
      preloadedImg: existing?.preloadedImg
    })
  })
})

// Room resolution, extracted region binding & map pin calibration
const calibrating = ref(false)
const draftMeta = ref<Record<string, VacuumRoomMeta>>({})
const activeEditRoomId = ref('')
const pendingRegionKey = ref('')
const mapFrameRef = ref<HTMLElement | null>(null)
const draggingPinId = ref('')
let skipNextMapClick = false
useBackLayer(calibrating, () => { cancelCalibration() })

const baseRooms = computed(() => {
  if (!vacuum.value || !cap.value) return []
  return resolveVacuumRooms(props.card.id, vacuum.value.id, cap.value.rooms, activeMap.value?.display)
})

const autoMatchedRegionByRoomId = computed(() => {
  const map = new Map<string, MapRegion>()
  for (const reg of parsedMap.value?.regions ?? []) {
    if (reg.matchedRoomId && !map.has(reg.matchedRoomId)) map.set(reg.matchedRoomId, reg)
  }
  return map
})

const displayRooms = computed(() => {
  const autoMap = autoMatchedRegionByRoomId.value
  if (!calibrating.value) {
    return baseRooms.value.map(r => {
      const autoReg = autoMap.get(r.id)
      return {
        ...r,
        x: r.x ?? autoReg?.cx,
        y: r.y ?? autoReg?.cy
      }
    })
  }
  return baseRooms.value.map(r => {
    const d = draftMeta.value[r.id]
    const autoReg = autoMap.get(r.id)
    const customName = d?.name?.trim() ?? ''
    const autoLabel = translateRoomLabel(r.segmentName) || translateRoomLabel(r.rawName) || `区域 ${r.id}`
    return {
      ...r,
      customName,
      name: customName || autoLabel,
      x: d?.x ?? autoReg?.cx,
      y: d?.y ?? autoReg?.cy
    }
  })
})

// Bind extracted floorplan regions <-> HA room IDs (auto-matched by SVG ID or matched via saved pin coordinates)
const regionBindings = computed(() => {
  const roomToRegion = new Map<string, MapRegion>()
  const regionToRoom = new Map<string, string>()
  const pm = parsedMap.value
  if (!pm || !pm.regions.length) return {roomToRegion, regionToRoom}

  // Pass 1: explicit SVG ID matches
  for (const reg of pm.regions) {
    if (reg.matchedRoomId && !roomToRegion.has(reg.matchedRoomId)) {
      roomToRegion.set(reg.matchedRoomId, reg)
      regionToRoom.set(reg.key, reg.matchedRoomId)
    }
  }

  // Pass 2: match pinned rooms via exact region hit-test
  for (const r of displayRooms.value) {
    if (roomToRegion.has(r.id)) continue
    if (typeof r.x !== 'number' || typeof r.y !== 'number') continue
    const hit = pm.hitTest(r.x, r.y)
    if (hit && !regionToRoom.has(hit.key)) {
      roomToRegion.set(r.id, hit)
      regionToRoom.set(hit.key, r.id)
    }
  }

  // Pass 3: soft fallback if a dragged pin sits slightly outside its region edge (within bbox)
  for (const r of displayRooms.value) {
    if (roomToRegion.has(r.id)) continue
    if (typeof r.x !== 'number' || typeof r.y !== 'number') continue
    let best: MapRegion | null = null
    let bestDist = Infinity
    for (const reg of pm.regions) {
      if (regionToRoom.has(reg.key)) continue
      const pad = 3
      if (r.x >= reg.bbox.minX - pad && r.x <= reg.bbox.maxX + pad &&
          r.y >= reg.bbox.minY - pad && r.y <= reg.bbox.maxY + pad) {
        const d = Math.hypot(r.x - reg.cx, r.y - reg.cy)
        if (d < bestDist) {
          bestDist = d
          best = reg
        }
      }
    }
    if (best) {
      roomToRegion.set(r.id, best)
      regionToRoom.set(best.key, r.id)
    }
  }

  return {roomToRegion, regionToRoom}
})

const extractedRegionCount = computed(() => parsedMap.value?.regions.length ?? 0)

const pinnedRooms = computed(() =>
  displayRooms.value.filter(r => typeof r.x === 'number' && typeof r.y === 'number')
)

const pendingRegion = computed(() =>
  pendingRegionKey.value ? (parsedMap.value?.regions.find(r => r.key === pendingRegionKey.value) ?? null) : null
)

// Regions to visually highlight on top of the floorplan (live extracted masks/vectors)
const overlayRegions = computed(() => {
  const pm = parsedMap.value
  if (!pm || !pm.regions.length) return []
  const {regionToRoom} = regionBindings.value
  return pm.regions.map(reg => {
    const roomId = regionToRoom.get(reg.key) ?? null
    const selected = !calibrating.value && !!roomId && roomOrder(roomId) > 0
    const editing = calibrating.value && (
      pendingRegionKey.value === reg.key ||
      (!!roomId && activeEditRoomId.value === roomId)
    )
    const bound = !!roomId
    return {reg, roomId, selected, editing, bound}
  })
})

// Saved HA room outline polygons (enables crisp wall-hugging highlights on mobile even when image_proxy blocks CORS)
const savedPolyRegions = computed(() =>
  displayRooms.value.flatMap(room => {
    if (!room.poly || room.poly.length < 6) return []
    return [{
      room,
      points: polyToSvgPoints(room.poly),
      selected: !calibrating.value && roomOrder(room.id) > 0,
      editing: calibrating.value && activeEditRoomId.value === room.id
    }]
  })
)

const savedPolyRoomIds = computed(() => new Set(savedPolyRegions.value.map(item => item.room.id)))

// Auto-sync extracted room outlines (poly + aspectRatio) into HA qiguang_v1_vacuum whenever live parsing succeeds
let lastAutoSyncedSig = ''
watch(
  [parsedMap, regionBindings, calibrating, online, vacuumPrefsReady, currentMapKey, () => savedVacuumMaps.value[currentMapKey.value]],
  ([pm, bindings, isCalib, isOnline, prefsReady, mapKey, saved]) => {
    if (!isOnline || !prefsReady || isCalib || !mapKey || !pm?.regions.length || !pm.aspectRatio) return
    if (!saved || !Object.keys(saved).length) return
    const roundedAr = Math.round(pm.aspectRatio * 1000) / 1000
    let changed = false
    const next: Record<string, VacuumRoomMeta> = {}
    for (const [roomId, meta] of Object.entries(saved)) {
      const entry: VacuumRoomMeta = {...meta}
      const reg = bindings.roomToRegion.get(roomId)
      if (reg?.poly && reg.poly.length >= 6) {
        if (JSON.stringify(entry.poly) !== JSON.stringify(reg.poly)) {
          entry.poly = reg.poly
          changed = true
        }
        if (entry.ar === undefined || Math.abs(entry.ar - roundedAr) > 0.004) {
          entry.ar = roundedAr
          changed = true
        }
      }
      next[roomId] = entry
    }
    if (!changed) return
    const sig = `${mapKey}:${mapEntity.value?.value || ''}:${Object.keys(next).filter(k => next[k]?.poly?.length).join(',')}`
    if (sig === lastAutoSyncedSig) return
    lastAutoSyncedSig = sig
    saveVacuumMap(mapKey, next)
  },
  {immediate: true}
)

const selectedRoomIds = ref<string[]>([])
watch(baseRooms, list => {
  const valid = new Set(list.map(r => r.id))
  selectedRoomIds.value = selectedRoomIds.value.filter(id => valid.has(id))
})

function roomOrder(id: string) {
  return selectedRoomIds.value.indexOf(id) + 1
}

const selectedRooms = computed(() =>
  selectedRoomIds.value
    .map(id => displayRooms.value.find(r => r.id === id))
    .filter((r): r is (typeof displayRooms.value)[number] => Boolean(r))
)

function bindPendingRegionToRoom(roomId: string) {
  const reg = pendingRegion.value
  if (!reg) return
  draftMeta.value = {
    ...draftMeta.value,
    [roomId]: {...draftMeta.value[roomId], x: reg.cx, y: reg.cy}
  }
  pendingRegionKey.value = ''
  activeEditRoomId.value = roomId
}

function toggleRoom(id: string) {
  if (calibrating.value) {
    if (pendingRegionKey.value) {
      bindPendingRegionToRoom(id)
      return
    }
    activeEditRoomId.value = id
    return
  }
  const idx = selectedRoomIds.value.indexOf(id)
  if (idx >= 0) selectedRoomIds.value = selectedRoomIds.value.filter(r => r !== id)
  else selectedRoomIds.value = [...selectedRoomIds.value, id]
}

function clearSelection() {
  selectedRoomIds.value = []
}

function startCalibration(pickDefaultRoom = true) {
  const current = savedVacuumMaps.value[currentMapKey.value] ?? {}
  const autoMap = autoMatchedRegionByRoomId.value
  const clone: Record<string, VacuumRoomMeta> = {}
  for (const r of baseRooms.value) {
    const saved = current[r.id]
    const entry: VacuumRoomMeta = {...saved}
    const autoReg = autoMap.get(r.id)
    if (entry.x === undefined && autoReg) {
      entry.x = autoReg.cx
      entry.y = autoReg.cy
    }
    if (entry.x !== undefined || entry.name !== undefined) clone[r.id] = entry
  }
  draftMeta.value = clone
  calibrating.value = true
  pendingRegionKey.value = ''
  if (pickDefaultRoom) {
    const firstUnpinned = baseRooms.value.find(r => typeof clone[r.id]?.x !== 'number')
    activeEditRoomId.value = firstUnpinned?.id ?? baseRooms.value[0]?.id ?? ''
  } else {
    activeEditRoomId.value = ''
  }
}

function cancelCalibration() {
  calibrating.value = false
  draftMeta.value = {}
  activeEditRoomId.value = ''
  pendingRegionKey.value = ''
}

function saveCalibration() {
  const clean: Record<string, VacuumRoomMeta> = {}
  const prevSaved = savedVacuumMaps.value[currentMapKey.value] ?? {}
  const liveAr = parsedMap.value?.aspectRatio
  const roundedAr = liveAr ? Math.round(liveAr * 1000) / 1000 : undefined
  for (const [roomId, meta] of Object.entries(draftMeta.value)) {
    const entry: VacuumRoomMeta = {}
    if (typeof meta.x === 'number' && typeof meta.y === 'number') {
      entry.x = Math.round(meta.x * 10) / 10
      entry.y = Math.round(meta.y * 10) / 10
    }
    const trimmed = meta.name?.trim()
    if (trimmed) entry.name = trimmed.slice(0, 24)
    const reg = regionBindings.value.roomToRegion.get(roomId)
    if (reg?.poly && reg.poly.length >= 6) {
      entry.poly = reg.poly
      if (roundedAr) entry.ar = roundedAr
    } else if (entry.x !== undefined && prevSaved[roomId]?.poly?.length) {
      // Preserve previously synced outlines when editing names on mobile (CORS-blocked)
      const prev = prevSaved[roomId]!
      const movedFar = typeof prev.x === 'number' && typeof prev.y === 'number' &&
        Math.hypot(prev.x - entry.x, prev.y - (entry.y ?? 0)) > 8
      if (!movedFar) {
        entry.poly = prev.poly
        if (prev.ar) entry.ar = prev.ar
      }
    }
    if (entry.x !== undefined || entry.name !== undefined) clean[roomId] = entry
  }
  saveVacuumMap(currentMapKey.value, clean)
  calibrating.value = false
  draftMeta.value = {}
  activeEditRoomId.value = ''
  pendingRegionKey.value = ''
}

const activeEditRoom = computed(() =>
  displayRooms.value.find(r => r.id === activeEditRoomId.value)
)

function updateActiveRoomName(event: Event) {
  const id = activeEditRoomId.value
  if (!id) return
  const val = (event.target as HTMLInputElement).value
  draftMeta.value = {
    ...draftMeta.value,
    [id]: {...draftMeta.value[id], name: val}
  }
}

function clearActivePin() {
  const id = activeEditRoomId.value
  if (!id || !draftMeta.value[id]) return
  const next = {...draftMeta.value[id]}
  delete next.x
  delete next.y
  draftMeta.value = {...draftMeta.value, [id]: next}
}

function resetAllPins() {
  const next: Record<string, VacuumRoomMeta> = {}
  for (const [id, meta] of Object.entries(draftMeta.value)) {
    if (meta.name?.trim()) next[id] = {name: meta.name.trim()}
  }
  draftMeta.value = next
  pendingRegionKey.value = ''
  activeEditRoomId.value = baseRooms.value[0]?.id ?? ''
}

function clientPointToMapPct(clientX: number, clientY: number): [number, number] | null {
  const frame = mapFrameRef.value
  if (!frame) return null
  const rect = frame.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const x = Math.max(4, Math.min(96, ((clientX - rect.left) / rect.width) * 100))
  const y = Math.max(5, Math.min(95, ((clientY - rect.top) / rect.height) * 100))
  return [x, y]
}

function placeRoomAtPoint(roomId: string, x: number, y: number) {
  if (!roomId) return
  draftMeta.value = {
    ...draftMeta.value,
    [roomId]: {...draftMeta.value[roomId], x, y}
  }
}

function onMapClick(event: MouseEvent) {
  if (skipNextMapClick) {
    skipNextMapClick = false
    return
  }
  const pt = clientPointToMapPct(event.clientX, event.clientY)
  if (!pt) return
  const [xPct, yPct] = pt
  const hitRegion = parsedMap.value?.hitTest(xPct, yPct) ?? null

  if (!calibrating.value) {
    // Normal mode: clicking anywhere inside a bound room selects/deselects that room directly!
    if (hitRegion) {
      const boundRoomId = regionBindings.value.regionToRoom.get(hitRegion.key)
      if (boundRoomId) {
        toggleRoom(boundRoomId)
        return
      }
      // Clicked an unbound auto-detected room shape: light it up and ask which room it is!
      if (baseRooms.value.length) {
        startCalibration(false)
        pendingRegionKey.value = hitRegion.key
        return
      }
    }
    // Exact polygon hit-test against HA-synced room outlines (works on mobile even when CORS blocks live parsing)
    if (savedPolyRegions.value.length) {
      for (const {room} of savedPolyRegions.value) {
        if (room.poly && pointInFlatPoly(xPct, yPct, room.poly)) {
          toggleRoom(room.id)
          return
        }
      }
    }
    // Fallback when neither live regions nor synced outlines exist: select nearest pinned room
    if (pinnedRooms.value.length) {
      let nearestId = ''
      let nearestDist = 17
      for (const r of pinnedRooms.value) {
        if (typeof r.x !== 'number' || typeof r.y !== 'number') continue
        const d = Math.hypot(r.x - xPct, r.y - yPct)
        if (d < nearestDist) {
          nearestDist = d
          nearestId = r.id
        }
      }
      if (nearestId) {
        toggleRoom(nearestId)
        return
      }
    }
    // Fallback when no auto-regions detected and no rooms pinned yet: start quick pin calibration
    if (!pinnedRooms.value.length && baseRooms.value.length) {
      startCalibration(true)
      const targetId = activeEditRoomId.value
      if (targetId) {
        placeRoomAtPoint(targetId, xPct, yPct)
        const nextUnpinned = displayRooms.value.find(r => r.id !== targetId && typeof draftMeta.value[r.id]?.x !== 'number')
        if (nextUnpinned) activeEditRoomId.value = nextUnpinned.id
      }
    }
    return
  }

  // Calibrating mode:
  if (pendingRegionKey.value && hitRegion) {
    const existing = regionBindings.value.regionToRoom.get(hitRegion.key)
    if (existing) {
      pendingRegionKey.value = ''
      activeEditRoomId.value = existing
    } else {
      pendingRegionKey.value = hitRegion.key
    }
    return
  }

  const id = activeEditRoomId.value
  const activeAlreadyPinned = !!id && typeof draftMeta.value[id]?.x === 'number'

  // If the currently focused room is already pinned and user taps another detected room shape,
  // switch focus to that shape (or highlight it to pick a room) instead of accidentally moving the pinned room!
  if (hitRegion && (!id || activeAlreadyPinned)) {
    const existing = regionBindings.value.regionToRoom.get(hitRegion.key)
    if (existing) {
      pendingRegionKey.value = ''
      activeEditRoomId.value = existing
      return
    }
    if (activeAlreadyPinned || !id) {
      activeEditRoomId.value = ''
      pendingRegionKey.value = hitRegion.key
      return
    }
  }

  if (!id) return

  // Snap dead-center into the tapped extracted room shape (or use tap coordinates if no shape)
  const targetX = hitRegion ? hitRegion.cx : xPct
  const targetY = hitRegion ? hitRegion.cy : yPct
  placeRoomAtPoint(id, targetX, targetY)
  pendingRegionKey.value = ''
  const nextUnpinned = displayRooms.value.find(r => r.id !== id && typeof draftMeta.value[r.id]?.x !== 'number')
  if (nextUnpinned) activeEditRoomId.value = nextUnpinned.id
}

function onPinPointerDown(event: PointerEvent, roomId: string) {
  if (!calibrating.value) return
  event.stopPropagation()
  event.preventDefault()
  pendingRegionKey.value = ''
  activeEditRoomId.value = roomId
  draggingPinId.value = roomId
  const target = event.currentTarget as HTMLElement
  try { target.setPointerCapture(event.pointerId) } catch { /* ignore */ }
  const startX = event.clientX
  const startY = event.clientY
  let moved = false

  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== event.pointerId) return
    if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 3) moved = true
    const pt = clientPointToMapPct(ev.clientX, ev.clientY)
    if (pt) placeRoomAtPoint(roomId, pt[0], pt[1])
  }
  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== event.pointerId) return
    draggingPinId.value = ''
    if (moved) skipNextMapClick = true
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

// Cleaning parameters (dedicated video-style controls backed by real HA entities)
const optionLabels: Record<string, string> = {
  auto: '自动', quiet: '静音', silent: '静音', normal: '标准', standard: '标准',
  strong: '强劲', max: '强劲', 'max+': '超强', max_plus: '超强', turbo: '超强',
  low: '低', medium: '中', high: '高', very_high: '超高', ultrahigh: '超高',
  smart: '智能', custom: '自定义', off: '关闭', once: '单次', twice: '两次',
  vacuum: '扫地', vacuum_only: '扫地', sweep: '扫地',
  mop: '单拖', mop_only: '单拖',
  vacuum_and_mop: '边扫边拖', sweep_and_mop: '边扫边拖',
  mop_after_vacuum: '先扫后拖', vacuum_then_mop: '先扫后拖',
  deep: '精细', fine: '精细', deep_plus: '深度',
  fast: '高效', quick: '高效', energy_efficient: '高效'
}
function optionLabel(val: string) {
  const norm = val.toLowerCase().replace(/[\s-]+/g, '_')
  return optionLabels[norm] ?? optionLabels[norm.replace(/_mode$/, '')] ?? optionLabels[val.toLowerCase()] ?? val
}

const workModeItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(工作模式|清扫模式|清洁模式|work.?mode)/i.test(i.name))
)
const workModeChoices = computed(() => {
  const choices = workModeItem.value?.choices ?? []
  const order = ['vacuum', 'vacuum_and_mop', 'mop_after_vacuum', 'mop']
  return [...choices].sort((a, b) => {
    const ia = order.indexOf(a.toLowerCase())
    const ib = order.indexOf(b.toLowerCase())
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
})
const waterItem = computed(() =>
  props.card.items.find(i => (i.id.startsWith('number.') || i.id.startsWith('select.')) && i.choices.length > 0 && /(水流级别|水量|water)/i.test(i.name))
)
const cleanCountItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('number.') && i.choices.length > 0 && /(清扫次数|清洁次数|clean.?count)/i.test(i.name))
)
const vacuumConsumedIds = computed(() => [
  vacuum.value?.id,
  workModeItem.value?.id,
  waterItem.value?.id,
  cleanCountItem.value?.id,
  activeMap.value?.id
].filter((id): id is string => !!id))

const isVacuumOnlyMode = computed(() => {
  const v = workModeItem.value?.value.toLowerCase().replace(/[\s-]+/g, '_') ?? ''
  return v === 'vacuum' || v === 'vacuum_only' || v === 'sweep'
})

// One-click HA enablement for disabled Work Mode / Clean Count entities
const enableableEntities = computed(() => {
  const disabled = props.card.disabledEntities ?? []
  const targets: {label: string, test: RegExp}[] = [
    {label: '清洁模式', test: /工作模式|work.?mode/i},
    {label: '清扫次数', test: /清扫次数|clean.?count/i}
  ]
  const found: {id: string, label: string}[] = []
  for (const t of targets) {
    const hit = disabled.find(e => t.test.test(e.name) || t.test.test(e.id))
    if (hit) found.push({id: hit.id, label: t.label})
  }
  return found
})

const enablingEntities = ref(false)
async function enableModeEntities() {
  if (enablingEntities.value || !enableableEntities.value.length) return
  enablingEntities.value = true
  try {
    await enableVacuumEntities(enableableEntities.value.map(e => e.id))
  } finally {
    enablingEntities.value = false
  }
}

// Cleaning passes (×1 / ×2): always available for room cleaning, synced with HA clean_count if enabled
const passes = ref(1)
watch(() => cleanCountItem.value?.value, val => {
  const n = Number(val)
  if (n === 1 || n === 2) passes.value = n
}, {immediate: true})

function selectPasses(n: number) {
  passes.value = n
  const item = cleanCountItem.value
  if (item && item.choices.includes(String(n)) && Number(item.value) !== n) {
    void toggle(item.id, String(n))
  }
}

// Ecovacs-style tactile block slider for numeric Water Volume (水流级别)
const waterSliderRef = ref<HTMLElement | null>(null)
const waterPreview = ref<number | null>(null)
const waterValue = computed(() => {
  if (waterPreview.value !== null) return waterPreview.value
  const raw = Number(waterItem.value?.value)
  return Number.isFinite(raw) ? raw : (waterItem.value?.range?.min ?? 0)
})
const waterRatio = computed(() => {
  const r = waterItem.value?.range
  if (!r || r.max <= r.min) return 0
  return Math.max(0, Math.min(1, (waterValue.value - r.min) / (r.max - r.min)))
})
const waterLevelText = computed(() => {
  const r = waterItem.value?.range
  if (!r || r.max <= r.min) return ''
  if (waterRatio.value <= 0.34) return '低'
  if (waterRatio.value <= 0.68) return '中'
  return '高'
})
const waterAdvice = computed(() => {
  if (isVacuumOnlyMode.value) return '当前为纯扫地模式，清扫时不喷水'
  if (waterRatio.value <= 0.34) return '适合湿润环境，拖地水量小，水印偏少'
  if (waterRatio.value <= 0.68) return '适合日常地面清洁，水量适中均匀'
  return '适合顽固污渍深度湿拖，水量充足'
})

function waterValueFromClientX(clientX: number): number | null {
  const el = waterSliderRef.value
  const r = waterItem.value?.range
  if (!el || !r) return null
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return null
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  const stepped = Math.round((ratio * (r.max - r.min)) / r.step) * r.step + r.min
  return Math.max(r.min, Math.min(r.max, Number(stepped.toFixed(4))))
}

function onWaterSliderDown(event: PointerEvent) {
  if (locked.value || isVacuumOnlyMode.value || !waterItem.value?.range) return
  event.preventDefault()
  const target = event.currentTarget as HTMLElement
  try { target.setPointerCapture(event.pointerId) } catch { /* ignore */ }
  const first = waterValueFromClientX(event.clientX)
  if (first !== null) waterPreview.value = first

  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== event.pointerId) return
    const next = waterValueFromClientX(ev.clientX)
    if (next !== null) waterPreview.value = next
  }
  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== event.pointerId) return
    const finalVal = waterPreview.value
    waterPreview.value = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    if (finalVal !== null && waterItem.value && Number(waterItem.value.value) !== finalVal) {
      void toggle(waterItem.value.id, String(finalVal))
    }
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

// Primary launch handler
async function launchCleaning() {
  if (!vacuum.value || !cap.value || locked.value) return
  if (selectedRoomIds.value.length > 0 && cap.value.sendCommand) {
    await cleanVacuumRooms(vacuum.value.id, selectedRoomIds.value, passes.value)
    return
  }
  if (cleanCountItem.value && Number(cleanCountItem.value.value) !== passes.value && cleanCountItem.value.choices.includes(String(passes.value))) {
    await toggle(cleanCountItem.value.id, String(passes.value))
  }
  await runVacuum(vacuum.value.id, 'start')
}

function cleanName(raw: string) {
  const prefix = props.card.name + ' '
  const trimmed = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  const map: Record<string, string> = {
    'Auto-empty': '自动集尘',
    'Cleaning solution lifespan': '清洁液',
    'Sewage box lifespan': '污水箱',
    '主刷寿命': '主刷',
    '边刷寿命': '边刷',
    '滤芯寿命': '滤芯',
    '手持过滤器寿命': '手持滤网',
    '单元护理寿命': '组件护理'
  }
  return map[trimmed] ?? trimmed.replace(/寿命$/, '')
}

const lifespans = computed(() =>
  props.card.items
    .flatMap(item => {
      if (!/(寿命|lifespan)/i.test(item.name)) return []
      // Skip non-applicable / noisy telemetry on plumbed station models (still viewable in 全部状态)
      if (/(hand.?filter|sewage.?box|手持过滤器|污水箱)/i.test(item.id + ' ' + item.name)) return []
      const num = Number.parseFloat(item.value)
      if (!Number.isFinite(num)) return []
      const pct = Math.max(0, Math.min(100, Math.round(num)))
      return [{
        id: item.id,
        label: cleanName(item.name),
        pct,
        low: pct <= 15
      }]
    })
    .sort((a, b) => a.pct - b.pct)
)

const lowestLifespan = computed(() => lifespans.value[0] ?? null)
const lowLifespanCount = computed(() => lifespans.value.filter(i => i.low).length)

const stats = computed(() => [
  totalArea.value && {label: '总清扫面积', value: totalArea.value.display},
  totalTime.value && {label: '总清洁时长', value: totalTime.value.display},
  totalCount.value && {label: '总清扫次数', value: totalCount.value.display + ' 次'}
].filter((v): v is {label: string, value: string} => Boolean(v)))

const rawSegmentsSummary = computed(() => {
  if (!vacuum.value) return '无'
  const list = vacuumSegments.value[vacuum.value.id] ?? []
  return list.length ? list.map(s => `${s.name || '(空)'}=${s.id}`).join(', ') : '未返回 / 无'
})

function selectedChoice(item:{id:string,value:string,choices:string[]}) {
  return item.choices.find(c => c === item.value || (item.id.startsWith('number.') && Number(c) === Number(item.value))) ?? item.value
}
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box vacuum-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>

        <!-- Unified Minimal Header (Title + Live State + Battery) -->
        <div class="v-head">
          <span class="v-icon">
            <DeviceGlyph kind="vacuum" :active="card.active"/>
          </span>
          <div class="v-meta">
            <div class="v-title-row">
              <h3>{{card.name}}</h3>
              <span class="state-pill" :class="{active: isCleaning || isReturning, warn: state === 'error'}">
                <i class="state-dot" aria-hidden="true"></i>
                {{online ? (vacuum?.display || '未知') : status}}
              </span>
            </div>
            <small class="v-sub">{{headerSummary}}</small>
          </div>
          <div v-if="online && (battery || (mop && mop.value === 'off'))" class="v-head-right">
            <span v-if="battery" class="battery-badge">
              <BatteryCharging v-if="isDocked" :size="13"/>
              <Battery v-else :size="13"/>
              {{battery.display}}
            </span>
            <span v-if="mop && mop.value === 'off'" class="mop-warn">
              <Droplets :size="11"/>未装拖布
            </span>
          </div>
          <DeviceRules :card="card"/>
        </div>
      </div>

      <!-- Seamless Floorplan Map + Interactive Room Selection -->
      <section v-if="online && (mapEntity || displayRooms.length)" class="map-card" :class="{calibrating}">
        <div class="map-head">
          <div class="map-title">
            <SmartPicker
              v-if="activeMap && activeMap.choices.length > 1"
              compact
              :model-value="selectedChoice(activeMap)"
              :options="activeMap.choices.map(m => ({value: m, label: m}))"
              title="切换地图"
              aria-label="切换地图"
              :disabled="locked"
              @change="val => toggle(activeMap!.id, val)"
            />
            <b v-else>{{activeMap ? activeMap.display : '清扫地图'}}</b>
            <small v-if="mapUpdatedLabel">{{mapUpdatedLabel}}</small>
          </div>
          <div class="map-head-actions">
            <button
              v-if="parsedMap?.hasTrace && !calibrating"
              type="button"
              class="map-action-btn trace-btn"
              :class="{active: showTrace}"
              :aria-pressed="showTrace"
              @click="showTrace = !showTrace"
            >
              <Route :size="12"/>
              <span>轨迹</span>
            </button>
            <template v-if="displayRooms.length && activeMapSrc && !mapFailed">
              <button
                v-if="!calibrating"
                type="button"
                class="map-action-btn"
                :class="{'icon-only': pinnedRooms.length >= displayRooms.length}"
                :aria-label="pinnedRooms.length ? '调整房间标注' : '绑定房间'"
                :title="pinnedRooms.length ? '调整房间标注' : '绑定房间'"
                @click="startCalibration(true)"
              >
                <MapPin :size="13"/>
                <span v-if="pinnedRooms.length < displayRooms.length">{{pinnedRooms.length ? '调整标注' : '绑定房间'}}</span>
              </button>
              <template v-else>
                <button type="button" class="map-action-btn ghost" @click="cancelCalibration">取消</button>
                <button type="button" class="map-action-btn primary" @click="saveCalibration">
                  <Check :size="13"/>
                  <span>完成</span>
                </button>
              </template>
            </template>
          </div>
        </div>

        <!-- Floorplan Canvas + Full-Room Highlight Overlay + Floating Room Pills -->
        <div v-if="mapEntity" class="map-stage" :class="{calibrating}" :data-no-sheet-dismiss="calibrating ? '' : undefined">
          <div
            v-if="activeMapSrc && !mapFailed"
            ref="mapFrameRef"
            class="map-frame"
            :class="{calibrating, tappable: !calibrating && (extractedRegionCount > 0 || !pinnedRooms.length) && displayRooms.length > 0}"
            :style="mapFrameStyle"
            @click="onMapClick"
          >
            <img
              :src="activeMapSrc"
              alt="扫地机器人实时地图"
              class="map-img"
              draggable="false"
              referrerpolicy="no-referrer"
              @load="onMapImgLoad"
              @error="onMapImgError"
            >

            <!-- Full-Room Highlight Overlay (Live Vector/Raster Masks OR HA-Synced Room Polygons) -->
            <svg
              v-if="parsedMap?.viewBox && overlayRegions.length"
              class="map-svg-overlay"
              :viewBox="parsedMap.viewBox"
              preserveAspectRatio="xMidYMid meet"
            >
              <template v-for="{reg, selected, editing, bound} in overlayRegions" :key="reg.key">
                <template v-if="reg.kind === 'vector'">
                  <polygon
                    v-if="reg.tag === 'polygon' && reg.points"
                    :points="reg.points"
                    :transform="reg.transform"
                    class="svg-room-hit"
                    :class="{selected, editing, bound}"
                  />
                  <path
                    v-else-if="reg.tag === 'path' && reg.d"
                    :d="reg.d"
                    :transform="reg.transform"
                    class="svg-room-hit"
                    :class="{selected, editing, bound}"
                  />
                </template>
                <template v-else-if="reg.kind === 'raster' && reg.maskRect">
                  <image
                    v-if="selected && reg.selectedMaskUrl"
                    :href="reg.selectedMaskUrl"
                    :x="reg.maskRect.x"
                    :y="reg.maskRect.y"
                    :width="reg.maskRect.width"
                    :height="reg.maskRect.height"
                    :transform="reg.maskRect.transform"
                    class="raster-room-mask selected"
                  />
                  <image
                    v-else-if="editing && reg.editingMaskUrl"
                    :href="reg.editingMaskUrl"
                    :x="reg.maskRect.x"
                    :y="reg.maskRect.y"
                    :width="reg.maskRect.width"
                    :height="reg.maskRect.height"
                    :transform="reg.maskRect.transform"
                    class="raster-room-mask editing"
                  />
                </template>
              </template>
            </svg>

            <svg
              v-else-if="savedPolyRegions.length"
              class="map-svg-overlay"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <polygon
                v-for="{room, points, selected, editing} in savedPolyRegions"
                :key="room.id"
                :points="points"
                class="svg-room-hit"
                :class="{selected, editing}"
              />
            </svg>

            <!-- Soft Area Aura Fallback (only before room outlines have been synced to HA) -->
            <span
              v-for="room in pinnedRooms"
              v-show="!calibrating && roomOrder(room.id) > 0 && !regionBindings.roomToRegion.has(room.id) && !savedPolyRoomIds.has(room.id)"
              :key="'aura:' + room.id"
              class="room-aura"
              :style="{left: room.x + '%', top: room.y + '%'}"
              aria-hidden="true"
            ></span>

            <!-- Floating Room Labels ON the Floorplan -->
            <button
              v-for="room in pinnedRooms"
              :key="room.id"
              type="button"
              class="map-pin"
              :class="{
                selected: !calibrating && roomOrder(room.id) > 0,
                editing: calibrating && activeEditRoomId === room.id,
                dragging: draggingPinId === room.id
              }"
              :style="{left: room.x + '%', top: room.y + '%'}"
              data-no-sheet-dismiss
              @pointerdown="onPinPointerDown($event, room.id)"
              @click.stop="toggleRoom(room.id)"
            >
              <span v-if="!calibrating && roomOrder(room.id) > 0" class="pin-order">{{roomOrder(room.id)}}</span>
              <span v-else class="pin-dot" aria-hidden="true"></span>
              <span class="pin-name">{{room.name}}</span>
            </button>
          </div>
          <div v-else-if="mapLoading" class="map-placeholder">正在加载实时地图…</div>
          <div v-else class="map-placeholder">
            <span>暂未获取到地图图片</span>
            <button type="button" class="map-retry-btn" :disabled="mapLoading" @click="loadMap(true)">
              <RefreshCw :size="13" :class="{spinning: mapLoading}"/>
              <span>点击重试</span>
            </button>
          </div>
        </div>

        <!-- Calibration / Room Binding Helper Bar -->
        <div v-if="calibrating && (pendingRegion || activeEditRoom)" class="calib-bar" data-no-sheet-dismiss>
          <div class="calib-tip">
            <MapPin :size="13"/>
            <span v-if="pendingRegion">已高亮该区域，点击下方对应房间名称即可绑定</span>
            <span v-else-if="activeEditRoom">轻点地图上「{{activeEditRoom.name}}」所在区域，或拖动标签微调</span>
          </div>
          <div v-if="activeEditRoom && !pendingRegion" class="calib-row">
            <label class="calib-input-wrap">
              <Pencil :size="13"/>
              <input
                type="text"
                maxlength="24"
                :value="draftMeta[activeEditRoom.id]?.name ?? activeEditRoom.name"
                :placeholder="`房间 #${activeEditRoom.id} 名称（如 厨房）`"
                @input="updateActiveRoomName"
              >
            </label>
            <button
              v-if="typeof draftMeta[activeEditRoom.id]?.x === 'number'"
              type="button"
              class="calib-mini-btn"
              @click="clearActivePin"
            >移出地图</button>
            <button
              v-if="pinnedRooms.length"
              type="button"
              class="calib-mini-btn"
              title="清除全部地图标点"
              @click="resetAllPins"
            >
              <RotateCcw :size="12"/>
            </button>
          </div>
        </div>

        <!-- Selectable Room Chips (auto-hidden once all rooms are labeled on the live floorplan) -->
        <div v-if="displayRooms.length && (calibrating || !activeMapSrc || mapFailed || pinnedRooms.length < displayRooms.length)" class="rooms-picker">
          <div class="rooms-picker-head">
            <small v-if="calibrating && pendingRegion">点选房间绑定至高亮区域（已绑定 {{pinnedRooms.length}}/{{displayRooms.length}}）</small>
            <small v-else-if="calibrating">选择房间并在户型图上点击对应区域（已绑定 {{pinnedRooms.length}}/{{displayRooms.length}}）</small>
            <small v-else-if="pinnedRooms.length">直接点击户型图房间或下方标签，按顺序选区打扫</small>
            <small v-else-if="extractedRegionCount">已识别 {{extractedRegionCount}} 个户型分区，点上方房间即可快速绑定名称；也可点下方标签直接打扫</small>
            <small v-else>点下方房间直接选区打扫；轻点上方地图可快速标注房间位置</small>
          </div>
          <div class="room-chips">
            <button
              v-for="r in displayRooms"
              :key="r.id"
              type="button"
              class="room-chip"
              :class="{
                selected: !calibrating && roomOrder(r.id) > 0,
                editing: calibrating && activeEditRoomId === r.id,
                pinned: calibrating && typeof r.x === 'number'
              }"
              :disabled="!calibrating && (locked || !cap?.sendCommand)"
              @click="toggleRoom(r.id)"
            >
              <span v-if="!calibrating && roomOrder(r.id) > 0" class="chip-order">{{roomOrder(r.id)}}</span>
              <MapPin v-else-if="calibrating && typeof r.x === 'number'" :size="11" class="chip-pin-icon"/>
              <span>{{r.name}}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Clean Primary Action Bar (No Extra Card Wrapper) -->
      <section v-if="vacuum && cap" class="launch-bar">
        <template v-if="isCleaning">
          <div class="primary-actions">
            <button v-if="cap.pause" class="act-main secondary" :disabled="locked" @click="runVacuum(vacuum.id, 'pause')">
              <Pause :size="16" :stroke-width="2.2"/>
              <span>暂停</span>
            </button>
            <button v-if="cap.returnHome" class="act-main primary" :disabled="locked" @click="runVacuum(vacuum.id, 'stop_and_return')">
              <Square :size="13" :stroke-width="2.4" fill="currentColor"/>
              <span>结束并返回</span>
            </button>
          </div>
        </template>

        <template v-else-if="isReturning">
          <div class="primary-actions">
            <button v-if="cap.stop" class="act-main secondary" :disabled="locked" @click="runVacuum(vacuum.id, 'stop')">
              <Square :size="13" :stroke-width="2.4"/>
              <span>结束清洁</span>
            </button>
            <button v-if="cap.start" class="act-main primary" :disabled="locked" @click="runVacuum(vacuum.id, 'start')">
              <Play :size="16" :stroke-width="2.2" fill="currentColor"/>
              <span>继续清扫</span>
            </button>
          </div>
        </template>

        <template v-else>
          <div v-if="selectedRooms.length" class="sel-strip">
            <span class="sel-summary">
              <b>已选 {{selectedRooms.length}} 区域</b>
              <small>{{selectedRooms.map((r, idx) => `${idx + 1}.${r.name}`).join(' → ')}}</small>
            </span>
            <button type="button" class="clear-sel-btn" @click="clearSelection">清空</button>
          </div>

          <div class="primary-actions">
            <button
              v-if="selectedRooms.length ? cap.sendCommand : cap.start"
              class="act-main primary"
              :disabled="locked"
              @click="launchCleaning"
            >
              <Play :size="16" :stroke-width="2.2" fill="currentColor"/>
              <span>
                <template v-if="selectedRooms.length">清洁所选区域<template v-if="passes > 1"> · {{passes}}遍</template></template>
                <template v-else-if="isPaused">继续清扫</template>
                <template v-else>开始全屋清扫</template>
              </span>
            </button>
            <button
              v-if="isPaused && cap.returnHome"
              class="act-main secondary"
              :disabled="locked"
              @click="runVacuum(vacuum.id, 'stop_and_return')"
            >
              <Home :size="16" :stroke-width="2.1"/>
              <span>结束并返回</span>
            </button>
          </div>
        </template>

        <div v-if="(!isDocked && cap.locate) || (!isDocked && !isReturning && !isCleaning && cap.returnHome) || (isPaused && cap.stop)" class="quick-actions">
          <button v-if="!isDocked && cap.locate" class="act-sub" :disabled="locked" @click="runVacuum(vacuum.id, 'locate')">
            <Volume2 :size="14" :stroke-width="2"/>
            <span>寻找机器</span>
          </button>
          <button
            v-if="!isDocked && !isReturning && !isCleaning && !isPaused && cap.returnHome"
            class="act-sub"
            :disabled="locked"
            @click="runVacuum(vacuum.id, 'return_to_base')"
          >
            <Home :size="14" :stroke-width="2"/>
            <span>返回充电</span>
          </button>
          <button
            v-if="isPaused && cap.stop"
            class="act-sub"
            :disabled="locked"
            @click="runVacuum(vacuum.id, 'stop')"
          >
            <Square :size="13" :stroke-width="2.1"/>
            <span>停止任务</span>
          </button>
        </div>
      </section>

      <!-- Minimalist Cleaning Parameters Card -->
      <section v-if="(cap?.fanSpeeds.length && vacuum) || workModeItem || waterItem || enableableEntities.length || cap?.sendCommand" class="params-card">
        <!-- 1-Click Enable Banner when HA has disabled Work Mode / Clean Count -->
        <div v-if="enableableEntities.length" class="enable-banner">
          <div class="enable-text">
            <b>启用{{enableableEntities.map(e => e.label).join('、')}}</b>
            <small>HA 中默认关闭，一键开启后即可调节</small>
          </div>
          <button
            type="button"
            class="enable-btn"
            :disabled="locked || enablingEntities"
            @click="enableModeEntities"
          >
            <Wand2 :size="13"/>
            <span>{{enablingEntities ? '启用中…' : '一键启用'}}</span>
          </button>
        </div>

        <!-- 1. Cleaning Mode -->
        <div v-if="workModeItem" class="param-block">
          <div class="param-head">
            <span class="param-name">清洁模式</span>
          </div>
          <div class="seg-track" :style="{gridTemplateColumns: `repeat(${Math.min(4, workModeChoices.length)}, minmax(0, 1fr))`}">
            <button
              v-for="mode in workModeChoices"
              :key="mode"
              type="button"
              class="seg-item"
              :class="{active: workModeItem.value === mode}"
              :disabled="locked"
              @click="toggle(workModeItem.id, mode)"
            >{{optionLabel(mode)}}</button>
          </div>
        </div>

        <!-- 2. Suction Power -->
        <div v-if="vacuum && cap?.fanSpeeds.length" class="param-block">
          <div class="param-head">
            <span class="param-name">吸力</span>
            <small class="param-val">{{cap.fanSpeed ? optionLabel(cap.fanSpeed) : '未知'}}</small>
          </div>
          <div class="seg-track icon-track" :style="{gridTemplateColumns: `repeat(${Math.min(5, cap.fanSpeeds.length)}, minmax(0, 1fr))`}">
            <button
              v-for="(spd, idx) in cap.fanSpeeds"
              :key="spd"
              type="button"
              class="seg-item icon-tile"
              :class="{active: cap.fanSpeed === spd}"
              :title="optionLabel(spd)"
              :aria-label="'吸力 ' + optionLabel(spd)"
              :disabled="locked"
              @click="runVacuum(vacuum.id, 'set_fan_speed', spd)"
            >
              <svg class="turbine-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
                <circle cx="12" cy="12" :r="idx === 0 ? 4.4 : 3.2" stroke-width="1.8"/>
                <path v-if="idx === 0" d="M12 7.6c2.6 0 4.4 1.8 4.4 4.4M12 16.4c-2.6 0-4.4-1.8-4.4-4.4" stroke-width="1.9"/>
                <template v-else-if="idx === 1">
                  <path d="M12 5.2c3.2 0 5.4 2.1 5.8 5.1M12 18.8c-3.2 0-5.4-2.1-5.8-5.1M6.2 10.2c.6-2.4 2.5-4.3 4.8-4.9M17.8 13.8c-.6 2.4-2.5 4.3-4.8 4.9" stroke-width="1.85"/>
                </template>
                <template v-else-if="idx === 2">
                  <path d="M12 4.5c3.5 0 6.2 2.4 6.7 5.7M12 19.5c-3.5 0-6.2-2.4-6.7-5.7M5.5 9.2c1.1-2.8 3.6-4.7 6.5-4.7M18.5 14.8c-1.1 2.8-3.6 4.7-6.5 4.7M7.8 6.4c-2.1 1.6-3.3 4.2-2.9 7M16.2 17.6c2.1-1.6 3.3-4.2 2.9-7" stroke-width="1.8"/>
                </template>
                <template v-else>
                  <path d="M12 4c3.9 0 7 2.8 7.6 6.5M12 20c-3.9 0-7-2.8-7.6-6.5M4.8 9.2C6 5.9 8.9 4 12 4M19.2 14.8C18 18.1 15.1 20 12 20M7.2 5.6c-2.4 1.9-3.6 5-3 8.2M16.8 18.4c2.4-1.9 3.6-5 3-8.2M15.4 4.8c2.6 1.6 4.2 4.5 4.1 7.7M8.6 19.2c-2.6-1.6-4.2-4.5-4.1-7.7" stroke-width="1.75"/>
                </template>
              </svg>
              <span class="tile-sub">{{optionLabel(spd)}}</span>
            </button>
          </div>
        </div>

        <!-- 3. Water Volume Block Slider -->
        <div v-if="waterItem" class="param-block" :class="{muted: isVacuumOnlyMode}">
          <div class="param-head">
            <span class="param-name">水量</span>
            <small v-if="isVacuumOnlyMode" class="param-val">不喷水</small>
            <small v-else-if="waterItem.range" class="param-val">{{waterLevelText}} · {{waterValue}}</small>
            <small v-else class="param-val">{{optionLabel(waterItem.value)}}</small>
          </div>

          <template v-if="waterItem.range">
            <div
              ref="waterSliderRef"
              class="water-block-slider"
              :class="{disabled: locked || isVacuumOnlyMode}"
              role="slider"
              aria-label="拖地水量"
              :aria-valuemin="waterItem.range.min"
              :aria-valuemax="waterItem.range.max"
              :aria-valuenow="waterValue"
              data-no-sheet-dismiss
              @pointerdown="onWaterSliderDown"
            >
              <div class="water-marks" aria-hidden="true">
                <span class="w-mark" style="left: 26%"><i></i><span class="w-drops"><Droplets :size="11"/></span><i></i></span>
                <span class="w-mark" style="left: 56%"><i></i><span class="w-drops"><Droplets :size="11"/><Droplets :size="9"/></span><i></i></span>
                <span class="w-mark" style="left: 86%"><i></i><span class="w-drops"><Droplets :size="11"/><Droplets :size="9"/><Droplets :size="8"/></span><i></i></span>
              </div>
              <div class="water-block-fill" :style="{width: `calc((100% - 54px) * ${waterRatio} + 54px)`}">
                <span class="water-val-readout">{{waterValue}}</span>
                <span class="water-handle-bar" aria-hidden="true"></span>
              </div>
            </div>
            <p class="water-advice">{{waterAdvice}}</p>
          </template>
          <div v-else class="seg-track" :style="{gridTemplateColumns: `repeat(${Math.min(4, waterItem.choices.length)}, minmax(0, 1fr))`}">
            <button
              v-for="opt in waterItem.choices"
              :key="opt"
              type="button"
              class="seg-item"
              :class="{active: selectedChoice(waterItem) === opt}"
              :disabled="locked || isVacuumOnlyMode"
              @click="toggle(waterItem.id, opt)"
            >{{optionLabel(opt)}}</button>
          </div>
        </div>

        <!-- 4. Cleaning Passes (Compact Inline Row) -->
        <div v-if="cap?.sendCommand || cleanCountItem" class="param-inline">
          <span class="param-name">清扫次数</span>
          <div class="seg-track pass-track">
            <button
              v-for="n in [1, 2]"
              :key="n"
              type="button"
              class="seg-item pass-item"
              :class="{active: passes === n}"
              :disabled="locked"
              @click="selectPasses(n)"
            >×{{n}}</button>
          </div>
        </div>
      </section>

      <!-- Collapsible Single-Row Lifespan Summary -->
      <details v-if="online && lifespans.length" class="life-details" :class="{warn: lowLifespanCount > 0}">
        <summary class="life-summary">
          <span class="life-sum-title">耗材寿命</span>
          <span class="life-sum-right">
            <span v-if="lowestLifespan" class="life-sum-val" :class="{low: lowLifespanCount > 0}">
              <template v-if="lowLifespanCount > 1">{{lowLifespanCount}} 项待更换 · {{lowestLifespan.label}} {{lowestLifespan.pct}}%</template>
              <template v-else-if="lowestLifespan.low">{{lowestLifespan.label}} 仅余 {{lowestLifespan.pct}}%</template>
              <template v-else>最低 {{lowestLifespan.label}} {{lowestLifespan.pct}}%</template>
            </span>
            <ChevronDown :size="15" class="life-chevron"/>
          </span>
        </summary>
        <div class="life-grid">
          <div v-for="item in lifespans" :key="item.id" class="life-item" :class="{low: item.low}">
            <div class="life-head">
              <span>{{item.label}}</span>
              <b>{{item.pct}}%</b>
            </div>
            <div class="life-bar"><i :style="{width: item.pct + '%'}"/></div>
          </div>
        </div>
      </details>

      <!-- Unified Cumulative Stats Strip -->
      <section v-if="online && stats.length" class="stats-strip">
        <div v-for="s in stats" :key="s.label" class="stat-cell">
          <b>{{s.value}}</b>
          <small>{{s.label}}</small>
        </div>
      </section>

      <!-- Auto-discovered Station & Extra Safe Controls (e.g. Auto-empty, Dustbin Empty, Frequency) -->
      <CapExtrasSection
        :card="card"
        :consumed="vacuumConsumedIds"
        :online="online"
        :locked="locked"
        :collapsible="true"
        title="基站与更多控制"
      />

      <!-- Collapsible Raw Entities & Diagnostics -->
      <details class="all-entities">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <div v-if="vacuum && cap" class="diag-box">
          <div class="diag-title">选区能力核对（只读）</div>
          <div class="raw-row"><span class="raw-name">vacuum 实体</span><b class="raw-val">{{vacuum.id}}</b></div>
          <div class="raw-row"><span class="raw-name">supported_features</span><b class="raw-val">{{cap.features}}</b></div>
          <div class="raw-row"><span class="raw-name">send_command / clean_area</span><b class="raw-val">{{cap.sendCommand ? '支持' : '未标记'}} / {{cap.cleanArea ? '支持' : '未标记'}}</b></div>
          <div class="raw-row"><span class="raw-name">SVG 地图解析</span><b class="raw-val">{{parsedMap?.summary || '未解析'}}</b></div>
          <div class="raw-row"><span class="raw-name">已同步房间轮廓</span><b class="raw-val">{{savedPolyRegions.length}} / {{displayRooms.length}}</b></div>
          <div class="raw-row"><span class="raw-name">get_segments</span><b class="raw-val">{{rawSegmentsSummary}}</b></div>
          <div class="raw-row"><span class="raw-name">rooms 属性</span><b class="raw-val">{{cap.rooms.length ? cap.rooms.map(r => r.name + '=' + r.id).join(', ') : '无'}}</b></div>
          <div class="raw-row"><span class="raw-name">HA 已禁用实体</span><b class="raw-val">{{card.disabledEntities?.length ? card.disabledEntities.map(e => e.name).join('、') : '无'}}</b></div>
        </div>
        <div class="raw-list">
          <div v-for="i in card.items" :key="i.id" class="raw-row">
            <span class="raw-name">{{i.name}}</span>
            <b class="raw-val">{{i.display}}</b>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.vacuum-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

/* Unified Minimal Header */
.v-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.v-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  flex: none;
}

.v-meta {
  flex: 1;
  min-width: 0;
}

.v-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.v-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.state-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f1f4f5;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
  flex: none;
}

.state-pill.active {
  background: #e3f4f0;
  color: var(--teal-800);
}

.state-pill.warn {
  background: #fdecec;
  color: var(--danger-text);
}

.state-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #9aa7ab;
  flex: none;
}

.state-pill.active .state-dot {
  background: var(--teal-600);
  box-shadow: 0 0 0 2.5px rgba(31, 133, 120, 0.22);
}

.state-pill.warn .state-dot {
  background: var(--danger-text);
}

.v-sub {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v-head-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex: none;
}

.battery-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 999px;
  background: #f2f6f6;
  color: var(--teal-800);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.mop-warn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  background: #fbf2e1;
  color: #a8640b;
  font-size: 10.5px;
  font-weight: 600;
}

/* Seamless Interactive Floorplan Map */
.map-card {
  padding: 11px 12px 12px;
  border-radius: 20px;
  background: #f1f5f7;
}

.map-card.calibrating {
  box-shadow: inset 0 0 0 1.5px rgba(25, 110, 102, 0.35);
}

.map-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.map-title {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.map-title b {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-primary);
  white-space: nowrap;
}

.map-title small {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.map-select {
  max-width: 128px;
  padding: 2px 20px 2px 0;
  border: 0;
  background:
    transparent
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='13' height='13' viewBox='0 0 24 24' fill='none' stroke='%234c6266' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")
    no-repeat right 2px center;
  appearance: none;
  -webkit-appearance: none;
  color: var(--ink-primary);
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
}

.map-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.map-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
  transition: background-color 140ms ease, color 140ms ease;
}

.map-action-btn.icon-only {
  width: 26px;
  padding: 0;
}

.map-action-btn.ghost {
  background: rgba(255, 255, 255, 0.6);
  color: var(--ink-secondary);
}

.map-action-btn.primary {
  background: var(--teal-700);
  color: #ffffff;
}

.map-action-btn.trace-btn.active {
  background: #dfefec;
  color: var(--teal-800);
}

.map-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 210px;
  overflow: hidden;
  padding: 2px 0 0;
}

.map-stage.calibrating {
  touch-action: none;
}

.map-frame {
  position: relative;
  display: block;
  width: 100%;
  max-width: 100%;
  border-radius: 10px;
  overflow: hidden;
  line-height: 0;
  user-select: none;
  -webkit-user-select: none;
}

.map-frame.calibrating {
  cursor: crosshair;
  touch-action: none;
}

.map-frame.tappable {
  cursor: pointer;
}

.map-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 10px;
  pointer-events: none;
}

.map-svg-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
}

.svg-room-hit {
  fill: transparent;
  stroke: transparent;
  stroke-width: 2;
  transition: fill 150ms ease, stroke 150ms ease;
}

.svg-room-hit.selected {
  fill: rgba(18, 134, 120, 0.38);
  stroke: #0f6e64;
  stroke-width: 2.5;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.svg-room-hit.editing {
  fill: rgba(15, 148, 136, 0.32);
  stroke: #0d766d;
  stroke-width: 2.5;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
  animation: room-pulse 1.3s ease-in-out infinite;
}

.raster-room-mask {
  pointer-events: none;
  image-rendering: auto;
}

.raster-room-mask.editing {
  animation: room-pulse 1.3s ease-in-out infinite;
}

@keyframes room-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.62; }
}

.room-aura {
  position: absolute;
  width: 22%;
  height: 18%;
  transform: translate(-50%, -50%);
  border-radius: 16px;
  background: rgba(18, 134, 120, 0.32);
  border: 2px solid rgba(15, 110, 100, 0.72);
  box-shadow: 0 0 0 3px rgba(18, 134, 120, 0.14);
  pointer-events: none;
  z-index: 1;
}

/* Floating Room Labels ON the Map */
.map-pin {
  position: absolute;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
  padding: 3px 7.5px 3px 5.5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  color: #1f2b2d;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.1;
  white-space: nowrap;
  box-shadow: 0 2px 7px rgba(15, 36, 38, 0.16), 0 0 0 1px rgba(15, 36, 38, 0.06);
  transition: transform 120ms ease, background-color 140ms ease, color 140ms ease;
  z-index: 2;
}

.map-pin:active {
  transform: translate(-50%, -50%) scale(0.95);
}

.map-pin.selected {
  background: #176c63;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 108, 99, 0.34);
  z-index: 3;
}

.map-pin.editing {
  background: #176c63;
  color: #ffffff;
  box-shadow: 0 0 0 3px rgba(23, 108, 99, 0.28), 0 3px 10px rgba(15, 36, 38, 0.22);
  cursor: grab;
  touch-action: none;
  z-index: 4;
}

.map-pin.dragging {
  cursor: grabbing;
  transform: translate(-50%, -50%) scale(1.06);
}

.pin-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #8a9ea2;
  flex: none;
}

.map-pin.editing .pin-dot {
  background: #ffffff;
}

.pin-order {
  display: grid;
  place-items: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #ffffff;
  color: #176c63;
  font-size: 10.5px;
  font-weight: 700;
  flex: none;
}

.map-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 28px 16px;
  font-size: 12.5px;
  color: var(--ink-muted);
  text-align: center;
}

.map-retry-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 13px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--teal-800);
  font-size: 12px;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 36, 38, 0.08);
}

.map-retry-btn .spinning {
  animation: map-spin 0.9s linear infinite;
}

/* Calibration Bar */
.calib-bar {
  margin-top: 9px;
  padding: 9px 10px;
  border-radius: 12px;
  background: #eaf4f2;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.calib-tip {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--teal-800);
  font-weight: 500;
}

.calib-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.calib-input-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 10px;
  background: #ffffff;
  color: var(--ink-muted);
}

.calib-input-wrap input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.calib-mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 31px;
  padding: 0 9px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.88);
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
  flex: none;
}

/* Selectable Room Chips */
.rooms-picker {
  margin-top: 10px;
}

.rooms-picker-head {
  margin-bottom: 7px;
}

.rooms-picker-head small {
  display: block;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.room-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.room-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.05);
  transition: background-color 140ms ease, color 140ms ease, transform 100ms ease;
}

.room-chip:active {
  transform: scale(0.96);
}

.room-chip.selected {
  background: #176c63;
  color: #ffffff;
  box-shadow: 0 2px 6px rgba(23, 108, 99, 0.24);
}

.room-chip.editing {
  background: #176c63;
  color: #ffffff;
  box-shadow: 0 0 0 2px rgba(23, 108, 99, 0.24);
}

.room-chip.pinned:not(.editing) {
  background: #e7f3f1;
  color: var(--teal-800);
}

.chip-order {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ffffff;
  color: #176c63;
  font-size: 10.5px;
  font-weight: 700;
}

.chip-pin-icon {
  opacity: 0.85;
}

@keyframes map-spin {
  to { transform: rotate(360deg); }
}

/* Clean Primary Action Bar */
.launch-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sel-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 12px;
  border-radius: 12px;
  background: #eef6f5;
}

.sel-summary {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.sel-summary b {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--teal-800);
  flex: none;
}

.sel-summary small {
  font-size: 12px;
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.clear-sel-btn {
  padding: 2px 6px;
  border-radius: 6px;
  background: transparent;
  color: var(--teal-700);
  font-size: 12px;
  font-weight: 600;
  flex: none;
}

.primary-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 8px;
}

.act-main {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 46px;
  border-radius: 14px;
  font-size: 14.5px;
  font-weight: 600;
  transition: opacity 140ms ease, transform 100ms ease;
}

.act-main:active:not(:disabled) {
  transform: scale(0.985);
}

.act-main.primary {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(23, 108, 99, 0.22);
}

.act-main.secondary {
  background: #f2f5f6;
  color: var(--ink-primary);
}

.quick-actions {
  display: flex;
  gap: 8px;
}

.act-sub {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 36px;
  padding: 0 10px;
  border-radius: 11px;
  background: #f4f7f8;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}

/* Minimalist Cleaning Parameters Card */
.params-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px;
  border-radius: 18px;
  background: #f6f8f9;
}

.enable-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 13px;
  background: #e9f4f2;
}

.enable-text {
  min-width: 0;
}

.enable-text b {
  display: block;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--teal-900);
}

.enable-text small {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--ink-secondary);
}

.enable-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}

.param-block.muted {
  opacity: 0.45;
}

.param-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.param-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.param-val {
  font-size: 12px;
  font-weight: 600;
  color: var(--teal-700);
  font-variant-numeric: tabular-nums;
}

.seg-track {
  display: grid;
  gap: 3px;
  padding: 3px;
  border-radius: 12px;
  background: #e9eff1;
}

.seg-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: 36px;
  padding: 0 4px;
  border-radius: 9px;
  background: transparent;
  color: #5e6d71;
  font-size: 12.5px;
  font-weight: 600;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.seg-item.icon-tile {
  height: 46px;
}

.seg-item.active {
  background: #ffffff;
  color: var(--teal-800);
  box-shadow: 0 1px 4px rgba(15, 36, 38, 0.09);
}

.turbine-icon {
  width: 20px;
  height: 20px;
  flex: none;
}

.tile-sub {
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
}

/* Water Volume Tactile Slider */
.water-block-slider {
  position: relative;
  height: 42px;
  border-radius: 12px;
  background: #e9eff1;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  overflow: hidden;
}

.water-block-slider.disabled {
  pointer-events: none;
}

.water-marks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.w-mark {
  position: absolute;
  top: 5px;
  bottom: 5px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  color: #9ba8ac;
}

.w-mark i {
  display: block;
  width: 1px;
  height: 5px;
  background: #c8d2d5;
}

.w-drops {
  display: inline-flex;
  align-items: center;
  gap: 0.5px;
}

.water-block-fill {
  position: relative;
  height: 100%;
  min-width: 54px;
  max-width: 100%;
  border-radius: 11px;
  background: #ffffff;
  border: 1px solid rgba(25, 110, 102, 0.24);
  box-shadow: 0 1px 5px rgba(15, 36, 38, 0.09);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 0 9px 0 8px;
}

.water-val-readout {
  font-size: 14px;
  font-weight: 700;
  color: var(--teal-800);
  font-variant-numeric: tabular-nums;
}

.water-handle-bar {
  width: 2.5px;
  height: 16px;
  border-radius: 2px;
  background: var(--teal-600);
  flex: none;
}

.water-advice {
  margin: 6px 2px 0;
  font-size: 11px;
  color: var(--ink-muted);
}

/* Inline Cleaning Passes Row */
.param-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.pass-track {
  grid-template-columns: repeat(2, 52px);
}

.pass-item {
  height: 30px;
  font-size: 13px;
  font-weight: 700;
}

/* Lifespans (Compact Single-Row Disclosure) */
.life-details {
  border-radius: 16px;
  background: #f6f8f9;
  padding: 0 14px;
}

.life-details.warn {
  background: #fbf4e6;
}

.life-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
  list-style: none;
}

.life-summary::-webkit-details-marker {
  display: none;
}

.life-sum-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.life-sum-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-muted);
}

.life-sum-val {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.life-sum-val.low {
  color: #b86c08;
}

.life-chevron {
  transition: transform 180ms ease;
  flex: none;
}

.life-details[open] .life-chevron {
  transform: rotate(180deg);
}

.life-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 2px 0 13px;
}

.life-item {
  padding: 9px 10px;
  border-radius: 13px;
  background: #ffffff;
}

.life-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  font-size: 12.5px;
}

.life-head span {
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.life-head b {
  font-weight: 700;
  color: var(--ink-primary);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.life-item.low .life-head b {
  color: #c27803;
}

.life-bar {
  height: 5px;
  border-radius: 999px;
  background: #e9eef0;
  margin-top: 7px;
  overflow: hidden;
}

.life-bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--teal-700), var(--teal-500));
}

.life-item.low .life-bar i {
  background: linear-gradient(90deg, #e59d28, #f0b84b);
}

/* Unified Cumulative Stats Strip */
.stats-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 11px 4px;
  border-radius: 16px;
  background: #f6f8f9;
}

.stat-cell {
  padding: 0 6px;
  text-align: center;
}

.stat-cell + .stat-cell {
  border-left: 1px solid rgba(20, 56, 60, 0.07);
}

.stat-cell b {
  display: block;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.stat-cell small {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--ink-muted);
}

/* Collapsible Raw Entities & Diagnostics */
.all-entities {
  padding: 2px 0 0;
  border-radius: 14px;
  transition: background-color 180ms ease, padding 180ms ease;
}

.all-entities[open] {
  background: #f5f7f8;
  padding: 10px 12px;
}

.all-entities summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  opacity: 0.78;
  cursor: pointer;
  list-style: none;
}

.all-entities[open] summary {
  justify-content: space-between;
  padding: 0;
  opacity: 1;
}

.all-entities summary::-webkit-details-marker {
  display: none;
}

.all-entities summary svg {
  transition: transform 180ms ease;
}

.all-entities[open] summary svg {
  transform: rotate(180deg);
}

.diag-box {
  margin-top: 10px;
  padding: 10px 11px;
  border-radius: 12px;
  background: #eef5f4;
}

.diag-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--teal-800);
  margin-bottom: 4px;
}

.raw-list {
  margin-top: 8px;
}

.raw-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  font-size: 12.5px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.raw-name {
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.raw-val {
  color: var(--ink-primary);
  font-weight: 600;
  text-align: right;
  word-break: break-word;
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { opacity: 0; transform: translateY(36px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
