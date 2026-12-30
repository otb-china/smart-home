import {ref} from 'vue'

/**
 * 全局开发者模式开关（默认关闭）。
 * 开启后，所有设备详情弹窗底部将展示「全部状态」原始实体与底层诊断信息。
 */
export const developerMode = ref(false)

export function setDeveloperMode(enabled: boolean) {
  developerMode.value = enabled
}
