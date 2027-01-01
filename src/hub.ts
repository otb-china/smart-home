const addressKey = 'smart-home:hub:v1:' + location.pathname
export const securePage = location.protocol === 'https:'

export function hubAddress(input: string) {
  const raw = input.trim()
  if (!/^https?:\/\/[^/]/i.test(raw) || /[?#\\\s@]/.test(raw)) return ''
  try {
    const url = new URL(raw)
    if (url.pathname !== '/' || (securePage && url.protocol !== 'https:')) return ''
    return url.origin
  } catch { return '' }
}

function savedAddress() {
  try {
    return hubAddress(sessionStorage.getItem(addressKey) || localStorage.getItem(addressKey) || '')
  } catch { return '' }
}

// HA serves its www/qiguang directory at /local/qiguang/.
const localHub = location.pathname.startsWith('/local/qiguang/') ? hubAddress(location.origin) : ''
export const home = savedAddress() || localHub || hubAddress(import.meta.env.VITE_HA_URL ||
  (import.meta.env.DEV ? 'http://homeassistant.local:8123' : ''))

export function selectHub(address: string, persist: boolean) {
  try {
    sessionStorage.setItem(addressKey, address)
    if (persist) localStorage.setItem(addressKey, address)
  } catch { /* ignore restricted WebView storage */ }
}
