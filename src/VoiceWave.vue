<script setup lang="ts">
withDefaults(defineProps<{
  bars: readonly number[]
  height?: number
}>(), {
  height: 20
})

function barStyle(raw: number) {
  const v = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0
  const scale = 0.22 + v * 0.78
  const opacity = 0.58 + v * 0.42
  return {
    transform: `scaleY(${scale.toFixed(3)})`,
    opacity: opacity.toFixed(3)
  }
}
</script>

<template>
  <span class="voice-wave" :style="{height: height + 'px'}" aria-hidden="true">
    <i v-for="(v, idx) in bars" :key="idx" :style="barStyle(v)"/>
  </span>
</template>

<style scoped>
.voice-wave {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.voice-wave i {
  display: block;
  width: 2.8px;
  height: 100%;
  border-radius: 999px;
  background: currentColor;
  transform-origin: center;
  will-change: transform, opacity;
  transition: transform 55ms linear, opacity 80ms linear;
}

@media (prefers-reduced-motion: reduce) {
  .voice-wave i {
    transition: opacity 120ms linear;
  }
}
</style>
