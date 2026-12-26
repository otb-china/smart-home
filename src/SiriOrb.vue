<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref, watch} from 'vue'

const props = withDefaults(defineProps<{
  size?: number
  active?: boolean
  level?: number
  disabled?: boolean
}>(), {
  size: 46,
  active: false,
  level: 0,
  disabled: false
})

const canvasRef = ref<HTMLCanvasElement>()
const hovered = ref(false)

interface RingLayer {
  speed: number
  phase: number
  ecc: number
  drift: number
  width: number
  glowWidth: number
  alpha: number
  glowAlpha: number
  c1: string
  c2: string
  c3: string
}

// Brand-matched hollow luminous ring: 栖光 玉青 + 浅碧薄荷 + 一抹柔暖流金
const RINGS: RingLayer[] = [
  {
    speed: 0.72, phase: 0.0, ecc: 0.045, drift: 0.032,
    width: 0.056, glowWidth: 0.16, alpha: 0.92, glowAlpha: 0.22,
    c1: '#25b59f', c2: '#19877a', c3: '#4fdcc4'
  },
  {
    speed: -0.88, phase: 2.1, ecc: 0.055, drift: 0.038,
    width: 0.044, glowWidth: 0.13, alpha: 0.76, glowAlpha: 0.16,
    c1: '#3ac8b2', c2: '#82e6d4', c3: '#f0b84b'
  },
  {
    speed: 1.05, phase: 4.2, ecc: 0.04, drift: 0.028,
    width: 0.034, glowWidth: 0.1, alpha: 0.68, glowAlpha: 0.13,
    c1: '#6ee2ce', c2: '#a8f0e2', c3: '#f7d282'
  }
]

let raf = 0
let t = 1.4
let lastTs = 0
let energy = 1
let reducedMotion = false
let mq: MediaQueryList | undefined

function traceOrganicRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  time: number,
  phase: number,
  ripple: number
) {
  const steps = 64
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2
    const wave =
      1 +
      ripple * Math.sin(2 * a + time * 1.9 + phase) +
      ripple * 0.55 * Math.cos(3 * a - time * 1.5 + phase)
    const x = cx + Math.cos(a) * rx * wave
    const y = cy + Math.sin(a) * ry * wave
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

function drawRing(ctx: CanvasRenderingContext2D, size: number, time: number, level: number, muted: boolean) {
  const cx = size / 2
  const cy = size / 2
  const baseR = size * 0.355 // Leaves clean room for soft outer light halo

  ctx.clearRect(0, 0, size, size)

  if (muted) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(148, 168, 180, 0.45)'
    ctx.lineWidth = Math.max(1.8, size * 0.05)
    ctx.stroke()
    ctx.restore()
    return
  }

  const live = Math.min(level, 3.4)
  const breathe = 1 + Math.sin(time * 2.1) * (0.018 * live) + Math.max(0, live - 1.9) * 0.028
  const r = baseR * breathe

  // 1. Featherlight airy halo glow hugging the ring (keeps the center hollow & pure)
  ctx.save()
  const halo = ctx.createRadialGradient(cx, cy, r * 0.62, cx, cy, r * 1.38)
  halo.addColorStop(0, 'rgba(210, 250, 242, 0)')
  halo.addColorStop(0.45, 'rgba(46, 188, 166, 0.13)')
  halo.addColorStop(0.68, 'rgba(64, 204, 182, 0.16)')
  halo.addColorStop(1, 'rgba(64, 204, 182, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, size, size)
  ctx.restore()

  // 2. Whisper-subtle translucent glass tint right inside the hollow circle
  ctx.save()
  const inner = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
  inner.addColorStop(0, 'rgba(240, 252, 249, 0.08)')
  inner.addColorStop(0.75, 'rgba(182, 240, 228, 0.12)')
  inner.addColorStop(1, 'rgba(68, 206, 184, 0.2)')
  ctx.fillStyle = inner
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 3. Interlaced living silk rings (slightly offset & breathing like HarmonyOS Celia)
  for (const ring of RINGS) {
    const rot = time * ring.speed + ring.phase
    const ox = Math.cos(time * 1.15 + ring.phase) * baseR * ring.drift * live
    const oy = Math.sin(time * 1.35 + ring.phase) * baseR * ring.drift * live
    const ecc = ring.ecc * (0.85 + 0.35 * live)
    const rx = r * (1 + ecc * Math.sin(time * 1.4 + ring.phase))
    const ry = r * (1 - ecc * Math.sin(time * 1.4 + ring.phase))
    const ripple = (0.016 + 0.012 * Math.max(0, live - 1))

    ctx.save()
    ctx.translate(cx + ox, cy + oy)
    ctx.rotate(rot)

    const grad = ctx.createLinearGradient(-rx, -ry, rx, ry)
    grad.addColorStop(0, ring.c1)
    grad.addColorStop(0.5, ring.c2)
    grad.addColorStop(1, ring.c3)

    // Soft bloom pass
    traceOrganicRing(ctx, 0, 0, rx, ry, time, ring.phase, ripple)
    ctx.strokeStyle = grad
    ctx.globalAlpha = ring.glowAlpha
    ctx.lineWidth = Math.max(3.4, size * ring.glowWidth)
    ctx.stroke()

    // Crisp silk light thread pass
    ctx.globalAlpha = ring.alpha
    ctx.lineWidth = Math.max(1.3, size * ring.width)
    ctx.stroke()

    ctx.restore()
  }

  // 4. Luminous white-ice specular arcs gliding smoothly along the ring crest
  ctx.save()
  ctx.lineCap = 'round'
  const glintAngle = time * 0.95
  const glint = ctx.createLinearGradient(
    cx + Math.cos(glintAngle) * r,
    cy + Math.sin(glintAngle) * r,
    cx + Math.cos(glintAngle + Math.PI * 0.85) * r,
    cy + Math.sin(glintAngle + Math.PI * 0.85) * r
  )
  glint.addColorStop(0, 'rgba(255, 255, 255, 0)')
  glint.addColorStop(0.45, 'rgba(255, 255, 255, 0.96)')
  glint.addColorStop(0.7, 'rgba(226, 255, 249, 0.85)')
  glint.addColorStop(1, 'rgba(255, 255, 255, 0)')

  ctx.beginPath()
  ctx.arc(cx, cy, r, glintAngle, glintAngle + Math.PI * 0.85)
  ctx.strokeStyle = glint
  ctx.lineWidth = Math.max(1.35, size * 0.042)
  ctx.stroke()

  // Counter-glint on the opposite edge for balanced crystal shine
  const opp = glintAngle + Math.PI * 1.15
  const glint2 = ctx.createLinearGradient(
    cx + Math.cos(opp) * r,
    cy + Math.sin(opp) * r,
    cx + Math.cos(opp + Math.PI * 0.55) * r,
    cy + Math.sin(opp + Math.PI * 0.55) * r
  )
  glint2.addColorStop(0, 'rgba(255, 255, 255, 0)')
  glint2.addColorStop(0.5, 'rgba(255, 255, 255, 0.82)')
  glint2.addColorStop(1, 'rgba(255, 255, 255, 0)')

  ctx.beginPath()
  ctx.arc(cx, cy, r, opp, opp + Math.PI * 0.55)
  ctx.strokeStyle = glint2
  ctx.lineWidth = Math.max(1.1, size * 0.032)
  ctx.stroke()
  ctx.restore()
}

function renderOnce() {
  const canvas = canvasRef.value
  if (!canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const px = Math.round(props.size * dpr)
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px
    canvas.height = px
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawRing(ctx, props.size, t, energy, props.disabled)
}

function shouldAnimate() {
  return !props.disabled && !reducedMotion && !document.hidden
}

function tick(ts: number) {
  raf = 0
  if (!shouldAnimate()) {
    renderOnce()
    return
  }
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016
  lastTs = ts
  const lv = Math.min(1, Math.max(0, props.level))
  const target = props.active ? (1.9 + lv * 1.4) : hovered.value ? 1.6 : 1
  energy += (target - energy) * (props.active ? 0.16 : 0.08)
  t += dt * energy
  renderOnce()
  raf = window.requestAnimationFrame(tick)
}

function syncLoop() {
  if (shouldAnimate()) {
    if (!raf) {
      lastTs = 0
      raf = window.requestAnimationFrame(tick)
    }
  } else {
    if (raf) {
      window.cancelAnimationFrame(raf)
      raf = 0
    }
    renderOnce()
  }
}

function onVisibility() {
  syncLoop()
}

function onMotionChange(e: MediaQueryListEvent) {
  reducedMotion = e.matches
  syncLoop()
}

watch(() => [props.size, props.active, props.disabled], () => syncLoop())

onMounted(() => {
  mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  reducedMotion = !!mq?.matches
  mq?.addEventListener?.('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibility)
  syncLoop()
})

onBeforeUnmount(() => {
  if (raf) window.cancelAnimationFrame(raf)
  mq?.removeEventListener?.('change', onMotionChange)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <span
    class="siri-wrap"
    :class="{active, disabled}"
    :style="{width: size + 'px', height: size + 'px'}"
    @pointerenter="hovered = true"
    @pointerleave="hovered = false"
  >
    <canvas
      ref="canvasRef"
      class="siri-canvas"
      :style="{width: size + 'px', height: size + 'px'}"
      aria-hidden="true"
    />
  </span>
</template>

<style scoped>
.siri-wrap {
  position: relative;
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  flex: none;
}

.siri-canvas {
  display: block;
  border-radius: 50%;
  filter: drop-shadow(0 2px 6px rgba(25, 134, 120, 0.22));
  transition: filter 220ms ease;
}

.siri-wrap:hover:not(.disabled) .siri-canvas,
.siri-wrap.active:not(.disabled) .siri-canvas {
  filter: drop-shadow(0 2px 10px rgba(31, 158, 140, 0.38));
}

.siri-wrap.disabled .siri-canvas {
  filter: none;
  opacity: 0.65;
}
</style>
