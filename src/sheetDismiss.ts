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
  return !!target.closest('input,select,textarea,.lamp-slider,.detail-slider,.pill-slider,[data-no-sheet-dismiss]')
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

function bind(el: HTMLElement, getHandler: () => CloseHandler) {
  let pointerId: number | null = null
  let startX = 0
  let startY = 0
  let startTime = 0
  let lastY = 0
  let dragging = false
  let fromHeader = false
  let closing = false
  let timer: number | undefined

  function maskEl() {
    const parent = el.parentElement
    return parent?.classList.contains('sheet-mask') || parent?.classList.contains('mask') ? parent : null
  }

  function resetStyles() {
    el.style.transform = ''
    el.style.transition = ''
    el.style.cursor = ''
    const mask = maskEl()
    if (mask) {
      mask.style.backgroundColor = ''
      mask.style.transition = ''
    }
  }

  function swallowClick(event: MouseEvent) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  function onTouchMove(event: TouchEvent) {
    if (!event.cancelable) return
    const touch = event.touches[0]
    if (dragging || (fromHeader && touch && touch.clientY > startY)) {
      event.preventDefault()
    } else if (!fromHeader && touch && touch.clientY - startY > 4 && !scrolledInside(el, event.target)) {
      event.preventDefault()
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (closing || pointerId !== null || !event.isPrimary || event.button !== 0) return
    if (!getHandler()) return
    if (isBlockedTarget(event.target)) return

    fromHeader = isHeaderZone(el, event.target, event.clientY)
    if (!fromHeader && scrolledInside(el, event.target)) return

    pointerId = event.pointerId
    startX = event.clientX
    startY = event.clientY
    lastY = startY
    startTime = performance.now()
    dragging = false

    if (fromHeader) el.style.cursor = 'grabbing'
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    el.addEventListener('touchmove', onTouchMove, {passive: false})
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerId !== pointerId) return
    const dx = event.clientX - startX
    const dy = event.clientY - startY

    if (!dragging) {
      if (dy < 8) {
        if (!fromHeader && (dy < -8 || Math.abs(dx) > 12)) cancel()
        return
      }
      if (Math.abs(dx) > dy * 0.85) {
        cancel()
        return
      }
      if (!fromHeader && scrolledInside(el, event.target)) {
        cancel()
        return
      }
      dragging = true
      el.style.transition = 'none'
      const mask = maskEl()
      if (mask) mask.style.transition = 'none'
    }

    lastY = event.clientY
    const offset = Math.max(0, dy)
    el.style.transform = `translateY(${offset}px)`
    const mask = maskEl()
    if (mask) {
      const ratio = Math.min(1, offset / Math.max(240, el.offsetHeight))
      mask.style.backgroundColor = `rgba(0, 0, 0, ${(0.36 * (1 - ratio * 0.72)).toFixed(3)})`
    }
  }

  function detach() {
    pointerId = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    el.removeEventListener('touchmove', onTouchMove)
  }

  function cancel() {
    const wasDragging = dragging
    dragging = false
    detach()
    if (!wasDragging) return
    el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
    el.style.transform = 'translateY(0)'
    const mask = maskEl()
    if (mask) {
      mask.style.transition = 'background-color 220ms ease'
      mask.style.backgroundColor = ''
    }
    window.clearTimeout(timer)
    timer = window.setTimeout(resetStyles, 230)
  }

  function onPointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) return
    if (!dragging) {
      detach()
      return
    }
    const dy = Math.max(0, lastY - startY)
    const dt = Math.max(1, performance.now() - startTime)
    const velocity = dy / dt
    const threshold = Math.min(110, Math.max(72, el.offsetHeight * 0.25))
    const shouldClose = dy >= threshold || (dy > 32 && velocity > 0.45)

    dragging = false
    detach()

    // Prevent trailing click after drag release.
    window.addEventListener('click', swallowClick, {capture: true, once: true})
    window.setTimeout(() => window.removeEventListener('click', swallowClick, true), 120)

    const handler = getHandler()
    if (shouldClose && handler) {
      closing = true
      el.style.transition = 'transform 170ms cubic-bezier(0.32, 0.72, 0, 1)'
      el.style.transform = `translateY(${el.offsetHeight + 24}px)`
      const mask = maskEl()
      if (mask) {
        mask.style.transition = 'background-color 170ms ease'
        mask.style.backgroundColor = 'rgba(0, 0, 0, 0)'
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        closing = false
        resetStyles()
        handler()
      }, 165)
    } else {
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      el.style.transform = 'translateY(0)'
      const mask = maskEl()
      if (mask) {
        mask.style.transition = 'background-color 220ms ease'
        mask.style.backgroundColor = ''
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(resetStyles, 230)
    }
  }

  function onPointerCancel(event: PointerEvent) {
    if (event.pointerId !== pointerId) return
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
  syncBackLayer()
  el.addEventListener('pointerdown', onPointerDown)
  const cleanup = () => {
    window.clearTimeout(timer)
    detach()
    unregisterEscape()
    if (unregisterBack) {
      const fn = unregisterBack
      unregisterBack = null
      fn()
    }
    el.removeEventListener('pointerdown', onPointerDown)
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
