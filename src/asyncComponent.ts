import {defineAsyncComponent, type AsyncComponentLoader, type Component} from 'vue'
import {notice} from './home'

const CHUNK_RELOAD_KEY = 'qiguang:chunk_reload_at'
const CHUNK_RELOAD_COOLDOWN_MS = 60_000

const CHUNK_ERROR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk/i

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false
  if (typeof error === 'string') return CHUNK_ERROR_RE.test(error)
  if (typeof error === 'object') {
    const rec = error as {name?: unknown; message?: unknown}
    if (rec.name === 'ChunkLoadError') return true
    if (typeof rec.message === 'string' && CHUNK_ERROR_RE.test(rec.message)) return true
  }
  return false
}

export function recoverFromStaleChunk(now = Date.now()): boolean {
  if (typeof window === 'undefined') return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  try {
    const prev = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0')
    if (Number.isFinite(prev) && prev > 0 && now - prev < CHUNK_RELOAD_COOLDOWN_MS) {
      return false
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now))
  } catch {
    // Restricted storage environment — allow a single reload attempt
  }
  window.location.reload()
  return true
}

let preloadListenerInstalled = false

export function installChunkErrorRecovery(): void {
  if (typeof window === 'undefined' || preloadListenerInstalled) return
  preloadListenerInstalled = true
  window.addEventListener('vite:preloadError', (event: Event) => {
    event.preventDefault()
    if (!recoverFromStaleChunk()) {
      notice.value = '页面已更新，请刷新页面后重试'
    }
  })
}

export function lazyComponent<T extends Component>(loader: AsyncComponentLoader<T>): T {
  return defineAsyncComponent<T>({
    loader,
    delay: 150,
    timeout: 15_000,
    onError(error, retry, fail, attempts) {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false
      if (attempts <= 2 && online) {
        window.setTimeout(retry, attempts * 400)
        return
      }
      if (isChunkLoadError(error) && recoverFromStaleChunk()) {
        return
      }
      notice.value = online
        ? '页面模块加载失败，请稍后重试或刷新页面'
        : '当前处于离线状态，页面模块暂无法加载'
      fail()
    }
  })
}

interface NetworkInformationLike {
  saveData?: boolean
  effectiveType?: string
}

function canIdlePrefetch(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof navigator !== 'undefined') {
    if (navigator.onLine === false) return false
    const conn = (navigator as Navigator & {connection?: NetworkInformationLike}).connection
    if (conn?.saveData) return false
    if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return false
  }
  if (typeof document !== 'undefined' && document.hidden) return false
  return true
}

const prefetchedKeys = new Set<string>()

export function resetPrefetchCacheForTest(): void {
  prefetchedKeys.clear()
}

export function scheduleIdlePrefetch(entries: ReadonlyArray<readonly [string, () => Promise<unknown>]>): () => void {
  const queue = entries.filter(([key]) => !prefetchedKeys.has(key))
  if (!queue.length || !canIdlePrefetch()) return () => {}

  let cancelled = false
  let timerId: number | undefined
  let idleId: number | undefined
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: {timeout?: number}) => number
    cancelIdleCallback?: (id: number) => void
  }

  const runNext = () => {
    if (cancelled || !queue.length || !canIdlePrefetch()) return
    const [key, loader] = queue.shift()!
    if (prefetchedKeys.has(key)) {
      scheduleNext()
      return
    }
    prefetchedKeys.add(key)
    Promise.resolve()
      .then(() => loader())
      .catch(() => {
        // Silent background prefetch failure: allow future retry when actually opened
        prefetchedKeys.delete(key)
      })
      .finally(() => {
        if (!cancelled && queue.length) {
          timerId = window.setTimeout(scheduleNext, 350)
        }
      })
  }

  const scheduleNext = () => {
    if (cancelled || !queue.length || !canIdlePrefetch()) return
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runNext, {timeout: 2500})
    } else {
      timerId = window.setTimeout(runNext, 500)
    }
  }

  scheduleNext()

  return () => {
    cancelled = true
    if (timerId !== undefined) window.clearTimeout(timerId)
    if (idleId !== undefined && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId)
    }
  }
}
