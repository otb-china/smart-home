import {onBeforeUnmount, watch, type WatchSource} from 'vue'

interface BackEntry {
  id: number
  onBack: () => void
}

const STATE_KEY = '__qgDepth'
const stack: BackEntry[] = []
let nextId = 1
let historyDepth = 0
let pendingGo = 0
let pendingTimer: number | undefined
let syncScheduled = false
let listening = false

function readStateDepth(state: unknown): number {
  if (state && typeof state === 'object' && STATE_KEY in state) {
    const val = (state as Record<string, unknown>)[STATE_KEY]
    if (typeof val === 'number' && Number.isInteger(val) && val >= 0) return val
  }
  return 0
}

function clearPendingTimer() {
  window.clearTimeout(pendingTimer)
  pendingTimer = undefined
}

function syncDepth() {
  if (pendingGo > 0) return
  const target = stack.length
  while (historyDepth < target) {
    historyDepth++
    try {
      history.pushState({[STATE_KEY]: historyDepth}, '')
    } catch {
      historyDepth--
      break
    }
  }
  if (historyDepth > target) {
    const delta = historyDepth - target
    pendingGo = delta
    clearPendingTimer()
    pendingTimer = window.setTimeout(() => {
      pendingTimer = undefined
      if (pendingGo > 0) {
        pendingGo = 0
        historyDepth = readStateDepth(history.state)
        syncDepth()
      }
    }, 350)
    try {
      history.go(-delta)
    } catch {
      clearPendingTimer()
      pendingGo = 0
      historyDepth = target
    }
  }
}

function scheduleSync() {
  if (syncScheduled) return
  syncScheduled = true
  queueMicrotask(() => {
    syncScheduled = false
    syncDepth()
  })
}

function onPopState(event: PopStateEvent) {
  const stateDepth = readStateDepth(event.state)
  if (pendingGo > 0) {
    clearPendingTimer()
    pendingGo = 0
    historyDepth = stateDepth
    syncDepth()
    return
  }

  const dropped = Math.max(1, historyDepth - stateDepth)
  historyDepth = stateDepth

  for (let i = 0; i < dropped && stack.length > 0; i++) {
    const top = stack.pop()!
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    try {
      top.onBack()
    } catch {
      // Ignore handler errors so history stays consistent
    }
  }
  scheduleSync()
}

function ensureListening() {
  if (listening) return
  listening = true
  if (readStateDepth(history.state) > 0 && !new URLSearchParams(location.search).has('auth_callback')) {
    try {
      history.replaceState({...history.state, [STATE_KEY]: 0}, '')
    } catch {
      // Ignore restricted history environments
    }
  }
  window.addEventListener('popstate', onPopState)
}

export function registerBackLayer(onBack: () => void): () => void {
  ensureListening()
  const entry: BackEntry = {id: nextId++, onBack}
  stack.push(entry)
  scheduleSync()
  let active = true
  return () => {
    if (!active) return
    active = false
    const idx = stack.findIndex(e => e.id === entry.id)
    if (idx >= 0) {
      stack.splice(idx, 1)
      scheduleSync()
    }
  }
}

export function useBackLayer(active: WatchSource<boolean>, onBack: () => void) {
  let unregister: (() => void) | null = null
  const stop = watch(
    active,
    isOpen => {
      if (isOpen && !unregister) {
        unregister = registerBackLayer(onBack)
      } else if (!isOpen && unregister) {
        const fn = unregister
        unregister = null
        fn()
      }
    },
    {immediate: true}
  )
  onBeforeUnmount(() => {
    stop()
    if (unregister) {
      const fn = unregister
      unregister = null
      fn()
    }
  })
}
