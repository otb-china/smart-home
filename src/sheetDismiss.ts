import type {Directive} from 'vue'
import {registerBackLayer} from './backStack'

type CloseHandler = (() => void) | false | null | undefined

const cleanupMap = new WeakMap<HTMLElement, () => void>()
const escapeStack: {el: HTMLElement, getHandler: () => CloseHandler}[] = []
let escListening = false

function onEscapeKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  for (let i = escapeStack.length - 1; i >= 0; i--) {
    const entry = escapeStack[i]!
    const handler = entry.getHandler()
    if (handler) {
      event.preventDefault()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      handler()
      return
    }
  }
}

function registerEscape(el: HTMLElement, getHandler: () => CloseHandler) {
  escapeStack.push({el, getHandler})
  if (!escListening) {
    escListening = true
    window.addEventListener('keydown', onEscapeKey)
  }
  return () => {
    const idx = escapeStack.findIndex(e => e.el === el)
    if (idx >= 0) escapeStack.splice(idx, 1)
    if (!escapeStack.length && escListening) {
      escListening = false
      window.removeEventListener('keydown', onEscapeKey)
    }
  }
}

function isBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return !!target.closest('input,select,textarea,video,[contenteditable="true"],[role="slider"],.lamp-slider,.detail-slider,.pill-slider,[data-no-sheet-dismiss]')
}

function isHeaderZone(sheet: HTMLElement, target: EventTarget | null, clientY: number): boolean {
  const rect = sheet.getBoundingClientRect()
  if (clientY - rect.top <= 56) return true
  if (target instanceof Element && target.closest('.sheet-sticky-top,.sheet-grabber,.sheet-head,.v-head,.l-head,.a-head,.detail-head')) {
    return true
  }
  return false
}

function scrolledInside(sheet: HTMLElement, target: EventTarget | null): boolean {
  let node = target instanceof Element ? target : null
  while (node && node !== sheet) {
    if (node.scrollTop > 1) return true
    node = node.parentElement
  }
  return sheet.scrollTop > 1
}

function maskOf(el: HTMLElement): HTMLElement | null {
  const parent = el.parentElement
  if (!parent) return null
  for (const cls of parent.classList) {
    if (cls === 'mask' || cls === 'device-sheet-mask' || cls.endsWith('-mask')) return parent
  }
  return null
}

