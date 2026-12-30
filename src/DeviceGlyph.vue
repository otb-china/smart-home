<script setup lang="ts">
import type {DeviceGlyphKind} from './deviceGlyph'

defineProps<{
  kind: DeviceGlyphKind
  active?: boolean
}>()
</script>

<template>
  <span class="glyph" :class="[kind, {active}]" aria-hidden="true">
    <!-- 1. Robot Vacuum (扫地机器人) -->
    <svg v-if="kind==='vacuum'" viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="14.5" fill="#f7f9fa" :stroke="active ? '#1f8578' : '#c6d1d5'" stroke-width="1.5"/>
      <path d="M9.2 14.5A12.2 12.2 0 0 1 30.8 14.5" :stroke="active ? '#1f8578' : '#adbac0'" stroke-width="2" stroke-linecap="round"/>
      <circle cx="20" cy="19.5" r="5.2" fill="#e6edf0" :stroke="active ? '#1f8578' : '#8a9ba2'" stroke-width="1.3"/>
      <circle cx="20" cy="19.5" r="2" :fill="active ? '#1f8578' : '#586970'"/>
      <circle cx="20" cy="28.6" r="1.4" :fill="active ? '#299b8b' : '#b2bfc5'"/>
    </svg>

    <!-- 2. Smart Door Lock (智能门锁) -->
    <svg v-else-if="kind==='lock'" viewBox="0 0 40 40" fill="none">
      <rect class="dg-body" x="12.5" y="5.5" width="15" height="29" rx="4.5" fill="#3a4a50" stroke="#2c3a40" stroke-width="1.2"/>
      <!-- Top cat-eye lens -->
      <circle cx="20" cy="11.2" r="2.4" fill="#1e2a2e" stroke="#6f848c" stroke-width="1.1"/>
      <circle cx="20" cy="11.2" r="0.9" fill="#5cc2b3"/>
      <!-- Keypad / touch pad subtle dots -->
      <rect x="16" y="16" width="8" height="7" rx="2" fill="#2c393e"/>
      <circle cx="18.3" cy="18.3" r="0.7" fill="#90a4ab"/>
      <circle cx="21.7" cy="18.3" r="0.7" fill="#90a4ab"/>
      <circle cx="18.3" cy="20.9" r="0.7" fill="#90a4ab"/>
      <circle cx="21.7" cy="20.9" r="0.7" fill="#90a4ab"/>
      <!-- Handle / fingerprint bar -->
      <rect x="16.5" y="25.8" width="7" height="5.5" rx="2.5" fill="#52656c"/>
      <circle cx="20" cy="28.5" r="1.2" :fill="active ? '#46c7b4' : '#96a9b0'"/>
    </svg>

    <!-- 3. Refrigerator (冰箱) -->
    <svg v-else-if="kind==='fridge'" viewBox="0 0 40 40" fill="none">
      <rect x="9.5" y="5.5" width="21" height="29" rx="4" fill="#f3f7f9" stroke="#b9c8ce" stroke-width="1.4"/>
      <!-- Upper French doors -->
      <path d="M9.5 21.5h21" stroke="#b9c8ce" stroke-width="1.3"/>
      <path d="M20 5.5v16" stroke="#c5d2d8" stroke-width="1.2"/>
      <!-- Recessed handles -->
      <path d="M17.5 11.5v5.5M22.5 11.5v5.5" stroke="#7c9199" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Lower freezer drawer & subtle ice blue tint -->
      <rect x="11.2" y="23.2" width="17.6" height="9.6" rx="2.2" fill="#e4f2f8"/>
      <path d="M16.5 26.2h7" stroke="#6aa5c4" stroke-width="1.5" stroke-linecap="round"/>
    </svg>

    <!-- 4. Washing Machine (洗衣机) -->
    <svg v-else-if="kind==='washer'" viewBox="0 0 40 40" fill="none">
      <rect x="7.5" y="5.5" width="25" height="29" rx="4" fill="#f6f8f9" :stroke="active ? '#2b8a82' : '#bcc8cd'" stroke-width="1.4"/>
      <path d="M7.5 12h25" stroke="#d0d9dc" stroke-width="1.2"/>
      <rect x="10.5" y="8" width="6" height="2" rx="1" fill="#b4c2c7"/>
      <circle cx="25.5" cy="9" r="1.2" :fill="active ? '#1f8578' : '#9eb0b7'"/>
      <circle cx="29" cy="9" r="1.2" fill="#c7d2d6"/>
      <!-- Porthole drum -->
      <circle cx="20" cy="23.2" r="8.2" fill="#eaf3f7" :stroke="active ? '#1f8578' : '#7b8f96'" stroke-width="1.7"/>
      <!-- Water wave inside -->
      <path d="M13.6 24.4c2-1.4 4.2-1.4 6.4 0s4.4 1.4 6.4 0a6.6 6.6 0 0 1-12.8 0Z" :fill="active ? '#3aa89d' : '#8ec2da'" opacity="0.72"/>
    </svg>

    <!-- 5. Tumble Dryer (干衣机) -->
    <svg v-else-if="kind==='dryer'" viewBox="0 0 40 40" fill="none">
      <rect x="7.5" y="5.5" width="25" height="29" rx="4" fill="#f7f8f9" :stroke="active ? '#d88e24' : '#bcc8cd'" stroke-width="1.4"/>
      <path d="M7.5 12h25" stroke="#d0d9dc" stroke-width="1.2"/>
      <rect x="10.5" y="8" width="6" height="2" rx="1" fill="#b4c2c7"/>
      <circle cx="27.5" cy="9" r="1.3" :fill="active ? '#e59d28' : '#9eb0b7'"/>
      <!-- Smoked drum -->
      <circle cx="20" cy="23.2" r="8.2" :fill="active ? '#fdf3df' : '#edf0f2'" :stroke="active ? '#df9727' : '#75858c'" stroke-width="1.7"/>
      <!-- Warm swirl -->
      <path d="M16.4 21.8c1.4-2.2 4.8-2.2 6.2 0M17.2 25.4c1.6 1.8 4.4 1.8 6 0" :stroke="active ? '#d98a1c' : '#99a8ae'" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="20" cy="23.5" r="1.4" :fill="active ? '#e59d28' : '#99a8ae'"/>
    </svg>

    <!-- 6. Electric Water Heater (电热水器) -->
    <svg v-else-if="kind==='water_heater'" viewBox="0 0 40 40" fill="none">
      <!-- Horizontal cylindrical tank -->
      <rect x="5.5" y="10" width="29" height="17" rx="8.5" fill="#f6f8f9" :stroke="active ? '#d88a22' : '#bac6cb'" stroke-width="1.5"/>
      <!-- Digital display pill -->
      <rect x="13.5" y="15.2" width="13" height="6.6" rx="3.3" fill="#2d3b40"/>
      <path d="M17.5 18.5h5" :stroke="active ? '#f6ba48' : '#7ac2b6'" stroke-width="1.8" stroke-linecap="round"/>
      <!-- Hot/cold pipes -->
      <path d="M14.5 27v5.5" stroke="#e07c5c" stroke-width="2" stroke-linecap="round"/>
      <path d="M25.5 27v5.5" stroke="#6aaed6" stroke-width="2" stroke-linecap="round"/>
    </svg>

    <!-- 7. Range Hood (吸油烟机) -->
    <svg v-else-if="kind==='hood'" viewBox="0 0 40 40" fill="none">
      <!-- Chimney -->
      <rect x="15.5" y="6.5" width="9" height="10" rx="1.5" fill="#dce3e6" stroke="#9aa9af" stroke-width="1.3"/>
      <!-- Canopy -->
      <path class="dg-body" d="M8 24.5l4.2-8.2a1.5 1.5 0 0 1 1.3-.8h13a1.5 1.5 0 0 1 1.3.8L32 24.5a1.5 1.5 0 0 1-1.3 2.2H9.3A1.5 1.5 0 0 1 8 24.5Z" fill="#46565c" stroke="#354348" stroke-width="1.3"/>
      <!-- Under-hood light / airflow glow -->
      <rect x="13" y="26.8" width="14" height="2.2" rx="1.1" :fill="active ? '#f6c149' : '#c6d0d4'"/>
      <path d="M14.5 32.5c0-1.6 1-2.5 1-3.5M20 33.2c0-1.6 1-2.6 1-3.7M25.5 32.5c0-1.6 1-2.5 1-3.5" :stroke="active ? '#1f8578' : '#b2c0c5'" stroke-width="1.4" stroke-linecap="round"/>
    </svg>

    <!-- 8. Electric Kettle (电水壶) -->
    <svg v-else-if="kind==='kettle'" viewBox="0 0 40 40" fill="none">
      <!-- Handle -->
      <path d="M26.5 15.5h3a3.5 3.5 0 0 1 3.5 3.5v4.5a3.5 3.5 0 0 1-3.5 3.5h-2.5" stroke="#8f9fa6" stroke-width="2" stroke-linecap="round"/>
      <!-- Body + spout -->
      <path d="M11 14.5l-3.2 1.2 2.4 3.3L11.5 30a2 2 0 0 0 2 1.8h11a2 2 0 0 0 2-1.8l1-15.5H11Z" fill="#f7f9fa" :stroke="active ? '#d88a22' : '#9fb0b7'" stroke-width="1.5" stroke-linejoin="round"/>
      <!-- Lid -->
      <rect x="11.5" y="11.8" width="15" height="2.8" rx="1.4" fill="#d9e2e5"/>
      <!-- Base -->
      <rect x="10.5" y="31.8" width="17" height="2.5" rx="1.25" fill="#6d7e85"/>
      <!-- Gentle steam -->
      <path d="M16.5 9.2c0-1.2 1.2-1.6 1.2-2.8M21.5 9.2c0-1.2 1.2-1.6 1.2-2.8" :stroke="active ? '#e59d28' : '#b8c6cb'" stroke-width="1.4" stroke-linecap="round"/>
      <!-- Temp indicator dot -->
      <circle cx="19" cy="24.5" r="2" :fill="active ? '#f0aa32' : '#9ec6d8'"/>
    </svg>

    <!-- 9. Rice Cooker (电饭锅) -->
    <svg v-else-if="kind==='cooker'" viewBox="0 0 40 40" fill="none">
      <!-- Steam lines -->
      <path d="M16.8 9.2c0-1.2 1-1.6 1-2.7M22.2 9.2c0-1.2 1-1.6 1-2.7" :stroke="active ? '#e59d28' : '#b8c6cb'" stroke-width="1.4" stroke-linecap="round"/>
      <!-- Main rounded cooker body -->
      <rect x="7.5" y="13" width="25" height="19.5" rx="6.5" fill="#f7f9fa" :stroke="active ? '#d88a22' : '#aebcc2'" stroke-width="1.5"/>
      <!-- Lid seam -->
      <path d="M8.5 19.5h23" stroke="#cfd8dc" stroke-width="1.3"/>
      <!-- Top steam vent -->
      <rect x="17" y="14.8" width="6" height="2.4" rx="1.2" fill="#d8e1e5"/>
      <!-- Front OLED pill -->
      <rect x="14" y="23.5" width="12" height="5" rx="2.5" fill="#2f3e43"/>
      <circle cx="20" cy="26" r="1.2" :fill="active ? '#f5b942' : '#6ec3b5'"/>
    </svg>

    <!-- 9b. Air Fryer (空气炸锅) -->
    <svg v-else-if="kind==='air_fryer'" viewBox="0 0 40 40" fill="none">
      <!-- Upright rounded fryer body -->
      <rect x="9.5" y="7" width="21" height="26.5" rx="6.5" fill="#f7f9fa" :stroke="active ? '#d88a22' : '#aebcc2'" stroke-width="1.5"/>
      <!-- Top touch control strip -->
      <rect x="14.2" y="10.2" width="11.6" height="4.2" rx="2.1" fill="#2f3e43"/>
      <circle cx="20" cy="12.3" r="1.1" :fill="active ? '#f5b942' : '#6ec3b5'"/>
      <!-- Pull-out basket seam -->
      <path d="M10.5 18.2h19" stroke="#cfd8dc" stroke-width="1.3"/>
      <!-- Viewing window & basket handle -->
      <rect x="13" y="20.6" width="14" height="7.4" rx="2.6" :fill="active ? '#fce4b0' : '#e8eef0'" :stroke="active ? '#df9727' : '#c6d1d6'" stroke-width="1.1"/>
      <path d="M17.2 29.8h5.6" :stroke="active ? '#c97b16' : '#6d8087'" stroke-width="2" stroke-linecap="round"/>
    </svg>

    <!-- 10. Air Conditioner (空调) -->
    <svg v-else-if="kind==='climate'" viewBox="0 0 40 40" fill="none">
      <rect x="5.5" y="10" width="29" height="13.5" rx="4" fill="#f7f9fa" :stroke="active ? '#1f8578' : '#b4c2c7'" stroke-width="1.5"/>
      <path d="M9.5 19.8h21" stroke="#85979e" stroke-width="1.5" stroke-linecap="round"/>
      <circle cx="29.5" cy="14.2" r="1.3" :fill="active ? '#1f8578' : '#b5c3c8'"/>
      <!-- Breeze lines -->
      <path d="M13 27c-.6 1.8-1.6 3.2-3 4M20 27v4.5M27 27c.6 1.8 1.6 3.2 3 4" :stroke="active ? '#37a497' : '#b8c7cc'" stroke-width="1.5" stroke-linecap="round"/>
    </svg>

    <!-- 11. Bath Heater (浴霸) -->
    <svg v-else-if="kind==='bathheater'" viewBox="0 0 40 40" fill="none">
      <rect x="6" y="10" width="28" height="20" rx="4.5" fill="#f7f9fa" :stroke="active ? '#df9727' : '#b7c4c9'" stroke-width="1.5"/>
      <!-- Warm light panel -->
      <rect x="9.5" y="13.5" width="13.5" height="13" rx="2.5" :fill="active ? '#fce4a6' : '#e8eef0'"/>
      <!-- Air vent grille -->
      <path d="M26.5 14.5h4M26.5 18h4M26.5 21.5h4M26.5 25h4" :stroke="active ? '#d88b1f' : '#96a6ac'" stroke-width="1.6" stroke-linecap="round"/>
    </svg>

    <!-- 12. Fan (风扇) -->
    <svg v-else-if="kind==='fan'" viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="17.5" r="11" fill="#f7f9fa" :stroke="active ? '#1f8578' : '#b4c2c7'" stroke-width="1.5"/>
      <!-- Fan blades -->
      <path d="M20 17.5c0-4.2 2.8-6.6 4.8-5.6s1.4 4.6-4.8 5.6ZM20 17.5c3.7 2.1 4.2 5.7 2.4 6.9s-4.7-1.1-2.4-6.9ZM20 17.5c-3.7 2.1-6.9.7-6.9-1.5s3.2-3.4 6.9 1.5Z" :fill="active ? '#41a799' : '#99acb3'" opacity="0.85"/>
      <circle cx="20" cy="17.5" r="2.2" fill="#3a4c52"/>
      <path d="M20 28.5v5M14.5 33.8h11" stroke="#85979e" stroke-width="1.8" stroke-linecap="round"/>
    </svg>

    <!-- 13. Air Purifier (空气净化器) -->
    <svg v-else-if="kind==='purifier'" viewBox="0 0 40 40" fill="none">
      <rect x="11.5" y="6" width="17" height="28" rx="4" fill="#f7f9fa" :stroke="active ? '#1f8578' : '#b7c5ca'" stroke-width="1.5"/>
      <!-- Top OLED status circle -->
      <circle cx="20" cy="14.5" r="4" fill="#2c3a40"/>
      <circle cx="20" cy="14.5" r="2.2" fill="none" :stroke="active ? '#3bc6b2' : '#7d9299'" stroke-width="1.5"/>
      <!-- Lower intake dot grid -->
      <circle cx="16" cy="23.5" r="1" fill="#9eb0b6"/>
      <circle cx="20" cy="23.5" r="1" fill="#9eb0b6"/>
      <circle cx="24" cy="23.5" r="1" fill="#9eb0b6"/>
      <circle cx="16" cy="27.2" r="1" fill="#9eb0b6"/>
      <circle cx="20" cy="27.2" r="1" fill="#9eb0b6"/>
      <circle cx="24" cy="27.2" r="1" fill="#9eb0b6"/>
      <circle cx="16" cy="30.6" r="1" fill="#9eb0b6"/>
      <circle cx="20" cy="30.6" r="1" fill="#9eb0b6"/>
      <circle cx="24" cy="30.6" r="1" fill="#9eb0b6"/>
    </svg>

    <!-- 14. Humidifier (加湿器) -->
    <svg v-else-if="kind==='humidifier'" viewBox="0 0 40 40" fill="none">
      <!-- Rising mist droplets -->
      <path d="M16.8 10.5c0-1.4 1.2-2 1.2-3.4M22 10.5c0-1.4 1.2-2 1.2-3.4" :stroke="active ? '#3da3c4' : '#b2c4cb'" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Cylinder body -->
      <rect x="11.5" y="13" width="17" height="21" rx="5.5" fill="#f6f9fa" :stroke="active ? '#2b8f9c' : '#b5c4ca'" stroke-width="1.5"/>
      <!-- Water tank window -->
      <path d="M13 24.5h14v4a4 4 0 0 1-4 4h-6a4 4 0 0 1-4-4v-4Z" :fill="active ? '#cdebf5' : '#e6eff2'"/>
      <!-- Droplet emblem -->
      <path d="M20 17.5c1.8 2.2 2.7 3.5 2.7 4.7a2.7 2.7 0 0 1-5.4 0c0-1.2.9-2.5 2.7-4.7Z" :fill="active ? '#359db8' : '#96b1bc'"/>
    </svg>

    <!-- 15. Curtain / Cover (窗帘) -->
    <svg v-else-if="kind==='cover'" viewBox="0 0 40 40" fill="none">
      <path d="M6.5 9.5h27" stroke="#6f8289" stroke-width="2" stroke-linecap="round"/>
      <!-- Left drape -->
      <path :d="active ? 'M8.5 10.5h6.5v20.5H8.5a1.5 1.5 0 0 1-1.5-1.5V12a1.5 1.5 0 0 1 1.5-1.5Z' : 'M8.5 10.5H19v20.5H8.5a1.5 1.5 0 0 1-1.5-1.5V12a1.5 1.5 0 0 1 1.5-1.5Z'" :fill="active ? '#d8ece8' : '#e6ecef'" :stroke="active ? '#1f8578' : '#9fb0b6'" stroke-width="1.4"/>
      <!-- Right drape -->
      <path :d="active ? 'M25 10.5h6.5A1.5 1.5 0 0 1 33 12v17.5a1.5 1.5 0 0 1-1.5 1.5H25V10.5Z' : 'M21 10.5h10.5A1.5 1.5 0 0 1 33 12v17.5a1.5 1.5 0 0 1-1.5 1.5H21V10.5Z'" :fill="active ? '#d8ece8' : '#e6ecef'" :stroke="active ? '#1f8578' : '#9fb0b6'" stroke-width="1.4"/>
      <!-- Window light hint when open -->
      <circle v-if="active" cx="20" cy="18.5" r="2.3" fill="#f3bf49"/>
    </svg>

    <!-- 16. TV (电视) -->
    <svg v-else-if="kind==='tv'" viewBox="0 0 40 40" fill="none">
      <rect class="dg-tv-frame" x="5.5" y="9" width="29" height="19" rx="3" :fill="active ? '#1e4e54' : '#35454b'" stroke="#273439" stroke-width="1.4"/>
      <path v-if="active" class="dg-tv-scene" d="M9.5 24l6-6.5 4.2 3.8 5.3-5.8 5.5 8.5H9.5Z" fill="#46b5a4" opacity="0.55"/>
      <path class="dg-tv-stand" d="M16 28v4M24 28v4M13 32h14" stroke="#7d8f96" stroke-width="1.6" stroke-linecap="round"/>
    </svg>

    <!-- 17. Smart Speaker (音箱 / 小爱) -->
    <svg v-else-if="kind==='speaker'" viewBox="0 0 40 40" fill="none">
      <rect x="11.5" y="7" width="17" height="26" rx="5" fill="#f5f7f8" :stroke="active ? '#1f8578' : '#b2c0c5'" stroke-width="1.5"/>
      <ellipse cx="20" cy="11" rx="5.5" ry="1.8" :fill="active ? '#3ec4b1' : '#d2dce0'"/>
      <circle cx="20" cy="23" r="4.5" fill="#e2eaed" stroke="#99abb2" stroke-width="1.2"/>
      <circle cx="20" cy="23" r="1.6" :fill="active ? '#1f8578' : '#6c7f86'"/>
    </svg>

    <!-- 18. Central Gateway (中枢网关) -->
    <svg v-else-if="kind==='gateway'" viewBox="0 0 40 40" fill="none">
      <rect x="7" y="13" width="26" height="15.5" rx="4.5" fill="#f6f8f9" stroke="#aebcc2" stroke-width="1.5"/>
      <!-- Soft signal arcs -->
      <path d="M16 10c2.2-1.8 5.8-1.8 8 0M18.3 12c1-.8 2.4-.8 3.4 0" stroke="#1f8578" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Front LED pill -->
      <rect x="15.5" y="20" width="9" height="2.4" rx="1.2" fill="#2aa392"/>
    </svg>

    <!-- 19. Smart Plug (智能插座) -->
    <svg v-else-if="kind==='plug'" viewBox="0 0 40 40" fill="none">
      <rect x="7" y="7" width="26" height="26" rx="6.5" fill="#f7f9fa" :stroke="active ? '#17826f' : '#b8c5ca'" stroke-width="1.5"/>
      <!-- 2-pin top slots -->
      <path d="M16.5 12.5v3.5M23.5 12.5v3.5" stroke="#53656c" stroke-width="1.8" stroke-linecap="round"/>
      <!-- 3-pin lower slots -->
      <path d="M20 19.5v3.2M14.5 26.8l2.2-2.6M25.5 26.8l-2.2-2.6" stroke="#53656c" stroke-width="1.8" stroke-linecap="round"/>
      <!-- Power LED -->
      <circle cx="20" cy="29.5" r="1.6" :fill="active ? '#15987e' : '#c4cfd4'"/>
    </svg>

    <!-- 20. Presence Radar Sensor (人在传感器) -->
    <svg v-else-if="kind==='presence'" viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="13.5" :fill="active ? '#e4f5f1' : '#f4f7f8'" :stroke="active ? '#1a8b78' : '#b9c6cb'" stroke-width="1.5"/>
      <circle cx="20" cy="20" r="8.6" fill="none" :stroke="active ? '#2ba08d' : '#b7c6cb'" stroke-width="1.4" stroke-dasharray="3.5 2.5"/>
      <circle cx="20" cy="20" r="3.6" :fill="active ? '#17826f' : '#7b8f96'"/>
    </svg>

    <!-- 21. Wireless Switch (无线开关) -->
    <svg v-else-if="kind==='wireless_switch'" viewBox="0 0 40 40" fill="none">
      <rect x="7.5" y="7.5" width="25" height="25" rx="6.5" fill="#f7f9fa" stroke="#bac7cc" stroke-width="1.5"/>
      <circle cx="20" cy="20" r="6.8" fill="#ffffff" stroke="#d1dce0" stroke-width="1.4"/>
      <circle cx="20" cy="20" r="2" fill="#8fa2a8"/>
    </svg>

    <!-- 22. Gas / Smoke Guard (天然气卫士) -->
    <svg v-else-if="kind==='gas'" viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="14" :fill="active ? '#fdecec' : '#f7f9fa'" :stroke="active ? '#dc4c3e' : '#b7c4ca'" stroke-width="1.5"/>
      <circle cx="20" cy="20" r="9.4" fill="none" :stroke="active ? '#ef7f73' : '#cfd9dd'" stroke-width="1.3" stroke-dasharray="2.4 2.4"/>
      <path d="M20 13.8c1.9 2.3 3.4 4.1 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-2.1 1.5-3.9 3.4-6.2Z" :fill="active ? '#dc4c3e' : '#2b9a87'"/>
      <circle cx="20" cy="21" r="1.2" fill="#ffffff"/>
    </svg>

    <!-- 23. 3D Printer (3D 打印机) -->
    <svg v-else-if="kind==='printer'" viewBox="0 0 40 40" fill="none">
      <rect x="7" y="7" width="26" height="26" rx="5.5" fill="#f7f9fa" :stroke="active ? '#1f8578' : '#b7c4ca'" stroke-width="1.5"/>
      <rect x="11" y="11.5" width="18" height="16.5" rx="2.5" :fill="active ? '#e6f5f2' : '#edf2f4'" stroke="#cdd8dc" stroke-width="1.1"/>
      <path d="M12.5 16h15" :stroke="active ? '#1f8578' : '#8da0a7'" stroke-width="1.5" stroke-linecap="round"/>
      <rect x="17.5" y="14.2" width="5" height="4.2" rx="1.2" :fill="active ? '#1f8578' : '#6c7e85'"/>
      <path d="M20 18.4v2.6" :stroke="active ? '#df9727' : '#8da0a7'" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M14.5 25.5h11" stroke="#6c7e85" stroke-width="1.8" stroke-linecap="round"/>
    </svg>

    <!-- 24. Generic Sensor (传感器) -->
    <svg v-else-if="kind==='sensor'" viewBox="0 0 40 40" fill="none">
      <rect x="8.5" y="8.5" width="23" height="23" rx="6.5" fill="#f6f9fa" stroke="#b5c4ca" stroke-width="1.5"/>
      <path d="M20 14v8.2" stroke="#1f8578" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="20" cy="24.2" r="3.2" fill="#1f8578"/>
    </svg>

    <!-- 23. Default Smart Module -->
    <svg v-else viewBox="0 0 40 40" fill="none">
      <rect x="8" y="8" width="24" height="24" rx="6.5" fill="#f5f8f9" :stroke="active ? '#1f8578' : '#b8c5ca'" stroke-width="1.5"/>
      <rect x="14" y="14" width="12" height="12" rx="3" :fill="active ? '#dcf2ee' : '#e8eff1'" :stroke="active ? '#1f8578' : '#8da0a7'" stroke-width="1.4"/>
      <circle cx="20" cy="20" r="2" :fill="active ? '#1f8578' : '#7d9097'"/>
    </svg>
  </span>
</template>

<style scoped>
.glyph {
  display: inline-grid;
  place-items: center;
  width: 100%;
  height: 100%;
  flex: none;
}

.glyph svg {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
