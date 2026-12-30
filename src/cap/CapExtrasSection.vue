<script setup lang="ts">
import {computed, ref} from 'vue'
import {ChevronDown, Play} from 'lucide-vue-next'
import {extractGenericExtras, type CapDeviceCard} from '../capabilities'
import {pressButton, setNumberValue, toggle} from '../home'
import CapCountdownCard from './CapCountdownCard.vue'
import CapToggleList from './CapToggleList.vue'
import CapModeSelect from './CapModeSelect.vue'
import CapRangeControl from './CapRangeControl.vue'

const props = withDefaults(defineProps<{
  card: CapDeviceCard
  consumed?: readonly string[] | ReadonlySet<string>
  online: boolean
  locked: boolean
  collapsible?: boolean
  showCountdownInline?: boolean
  title?: string
}>(), {
  collapsible: true,
  showCountdownInline: true,
  title: '更多控制'
})

const expanded = ref(false)

const extras = computed(() =>
  extractGenericExtras(
    props.card,
    {
      online: props.online,
      locked: props.locked,
      toggleEntity: toggle,
      setNumber: setNumberValue,
      pressButton
    },
    props.consumed
  )
)

const hasGroupedExtras = computed(() => extras.value.totalCount > 0)
const showBody = computed(() => !props.collapsible || expanded.value)
</script>

<template>
  <!-- Hardware Countdown Timer (shown inline whenever the device exposes it) -->
  <CapCountdownCard
    v-if="showCountdownInline && extras.countdown"
    :cap="extras.countdown"
    :disabled="locked"
  />

  <!-- Remaining Safe Controls: collapsed by default on curated panels, open when fallback -->
  <template v-if="hasGroupedExtras || (!showCountdownInline && extras.countdown)">
    <section v-if="collapsible" class="cap-more-wrap">
      <button
        type="button"
        class="cap-more-head"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <span class="cap-more-title">{{title}}</span>
        <span class="cap-more-count">{{extras.totalCount + (!showCountdownInline && extras.countdown ? 1 : 0)}} 项</span>
        <ChevronDown :size="15" :stroke-width="2" class="cap-more-caret" :class="{open: expanded}" aria-hidden="true"/>
      </button>

      <div class="cap-collapse" :class="{open: expanded}" :inert="!expanded">
        <div class="cap-collapse-inner">
          <div class="cap-more-body">
            <CapCountdownCard
              v-if="!showCountdownInline && extras.countdown"
              :cap="extras.countdown"
              :disabled="locked"
            />
            <div v-if="extras.buttons.length" class="cap-btn-grid">
              <button
                v-for="b in extras.buttons"
                :key="b.id"
                type="button"
                class="cap-act-chip"
                :disabled="locked || b.disabled"
                @click="b.run()"
              >
                <Play :size="12" :stroke-width="2.2" aria-hidden="true"/>
                <span>{{b.label}}</span>
              </button>
            </div>
            <CapModeSelect
              v-for="sel in extras.modeSelects"
              :key="sel.id"
              :item="sel"
              :disabled="locked"
            />
            <CapRangeControl
              v-for="rng in extras.ranges"
              :key="rng.id"
              :label="rng.label"
              :value="rng.value"
              :min="rng.min"
              :max="rng.max"
              :step="rng.step"
              :unit="rng.unit"
              :disabled="locked || rng.disabled"
              @commit="rng.commit($event)"
            />
            <CapToggleList v-if="extras.auxToggles.length" :items="extras.auxToggles" :disabled="locked"/>
          </div>
        </div>
      </div>
    </section>

    <div v-else-if="showBody" class="cap-more-body direct">
      <CapCountdownCard
        v-if="!showCountdownInline && extras.countdown"
        :cap="extras.countdown"
        :disabled="locked"
      />
      <div v-if="extras.buttons.length" class="cap-btn-grid">
        <button
          v-for="b in extras.buttons"
          :key="b.id"
          type="button"
          class="cap-act-chip"
          :disabled="locked || b.disabled"
          @click="b.run()"
        >
          <Play :size="12" :stroke-width="2.2" aria-hidden="true"/>
          <span>{{b.label}}</span>
        </button>
      </div>
      <CapModeSelect
        v-for="sel in extras.modeSelects"
        :key="sel.id"
        :item="sel"
        :disabled="locked"
      />
      <CapRangeControl
        v-for="rng in extras.ranges"
        :key="rng.id"
        :label="rng.label"
        :value="rng.value"
        :min="rng.min"
        :max="rng.max"
        :step="rng.step"
        :unit="rng.unit"
        :disabled="locked || rng.disabled"
        @commit="rng.commit($event)"
      />
      <CapToggleList v-if="extras.auxToggles.length" :items="extras.auxToggles" :disabled="locked"/>
    </div>
  </template>
</template>

<style scoped>
.cap-more-wrap {
  flex: none;
  display: flex;
  flex-direction: column;
}

.cap-more-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 11px 14px;
  border-radius: 16px;
  background: #f5f7f8;
  color: var(--ink-primary);
  text-align: left;
}

.cap-more-head:active {
  transform: none;
}

.cap-more-title {
  flex: 1;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.cap-more-count {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.cap-more-caret {
  color: var(--ink-muted);
  opacity: 0.65;
  flex: none;
  transition: transform 200ms var(--ease-out);
}

.cap-more-caret.open {
  transform: rotate(180deg);
}

.cap-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 210ms var(--ease-out), opacity 170ms ease;
}

.cap-collapse.open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.cap-collapse-inner {
  min-height: 0;
  overflow: hidden;
}

.cap-more-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 10px;
}

.cap-more-body.direct {
  padding-top: 0;
}

.cap-btn-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cap-act-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 13px;
  border-radius: 12px;
  background: #f5f7f8;
  color: var(--teal-800);
  font-size: 12.5px;
  font-weight: 600;
}

.cap-act-chip:disabled {
  opacity: 0.45;
}
</style>