function bind(el: HTMLElement, getHandler: () => CloseHandler) {
  let mode: 'touch' | 'mouse' | null = null
  let activeId: number | null = null
  let startX = 0
  let startY = 0
  let dragBaseY = 0
  let lastY = 0
  let dragging = false
  let fromHeader = false
  let closing = false
  let timer: number | undefined
  let samples: {y: number, t: number}[] = []

  function resetStyles() {
    el.style.transform = ''
    el.style.transition = ''
    el.style.willChange = ''
    el.style.cursor = ''
    const mask = maskOf(el)
    if (mask) {
      mask.style.backgroundColor = ''
      mask.style.transition = ''
    }
  }

  function swallowClick(event: MouseEvent) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  function recordSample(y: number) {
    const now = performance.now()
    samples.push({y, t: now})
    while (samples.length > 6 && now - samples[0]!.t > 120) samples.shift()
  }

  function releaseVelocity(): number {
    if (samples.length < 2) return 0
    const end = samples[samples.length - 1]!
    let ref = samples[0]!
    for (let i = samples.length - 2; i >= 0; i--) {
      const s = samples[i]!
      ref = s
      if (end.t - s.t >= 45) break
    }
    const dt = end.t - ref.t
    if (dt < 4) return 0
    return (end.y - ref.y) / dt
  }

  let dragHeight=220
  function applyOffset(offset: number) {
    el.style.transform = `translate3d(0, ${offset}px, 0)`
    const mask = maskOf(el)
    if (mask) {
      const ratio = Math.min(1, offset / dragHeight)
      mask.style.backgroundColor = `rgba(0, 0, 0, ${(0.34 * (1 - ratio * 0.78)).toFixed(3)})`
    }
  }

  function beginDrag(clientY: number) {
    window.clearTimeout(timer)
    dragHeight=Math.max(220,el.offsetHeight)
    dragging = true
    dragBaseY = clientY
    lastY = clientY
    samples = []
    recordSample(clientY)
    el.style.transition = 'none'
    el.style.willChange = 'transform'
    const mask = maskOf(el)
    if (mask) mask.style.transition = 'none'
  }

  function springBack() {
    el.style.transition = 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)'
    el.style.transform = 'translate3d(0, 0, 0)'
    const mask = maskOf(el)
    if (mask) {
      mask.style.transition = 'background-color 210ms ease'
      mask.style.backgroundColor = ''
    }
    window.clearTimeout(timer)
    timer = window.setTimeout(resetStyles, 220)
  }

  function detach() {
    mode = null
    activeId = null
    window.removeEventListener('pointermove', onMouseMove)
    window.removeEventListener('pointerup', onMouseUp)
    window.removeEventListener('pointercancel', onMouseCancel)
    el.removeEventListener('touchmove', onTouchMove)
    el.removeEventListener('touchend', onTouchEnd)
    el.removeEventListener('touchcancel', onTouchCancel)
  }

  function cancel() {
    const wasDragging = dragging
    dragging = false
    detach()
    if (!wasDragging) {
      el.style.cursor = ''
      return
    }
    springBack()
  }

  function finishDrag() {
    if (!dragging) {
      detach()
      el.style.cursor = ''
      return
    }
    const offset = Math.max(0, lastY - dragBaseY)
    const vel = releaseVelocity()
    const threshold = fromHeader
      ? Math.min(72, Math.max(48, el.offsetHeight * 0.14))
      : Math.min(86, Math.max(58, el.offsetHeight * 0.17))
    const flickUpCancel = vel < -0.35
    const shouldClose = !flickUpCancel && (offset >= threshold || (offset >= 20 && vel >= 0.28))

    dragging = false
    detach()

    window.addEventListener('click', swallowClick, {capture: true, once: true})
    window.setTimeout(() => window.removeEventListener('click', swallowClick, true), 120)

    const handler = getHandler()
    if (shouldClose && handler) {
      closing = true
      el.style.transition = 'transform 160ms cubic-bezier(0.32, 0.72, 0, 1)'
      el.style.transform = `translate3d(0, ${el.offsetHeight + 28}px, 0)`
      const mask = maskOf(el)
      if (mask) {
        mask.style.transition = 'background-color 160ms ease'
        mask.style.backgroundColor = 'rgba(0, 0, 0, 0)'
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        closing = false
        resetStyles()
        handler()
      }, 155)
    } else {
      springBack()
    }
  }

  // ── Touch Events (mobile / HarmonyOS / iOS — immune to pointercancel scroll hijack) ──
  function onTouchStart(event: TouchEvent) {
    if (closing || mode !== null || event.touches.length !== 1) return
    if (!getHandler()) return
    if (isBlockedTarget(event.target)) return
    const touch = event.touches[0]!
    fromHeader = isHeaderZone(el, event.target, touch.clientY)
    if (!fromHeader && scrolledInside(el, event.target)) return

    mode = 'touch'
    activeId = touch.identifier
    startX = touch.clientX
    startY = touch.clientY
    lastY = startY
    dragging = false
    samples = []

    el.addEventListener('touchmove', onTouchMove, {passive: false})
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchCancel)
  }

  function findTouch(list: TouchList): Touch | null {
    for (let i = 0; i < list.length; i++) {
      if (list[i]!.identifier === activeId) return list[i]!
    }
    return null
  }

  function onTouchMove(event: TouchEvent) {
    if (mode !== 'touch') return
    if (event.touches.length > 1) {
      cancel()
      return
    }
    const touch = findTouch(event.touches)
    if (!touch) return
    const dx = touch.clientX - startX
    const dy = touch.clientY - startY

    if (!dragging) {
      if (dy <= 0) {
        if (!fromHeader && dy < -4) cancel()
        return
      }
      if (Math.abs(dx) > Math.max(12, dy * 1.15) || (!fromHeader && Math.abs(dx) >= 6 && Math.abs(dx) > dy * 1.1)) {
        cancel()
        return
      }
      if (!fromHeader && scrolledInside(el, event.target)) {
        cancel()
        return
      }
      const onControl = event.target instanceof Element && !!event.target.closest('button,a,summary')
      const triggerDist = onControl ? 7 : (fromHeader ? 4 : 5)
      if (!onControl && event.cancelable) event.preventDefault()
      if (dy < triggerDist) return
      if (event.cancelable) event.preventDefault()
      beginDrag(touch.clientY)
      return
    }

    if (event.cancelable) event.preventDefault()
    lastY = touch.clientY
    recordSample(touch.clientY)
    applyOffset(Math.max(0, touch.clientY - dragBaseY))
  }

  function onTouchEnd(event: TouchEvent) {
    if (mode !== 'touch') return
    const touch = findTouch(event.changedTouches)
    if (!touch) return
    if (dragging) {
      lastY = touch.clientY
      recordSample(touch.clientY)
    }
    finishDrag()
  }

  function onTouchCancel() {
    if (mode !== 'touch') return
    cancel()
  }

  // ── Mouse Pointer Events (desktop preview) ──
  function onMouseDown(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    if (closing || mode !== null || !event.isPrimary || event.button !== 0) return
    if (!getHandler()) return
    if (isBlockedTarget(event.target)) return

    fromHeader = isHeaderZone(el, event.target, event.clientY)
    if (!fromHeader && scrolledInside(el, event.target)) return

    mode = 'mouse'
    activeId = event.pointerId
    startX = event.clientX
    startY = event.clientY
    lastY = startY
    dragging = false
    samples = []

    if (fromHeader) el.style.cursor = 'grabbing'
    window.addEventListener('pointermove', onMouseMove)
    window.addEventListener('pointerup', onMouseUp)
    window.addEventListener('pointercancel', onMouseCancel)
  }

  function onMouseMove(event: PointerEvent) {
    if (mode !== 'mouse' || event.pointerId !== activeId) return
    const dx = event.clientX - startX
    const dy = event.clientY - startY

    if (!dragging) {
      if (dy < (fromHeader ? 4 : 6)) {
        if (!fromHeader && (dy < -6 || Math.abs(dx) > 12)) cancel()
        return
      }
      if (Math.abs(dx) > Math.max(12, dy * 1.1)) {
        cancel()
        return
      }
      if (!fromHeader && scrolledInside(el, event.target)) {
        cancel()
        return
      }
      beginDrag(event.clientY)
      return
    }

    lastY = event.clientY
    recordSample(event.clientY)
    applyOffset(Math.max(0, event.clientY - dragBaseY))
  }

  function onMouseUp(event: PointerEvent) {
    if (mode !== 'mouse' || event.pointerId !== activeId) return
    if (dragging) {
      lastY = event.clientY
      recordSample(event.clientY)
    }
    finishDrag()
  }

  function onMouseCancel(event: PointerEvent) {
    if (mode !== 'mouse' || event.pointerId !== activeId) return
    cancel()
  }

  const unregisterEscape = registerEscape(el, getHandler)
  let unregisterBack: (() => void) | null = null
  function syncBackLayer() {
    const hasHandler = !!getHandler()
    if (hasHandler && !unregisterBack) {
      unregisterBack = registerBackLayer(() => {
        const handler = getHandler()
        if (handler) handler()
      })
    } else if (!hasHandler && unregisterBack) {
      const fn = unregisterBack
      unregisterBack = null
      fn()
    }
  }
  function cancelHiddenDrag() {
    if (document.hidden && mode) cancel()
  }
  document.addEventListener('visibilitychange', cancelHiddenDrag)
  syncBackLayer()
  el.addEventListener('touchstart', onTouchStart, {passive: true})
  el.addEventListener('pointerdown', onMouseDown)
  const cleanup = () => {
    window.clearTimeout(timer)
    detach()
    document.removeEventListener('visibilitychange', cancelHiddenDrag)
    unregisterEscape()
    if (unregisterBack) {
      const fn = unregisterBack
      unregisterBack = null
      fn()
    }
    el.removeEventListener('touchstart', onTouchStart)
    el.removeEventListener('pointerdown', onMouseDown)
    resetStyles()
  }
  return Object.assign(cleanup, {syncBackLayer})
}

export const vSheetDismiss: Directive<HTMLElement, CloseHandler> = {
  mounted(el, binding) {
    let current = binding.value
    const cleanup = bind(el, () => current)
    const entry = Object.assign(() => cleanup(), {
      update(next: CloseHandler) {
        current = next
        cleanup.syncBackLayer()
      }
    })
    cleanupMap.set(el, entry)
  },
  updated(el, binding) {
    const entry = cleanupMap.get(el) as ((() => void) & {update?: (next: CloseHandler) => void}) | undefined
    entry?.update?.(binding.value)
  },
  unmounted(el) {
    cleanupMap.get(el)?.()
    cleanupMap.delete(el)
  }
}
