export interface MapRegion {
  key: string
  matchedRoomId: string | null
  kind: 'vector' | 'raster'
  cx: number
  cy: number
  bbox: {minX: number, minY: number, maxX: number, maxY: number}
  areaRatio: number
  color?: [number, number, number]
  tag?: 'polygon' | 'path'
  points?: string
  d?: string
  transform?: string
  worldPts?: [number, number][]
  selectedMaskUrl?: string
  editingMaskUrl?: string
  maskRect?: {x: number, y: number, width: number, height: number, transform?: string}
}

export interface ParsedVacuumMap {
  viewBox: string
  vx: number
  vy: number
  vw: number
  vh: number
  aspectRatio: number
  svgUrl?: string
  cleanSvgUrl?: string
  hasTrace: boolean
  corsBlocked?: boolean
  regions: MapRegion[]
  hitTest: (xPct: number, yPct: number) => MapRegion | null
  dispose: () => void
  summary: string
}

type Matrix = [number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function mul(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ]
}

function invertMatrix(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-10) return null
  const inv = 1 / det
  return [
    m[3] * inv,
    -m[1] * inv,
    -m[2] * inv,
    m[0] * inv,
    (m[2] * m[5] - m[3] * m[4]) * inv,
    (m[1] * m[4] - m[0] * m[5]) * inv
  ]
}

function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function parseTransform(raw: string | null): Matrix {
  let m: Matrix = [...IDENTITY]
  if (!raw) return m
  const re = /(translate|scale|rotate|matrix|skewX|skewY)\s*\(([^)]+)\)/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    const fn = match[1]!.toLowerCase()
    const nums = match[2]!.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite)
    if (fn === 'translate' && nums.length >= 1) {
      m = mul(m, [1, 0, 0, 1, nums[0]!, nums[1] ?? 0])
    } else if (fn === 'scale' && nums.length >= 1) {
      m = mul(m, [nums[0]!, 0, 0, nums[1] ?? nums[0]!, 0, 0])
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0]! * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      if (nums.length >= 3) {
        const cx = nums[1]!, cy = nums[2]!
        m = mul(m, [1, 0, 0, 1, cx, cy])
        m = mul(m, [cos, sin, -sin, cos, 0, 0])
        m = mul(m, [1, 0, 0, 1, -cx, -cy])
      } else {
        m = mul(m, [cos, sin, -sin, cos, 0, 0])
      }
    } else if (fn === 'matrix' && nums.length >= 6) {
      m = mul(m, [nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!, nums[5]!])
    } else if (fn === 'skewx' && nums.length >= 1) {
      m = mul(m, [1, 0, Math.tan((nums[0]! * Math.PI) / 180), 1, 0, 0])
    } else if (fn === 'skewy' && nums.length >= 1) {
      m = mul(m, [1, Math.tan((nums[0]! * Math.PI) / 180), 0, 1, 0, 0])
    }
  }
  return m
}

function accumulatedTransform(el: Element, root: Element): {matrix: Matrix, attr: string} {
  const chain: Element[] = []
  let cur: Element | null = el
  while (cur && cur !== root) {
    chain.push(cur)
    cur = cur.parentElement
  }
  chain.reverse()
  let m: Matrix = [...IDENTITY]
  const parts: string[] = []
  for (const node of chain) {
    const t = node.getAttribute('transform')
    if (t) {
      m = mul(m, parseTransform(t))
      parts.push(t)
    }
  }
  return {matrix: m, attr: parts.join(' ')}
}

function parseColor(raw: string | null | undefined): [number, number, number, number] | null {
  if (!raw) return null
  const s = raw.trim().toLowerCase()
  if (!s || s === 'none' || s === 'transparent' || s.startsWith('url(')) return null
  if (s === 'white') return [255, 255, 255, 1]
  if (s === 'black') return [0, 0, 0, 1]
  const hex3 = s.match(/^#([0-9a-f]{3})$/)
  if (hex3) {
    const h = hex3[1]!
    return [parseInt(h[0]! + h[0]!, 16), parseInt(h[1]! + h[1]!, 16), parseInt(h[2]! + h[2]!, 16), 1]
  }
  const hex6 = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/)
  if (hex6) {
    const h = hex6[1]!
    const a = hex6[2] ? parseInt(hex6[2], 16) / 255 : 1
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), a]
  }
  const rgb = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/)
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] !== undefined ? Number(rgb[4]) : 1]
  }
  return null
}

function isRoomRgb(r: number, g: number, b: number, a = 1): boolean {
  if (a < 0.35) return false
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const sat = max - min
  if (max < 88) return false // dark wall / outline
  if (min > 236) return false // white trace / canvas
  if (sat < 14) return false // neutral light-gray background
  return true
}

function parseStyleProp(styleAttr: string | null, prop: string): string | null {
  if (!styleAttr) return null
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i')
  const m = styleAttr.match(re)
  return m ? m[1]!.trim() : null
}

function buildCssRuleMap(svg: Element): Map<string, {fill?: string, stroke?: string}> {
  const map = new Map<string, {fill?: string, stroke?: string}>()
  const styles = Array.from(svg.querySelectorAll('style'))
  for (const st of styles) {
    const text = st.textContent || ''
    const ruleRe = /([.#]?[a-zA-Z0-9_-]+)\s*\{([^}]+)\}/g
    let m: RegExpExecArray | null
    while ((m = ruleRe.exec(text))) {
      const sel = m[1]!.trim()
      const body = m[2]!
      const fill = parseStyleProp(body, 'fill') ?? undefined
      const stroke = parseStyleProp(body, 'stroke') ?? undefined
      if (fill || stroke) map.set(sel, {...map.get(sel), ...(fill ? {fill} : {}), ...(stroke ? {stroke} : {})})
    }
  }
  return map
}

function resolveVisualProp(
  el: Element,
  root: Element,
  prop: 'fill' | 'stroke',
  cssMap: Map<string, {fill?: string, stroke?: string}>
): string | null {
  let cur: Element | null = el
  while (cur && cur !== root.parentElement) {
    const inline = parseStyleProp(cur.getAttribute('style'), prop)
    if (inline) return inline
    const attr = cur.getAttribute(prop)
    if (attr) return attr
    const id = cur.getAttribute('id')
    if (id && cssMap.get('#' + id)?.[prop]) return cssMap.get('#' + id)![prop]!
    const cls = cur.getAttribute('class')
    if (cls) {
      for (const c of cls.trim().split(/\s+/)) {
        if (cssMap.get('.' + c)?.[prop]) return cssMap.get('.' + c)![prop]!
      }
    }
    const tag = cur.tagName.toLowerCase()
    if (cssMap.get(tag)?.[prop]) return cssMap.get(tag)![prop]!
    if (cur === root) break
    cur = cur.parentElement
  }
  return null
}

function parsePointsAttr(points: string): [number, number][] {
  const nums = points.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite)
  const pts: [number, number][] = []
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i]!, nums[i + 1]!])
  }
  return pts
}

interface ParsedSubpath {
  d: string
  pts: [number, number][]
}

function parsePathSubpaths(d: string): ParsedSubpath[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g)
  if (!tokens) return []
  const subpaths: ParsedSubpath[] = []
  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let curPts: [number, number][] = []
  let curD: string[] = []
  const num = () => Number(tokens[i++])

  const flush = () => {
    if (curPts.length >= 3) {
      subpaths.push({d: curD.join(' ') + ' Z', pts: curPts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))})
    }
    curPts = []
    curD = []
  }

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i]!)) {
      cmd = tokens[i++]!
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx
        cy = sy
        flush()
      }
      continue
    }
    switch (cmd) {
      case 'M':
        if (curPts.length >= 3) flush()
        cx = num(); cy = num(); sx = cx; sy = cy
        curPts.push([cx, cy]); curD.push(`M${cx} ${cy}`)
        cmd = 'L'
        break
      case 'm':
        if (curPts.length >= 3) flush()
        cx += num(); cy += num(); sx = cx; sy = cy
        curPts.push([cx, cy]); curD.push(`M${cx} ${cy}`)
        cmd = 'l'
        break
      case 'L':
        cx = num(); cy = num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'l':
        cx += num(); cy += num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'H':
        cx = num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'h':
        cx += num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'V':
        cy = num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'v':
        cy += num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'C': {
        const x1 = num(), y1 = num(), x2 = num(), y2 = num()
        cx = num(); cy = num()
        curPts.push([cx, cy]); curD.push(`C${x1} ${y1} ${x2} ${y2} ${cx} ${cy}`)
        break
      }
      case 'c': {
        const x1 = cx + num(), y1 = cy + num(), x2 = cx + num(), y2 = cy + num()
        cx += num(); cy += num()
        curPts.push([cx, cy]); curD.push(`C${x1} ${y1} ${x2} ${y2} ${cx} ${cy}`)
        break
      }
      case 'S':
      case 'Q': {
        const x1 = num(), y1 = num()
        cx = num(); cy = num()
        curPts.push([cx, cy]); curD.push(`${cmd}${x1} ${y1} ${cx} ${cy}`)
        break
      }
      case 's':
      case 'q': {
        const x1 = cx + num(), y1 = cy + num()
        cx += num(); cy += num()
        curPts.push([cx, cy]); curD.push(`${cmd.toUpperCase()}${x1} ${y1} ${cx} ${cy}`)
        break
      }
      case 'T':
        cx = num(); cy = num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 't':
        cx += num(); cy += num()
        curPts.push([cx, cy]); curD.push(`L${cx} ${cy}`)
        break
      case 'A': {
        const rx = num(), ry = num(), rot = num(), laf = num(), sf = num()
        cx = num(); cy = num()
        curPts.push([cx, cy]); curD.push(`A${rx} ${ry} ${rot} ${laf} ${sf} ${cx} ${cy}`)
        break
      }
      case 'a': {
        const rx = num(), ry = num(), rot = num(), laf = num(), sf = num()
        cx += num(); cy += num()
        curPts.push([cx, cy]); curD.push(`A${rx} ${ry} ${rot} ${laf} ${sf} ${cx} ${cy}`)
        break
      }
      default:
        i++
    }
  }
  if (curPts.length >= 3) flush()
  return subpaths
}

function polygonArea(pts: [number, number][]): number {
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!
    const [x1, y1] = pts[(i + 1) % pts.length]!
    area += x0 * y1 - x1 * y0
  }
  return Math.abs(area) * 0.5
}

function pointInPolygon(x: number, y: number, pts: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!
    const [xj, yj] = pts[j]!
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function distSqToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-12) return (px - x1) ** 2 + (py - y1) ** 2
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
  const projX = x1 + t * dx
  const projY = y1 + t * dy
  return (px - projX) ** 2 + (py - projY) ** 2
}

function minEdgeDistSq(px: number, py: number, pts: [number, number][]): number {
  let minD = Infinity
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x1, y1] = pts[j]!
    const [x2, y2] = pts[i]!
    const d = distSqToSegment(px, py, x1, y1, x2, y2)
    if (d < minD) minD = d
  }
  return minD
}

function polygonVisualCenter(pts: [number, number][]): {center: [number, number], minX: number, minY: number, maxX: number, maxY: number} | null {
  if (pts.length < 3) return null
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  let area = 0, cx = 0, cy = 0
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!
    const [x1, y1] = pts[(i + 1) % pts.length]!
    if (x0 < minX) minX = x0
    if (x0 > maxX) maxX = x0
    if (y0 < minY) minY = y0
    if (y0 > maxY) maxY = y0
    const cross = x0 * y1 - x1 * y0
    area += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  let bestX = (minX + maxX) / 2
  let bestY = (minY + maxY) / 2
  let bestScore = -1

  if (Math.abs(area) > 1e-3) {
    const px = cx / (3 * area)
    const py = cy / (3 * area)
    if (pointInPolygon(px, py, pts)) {
      bestX = px
      bestY = py
      bestScore = minEdgeDistSq(px, py, pts)
    }
  }

  // Grid-sample pole of inaccessibility so L-shaped rooms always place labels strictly inside the widest area
  const steps = 11
  const dx = (maxX - minX) / (steps + 1)
  const dy = (maxY - minY) / (steps + 1)
  if (dx > 0 && dy > 0) {
    for (let gy = 1; gy <= steps; gy++) {
      const y = minY + gy * dy
      for (let gx = 1; gx <= steps; gx++) {
        const x = minX + gx * dx
        if (!pointInPolygon(x, y, pts)) continue
        const score = minEdgeDistSq(x, y, pts)
        if (score > bestScore) {
          bestScore = score
          bestX = x
          bestY = y
        }
      }
    }
  }

  return {center: [bestX, bestY], minX, minY, maxX, maxY}
}

function matchRoomId(el: Element, knownIds: Set<string>, nameToId: Map<string, string>): string | null {
  const candidates: string[] = []
  const attrs = ['data-room-id', 'data-segment-id', 'data-subset-id', 'data-id', 'id', 'class']
  for (const node of [el, el.parentElement]) {
    if (!node || node.tagName.toLowerCase() === 'svg') continue
    for (const a of attrs) {
      const val = node.getAttribute(a)
      if (val) candidates.push(val)
    }
  }
  const titleText = el.querySelector('title')?.textContent?.trim()
  if (titleText) candidates.push(titleText)

  for (const raw of candidates) {
    const tokens = raw.trim().split(/\s+/)
    for (const tok of tokens) {
      if (knownIds.has(tok)) return tok
      const low = tok.toLowerCase()
      if (nameToId.has(low)) return nameToId.get(low)!
      const m = tok.match(/(?:^|[-_])(?:room|segment|subset|area|ar|r|s)[-_]?(\d+)(?:$|[-_])/i)
      if (m && knownIds.has(m[1]!)) return m[1]!
    }
  }
  return null
}

function insideDefs(el: Element): boolean {
  let cur: Element | null = el.parentElement
  while (cur) {
    const tag = cur.tagName.toLowerCase()
    if (tag === 'defs' || tag === 'clippath' || tag === 'pattern' || tag === 'marker') return true
    cur = cur.parentElement
  }
  return false
}

function isTraceElement(el: Element, root: Element, cssMap: Map<string, {fill?: string, stroke?: string}>): boolean {
  const tag = el.tagName.toLowerCase()
  if (!['path', 'polyline', 'g'].includes(tag)) return false
  const idCls = ((el.getAttribute('id') || '') + ' ' + (el.getAttribute('class') || '') + ' ' +
    (el.parentElement?.getAttribute('id') || '') + ' ' + (el.parentElement?.getAttribute('class') || '')).trim()
  if (/(trace|track|clean.?path)/i.test(idCls) && !/(room|segment|subset|wall|outline)/i.test(idCls)) {
    return tag !== 'g'
  }
  if (tag !== 'path' && tag !== 'polyline') return false
  const fillRaw = resolveVisualProp(el, root, 'fill', cssMap)
  const fillColor = parseColor(fillRaw)
  if (fillColor && fillColor[3] > 0.1) return false
  const strokeRaw = resolveVisualProp(el, root, 'stroke', cssMap)
  const strokeColor = parseColor(strokeRaw)
  if (!strokeColor) return false
  const [r, g, b] = strokeColor
  if (r < 220 || g < 220 || b < 220) return false
  const geomLen = tag === 'path' ? (el.getAttribute('d') || '').length : (el.getAttribute('points') || '').length
  return geomLen >= 90
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2)
}

interface RasterSegmentation {
  regions: MapRegion[]
  hitTest: (xPct: number, yPct: number) => MapRegion | null
}

function segmentImageToRegions(
  img: HTMLImageElement,
  placement: {x: number, y: number, width: number, height: number, transform?: string, matrix: Matrix},
  view: {vx: number, vy: number, vw: number, vh: number}
): RasterSegmentation {
  const natW = img.naturalWidth || Math.round(placement.width) || 256
  const natH = img.naturalHeight || Math.round(placement.height) || 256
  if (natW <= 4 || natH <= 4) return {regions: [], hitTest: () => null}

  const maxSide = 300
  const scale = Math.min(1, maxSide / Math.max(natW, natH))
  const w = Math.max(16, Math.round(natW * scale))
  const h = Math.max(16, Math.round(natH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', {willReadFrequently: true})
  if (!ctx) return {regions: [], hitTest: () => null}
  ctx.drawImage(img, 0, 0, w, h)

  let data: Uint8ClampedArray
  try {
    data = ctx.getImageData(0, 0, w, h).data
  } catch {
    return {regions: [], hitTest: () => null}
  }

  const totalPixels = w * h
  const isRoom = new Uint8Array(totalPixels)
  const rr = new Uint8Array(totalPixels)
  const rg = new Uint8Array(totalPixels)
  const rb = new Uint8Array(totalPixels)
  const isWall = new Uint8Array(totalPixels)

  for (let p = 0; p < totalPixels; p++) {
    const o = p * 4
    const r = data[o]!, g = data[o + 1]!, b = data[o + 2]!, a = data[o + 3]!
    const max = Math.max(r, g, b)
    if (a >= 120 && max < 90) {
      isWall[p] = 1
      continue
    }
    if (a >= 100 && isRoomRgb(r, g, b, a / 255)) {
      isRoom[p] = 1
      rr[p] = r
      rg[p] = g
      rb[p] = b
    }
  }

  // Bridge thin 1-3px diagonal hatching or interior trace pixels without crossing dark walls
  const bridged = new Uint8Array(isRoom)
  const br = new Uint8Array(rr)
  const bg = new Uint8Array(rg)
  const bb = new Uint8Array(rb)
  const MAX_GAP = 3

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      if (isRoom[p] || isWall[p]) continue
      if (data[p * 4 + 3]! < 100) continue
      // Check horizontal span
      let lx = -1, rx = -1
      for (let d = 1; d <= MAX_GAP && x - d >= 0; d++) {
        const q = y * w + (x - d)
        if (isWall[q]) break
        if (isRoom[q]) { lx = q; break }
      }
      if (lx >= 0) {
        for (let d = 1; d <= MAX_GAP && x + d < w; d++) {
          const q = y * w + (x + d)
          if (isWall[q]) break
          if (isRoom[q]) { rx = q; break }
        }
      }
      if (lx >= 0 && rx >= 0 && colorDist(rr[lx]!, rg[lx]!, rb[lx]!, rr[rx]!, rg[rx]!, rb[rx]!) <= 42) {
        bridged[p] = 1
        br[p] = (rr[lx]! + rr[rx]!) >> 1
        bg[p] = (rg[lx]! + rg[rx]!) >> 1
        bb[p] = (rb[lx]! + rb[rx]!) >> 1
        continue
      }
      // Check vertical span
      let ty = -1, by = -1
      for (let d = 1; d <= MAX_GAP && y - d >= 0; d++) {
        const q = (y - d) * w + x
        if (isWall[q]) break
        if (isRoom[q]) { ty = q; break }
      }
      if (ty >= 0) {
        for (let d = 1; d <= MAX_GAP && y + d < h; d++) {
          const q = (y + d) * w + x
          if (isWall[q]) break
          if (isRoom[q]) { by = q; break }
        }
      }
      if (ty >= 0 && by >= 0 && colorDist(rr[ty]!, rg[ty]!, rb[ty]!, rr[by]!, rg[by]!, rb[by]!) <= 42) {
        bridged[p] = 1
        br[p] = (rr[ty]! + rr[by]!) >> 1
        bg[p] = (rg[ty]! + rg[by]!) >> 1
        bb[p] = (rb[ty]! + rb[by]!) >> 1
      }
    }
  }

  let totalColored = 0
  for (let p = 0; p < totalPixels; p++) if (bridged[p]) totalColored++
  if (totalColored < 32) return {regions: [], hitTest: () => null}

  // BFS 4-connected components grouped by similar pastel room color
  const labels = new Int16Array(totalPixels)
  labels.fill(-1)
  const queue = new Int32Array(totalPixels)
  const comps: {
    id: number
    pixels: number[]
    minX: number
    maxX: number
    minY: number
    maxY: number
    sumR: number
    sumG: number
    sumB: number
  }[] = []

  const minPixels = Math.max(24, Math.floor(totalColored * 0.011))
  let nextId = 0

  for (let start = 0; start < totalPixels; start++) {
    if (!bridged[start] || labels[start] !== -1) continue
    const cid = nextId++
    let head = 0, tail = 0
    queue[tail++] = start
    labels[start] = cid
    const pixels: number[] = []
    let minX = w, maxX = 0, minY = h, maxY = 0
    let sumR = 0, sumG = 0, sumB = 0
    const seedR = br[start]!, seedG = bg[start]!, seedB = bb[start]!

    while (head < tail) {
      const p = queue[head++]!
      pixels.push(p)
      const x = p % w
      const y = (p - x) / w
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const pr = br[p]!, pg = bg[p]!, pb = bb[p]!
      sumR += pr; sumG += pg; sumB += pb

      const tryNeighbor = (q: number) => {
        if (!bridged[q] || labels[q] !== -1) return
        if (
          colorDist(pr, pg, pb, br[q]!, bg[q]!, bb[q]!) <= 34 &&
          colorDist(seedR, seedG, seedB, br[q]!, bg[q]!, bb[q]!) <= 54
        ) {
          labels[q] = cid
          queue[tail++] = q
        }
      }
      if (x > 0) tryNeighbor(p - 1)
      if (x + 1 < w) tryNeighbor(p + 1)
      if (y > 0) tryNeighbor(p - w)
      if (y + 1 < h) tryNeighbor(p + w)
    }

    if (pixels.length >= minPixels && pixels.length <= totalPixels * 0.85) {
      comps.push({id: cid, pixels, minX, maxX, minY, maxY, sumR, sumG, sumB})
    }
  }

  if (!comps.length) return {regions: [], hitTest: () => null}
  comps.sort((a, b) => b.pixels.length - a.pixels.length)
  const kept = comps.slice(0, 30)

  // Remap final dense label grid for O(1) hit-testing
  const denseGrid = new Int16Array(totalPixels)
  denseGrid.fill(-1)

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = w
  maskCanvas.height = h
  const maskCtx = maskCanvas.getContext('2d')

  const regions: MapRegion[] = []

  const pixelToViewPct = (px: number, py: number): [number, number] => {
    const ix = placement.x + ((px + 0.5) / w) * placement.width
    const iy = placement.y + ((py + 0.5) / h) * placement.height
    const [wx, wy] = applyMatrix(placement.matrix, ix, iy)
    return [
      Math.max(4, Math.min(96, ((wx - view.vx) / view.vw) * 100)),
      Math.max(5, Math.min(95, ((wy - view.vy) / view.vh) * 100))
    ]
  }

  kept.forEach((comp, idx) => {
    for (const p of comp.pixels) denseGrid[p] = idx

    // 2-pass distance transform within component bbox to find best interior label point
    const bw = comp.maxX - comp.minX + 1
    const bh = comp.maxY - comp.minY + 1
    const dist = new Uint16Array(bw * bh)
    const INF = 65000
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const gp = (comp.minY + y) * w + (comp.minX + x)
        if (denseGrid[gp] !== idx) {
          dist[y * bw + x] = 0
          continue
        }
        let d = INF
        if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) d = 1
        if (x > 0) d = Math.min(d, dist[y * bw + x - 1]! + 1)
        if (y > 0) d = Math.min(d, dist[(y - 1) * bw + x]! + 1)
        dist[y * bw + x] = d
      }
    }
    let bestD = 0
    let bestX = Math.round((comp.minX + comp.maxX) / 2)
    let bestY = Math.round((comp.minY + comp.maxY) / 2)
    for (let y = bh - 1; y >= 0; y--) {
      for (let x = bw - 1; x >= 0; x--) {
        const o = y * bw + x
        let d = dist[o]!
        if (d === 0) continue
        if (x + 1 < bw) d = Math.min(d, dist[o + 1]! + 1)
        if (y + 1 < bh) d = Math.min(d, dist[o + bw]! + 1)
        dist[o] = d
        if (d > bestD) {
          bestD = d
          bestX = comp.minX + x
          bestY = comp.minY + y
        }
      }
    }

    const [cx, cy] = pixelToViewPct(bestX, bestY)
    const [bx1, by1] = pixelToViewPct(comp.minX, comp.minY)
    const [bx2, by2] = pixelToViewPct(comp.maxX, comp.maxY)

    // Render crisp transparent-background highlight masks (selected & editing)
    let selectedMaskUrl: string | undefined
    let editingMaskUrl: string | undefined
    if (maskCtx) {
      const renderMask = (fillRgba: [number, number, number, number], borderRgba: [number, number, number, number]) => {
        const imgData = maskCtx.createImageData(w, h)
        const out = imgData.data
        for (const p of comp.pixels) {
          const x = p % w
          const y = (p - x) / w
          // Border thickness ~2px at 300px grid
          let edge = false
          for (let dy = -1; dy <= 1 && !edge; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, ny = y + dy
              if (nx < 0 || nx >= w || ny < 0 || ny >= h || denseGrid[ny * w + nx] !== idx) {
                edge = true
                break
              }
            }
          }
          const col = edge ? borderRgba : fillRgba
          const o = p * 4
          out[o] = col[0]
          out[o + 1] = col[1]
          out[o + 2] = col[2]
          out[o + 3] = col[3]
        }
        maskCtx.putImageData(imgData, 0, 0)
        return maskCanvas.toDataURL('image/png')
      }
      selectedMaskUrl = renderMask([21, 118, 107, 88], [18, 102, 93, 240])
      editingMaskUrl = renderMask([15, 148, 136, 78], [13, 118, 109, 245])
    }

    regions.push({
      key: `r${idx}`,
      matchedRoomId: null,
      kind: 'raster',
      cx,
      cy,
      bbox: {
        minX: Math.min(bx1, bx2),
        minY: Math.min(by1, by2),
        maxX: Math.max(bx1, bx2),
        maxY: Math.max(by1, by2)
      },
      areaRatio: comp.pixels.length / totalColored,
      color: [
        Math.round(comp.sumR / comp.pixels.length),
        Math.round(comp.sumG / comp.pixels.length),
        Math.round(comp.sumB / comp.pixels.length)
      ],
      selectedMaskUrl,
      editingMaskUrl,
      maskRect: {
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
        transform: placement.transform || undefined
      }
    })
  })

  const invMat = invertMatrix(placement.matrix)
  const hitTest = (xPct: number, yPct: number): MapRegion | null => {
    if (!invMat || placement.width <= 0 || placement.height <= 0) return null
    const wx = view.vx + (xPct / 100) * view.vw
    const wy = view.vy + (yPct / 100) * view.vh
    const [ix, iy] = applyMatrix(invMat, wx, wy)
    const px = Math.floor(((ix - placement.x) / placement.width) * w)
    const py = Math.floor(((iy - placement.y) / placement.height) * h)
    if (px < 0 || px >= w || py < 0 || py >= h) return null
    const direct = denseGrid[py * w + px]!
    if (direct >= 0) return regions[direct] ?? null
    // Forgiving 3px radius for mobile taps near a wall or thin line
    for (let rad = 1; rad <= 3; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue
          const nx = px + dx, ny = py + dy
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue
          const hit = denseGrid[ny * w + nx]!
          if (hit >= 0) return regions[hit] ?? null
        }
      }
    }
    return null
  }

  return {regions, hitTest}
}

function serializeSvgBlob(svg: Element, vw: number, vh: number): string {
  const clone = svg.cloneNode(true) as Element
  const maxDim = Math.max(vw, vh, 1)
  const pxScale = 800 / maxDim
  const outW = Math.max(32, Math.round(vw * pxScale))
  const outH = Math.max(32, Math.round(vh * pxScale))
  clone.setAttribute('width', String(outW))
  clone.setAttribute('height', String(outH))
  if (!clone.getAttribute('preserveAspectRatio')) {
    clone.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  }
  const xml = new XMLSerializer().serializeToString(clone)
  return URL.createObjectURL(new Blob([xml], {type: 'image/svg+xml;charset=utf-8'}))
}

export async function parseVacuumSvgMap(
  signedUrl: string,
  rooms: {id: string, rawName?: string}[],
  devProxyUrl?: string
): Promise<ParsedVacuumMap | null> {
  const createdUrls: string[] = []
  const dispose = () => {
    for (const u of createdUrls) {
      try { URL.revokeObjectURL(u) } catch { /* ignore */ }
    }
    createdUrls.length = 0
  }

  try {
    let res: Response | null = null
    try {
      res = await fetch(signedUrl, {mode: 'cors', credentials: 'omit'})
    } catch {
      if (devProxyUrl) {
        res = await fetch(devProxyUrl, {credentials: 'same-origin'})
      } else {
        return {
          viewBox: '0 0 100 100',
          vx: 0, vy: 0, vw: 100, vh: 100,
          aspectRatio: 1,
          hasTrace: false,
          corsBlocked: true,
          regions: [],
          hitTest: () => null,
          dispose,
          summary: 'HA 图片接口未开放跨域（仅展示底图）'
        }
      }
    }
    if (!res.ok) {
      return {
        viewBox: '0 0 100 100',
        vx: 0, vy: 0, vw: 100, vh: 100,
        aspectRatio: 1,
        hasTrace: false,
        regions: [],
        hitTest: () => null,
        dispose,
        summary: `请求失败 (HTTP ${res.status})`
      }
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase()

    // Non-SVG raster image fallback (PNG / WebP / JPEG)
    if (!ct.includes('svg') && ct.startsWith('image/')) {
      const blob = await res.blob()
      const blobUrl = URL.createObjectURL(blob)
      createdUrls.push(blobUrl)
      const img = await loadImage(blobUrl)
      if (!img || !img.naturalWidth || !img.naturalHeight) {
        return {
          viewBox: '0 0 100 100',
          vx: 0, vy: 0, vw: 100, vh: 100,
          aspectRatio: 1,
          svgUrl: blobUrl,
          hasTrace: false,
          regions: [],
          hitTest: () => null,
          dispose,
          summary: `位图 (${ct})`
        }
      }
      const vw = img.naturalWidth
      const vh = img.naturalHeight
      const seg = segmentImageToRegions(
        img,
        {x: 0, y: 0, width: vw, height: vh, matrix: IDENTITY},
        {vx: 0, vy: 0, vw, vh}
      )
      return {
        viewBox: `0 0 ${vw} ${vh}`,
        vx: 0, vy: 0, vw, vh,
        aspectRatio: vw / vh,
        svgUrl: blobUrl,
        hasTrace: false,
        regions: seg.regions,
        hitTest: seg.hitTest,
        dispose,
        summary: `位图 ${vw}×${vh} · 识别分区:${seg.regions.length}`
      }
    }

    const text = await res.text()
    if (!text.includes('<svg')) {
      return {
        viewBox: '0 0 100 100',
        vx: 0, vy: 0, vw: 100, vh: 100,
        aspectRatio: 1,
        hasTrace: false,
        regions: [],
        hitTest: () => null,
        dispose,
        summary: `非 SVG 图片 (${ct || 'unknown'})`
      }
    }

    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    const svg = doc.querySelector('svg')
    if (!svg) return null

    let vx = 0, vy = 0, vw = 0, vh = 0
    const vbRaw = svg.getAttribute('viewBox')
    if (vbRaw) {
      const nums = vbRaw.trim().split(/[\s,]+/).map(Number)
      if (nums.length === 4 && nums.every(Number.isFinite) && nums[2]! > 0 && nums[3]! > 0) {
        ;[vx, vy, vw, vh] = nums as [number, number, number, number]
      }
    }
    if (vw <= 0 || vh <= 0) {
      vw = Number.parseFloat(svg.getAttribute('width') || '0')
      vh = Number.parseFloat(svg.getAttribute('height') || '0')
    }
    if (vw <= 0 || vh <= 0) {
      vw = 400
      vh = 400
    }
    const viewBox = `${vx} ${vy} ${vw} ${vh}`
    const aspectRatio = vw / vh
    const cssMap = buildCssRuleMap(svg)

    // Always produce a dimension-fixed SVG Blob URL so <img> NEVER collapses to 0×0!
    const svgUrl = serializeSvgBlob(svg, vw, vh)
    createdUrls.push(svgUrl)

    // Identify white/light cleaning trace paths so user can toggle clean floorplan vs live trace
    const allDrawable = Array.from(svg.querySelectorAll('path, polyline')).filter(el => !insideDefs(el))
    const traceIndices: number[] = []
    allDrawable.forEach((el, idx) => {
      if (isTraceElement(el, svg, cssMap)) traceIndices.push(idx)
    })

    let cleanSvgUrl: string | undefined
    const hasTrace = traceIndices.length > 0
    if (hasTrace) {
      const cleanSvg = svg.cloneNode(true) as Element
      const cleanDrawable = Array.from(cleanSvg.querySelectorAll('path, polyline')).filter(el => !insideDefs(el))
      for (const idx of traceIndices) {
        const el = cleanDrawable[idx]
        if (el) el.setAttribute('opacity', '0')
      }
      cleanSvgUrl = serializeSvgBlob(cleanSvg, vw, vh)
      createdUrls.push(cleanSvgUrl)
    }

    // Tier 1 & Tier 2: Vector <polygon> and <path> extraction
    const knownIds = new Set(rooms.map(r => r.id))
    const nameToId = new Map<string, string>()
    for (const r of rooms) {
      const n = (r.rawName ?? '').trim().toLowerCase()
      if (n) nameToId.set(n, r.id)
    }

    const polygons = Array.from(svg.querySelectorAll('polygon')).filter(el => !insideDefs(el))
    const paths = Array.from(svg.querySelectorAll('path')).filter(el => !insideDefs(el))
    const images = Array.from(svg.querySelectorAll('image')).filter(el => !insideDefs(el))
    const mapArea = vw * vh
    const vectorRegions: MapRegion[] = []
    const sampleTags: string[] = []
    let autoMatchedCount = 0

    const pushVectorShape = (
      el: Element,
      tag: 'polygon' | 'path',
      rawPts: [number, number][],
      geom: {points?: string, d?: string},
      forcedId: string | null,
      rgb: [number, number, number] | undefined
    ) => {
      if (rawPts.length < 3) return
      const {matrix, attr} = accumulatedTransform(el, svg)
      const worldPts = rawPts.map(([x, y]) => applyMatrix(matrix, x, y))
      const area = polygonArea(worldPts)
      const areaRatio = area / mapArea
      if (!forcedId && (areaRatio < 0.005 || areaRatio > 0.72)) return
      const vc = polygonVisualCenter(worldPts)
      if (!vc) return
      const [cxWorld, cyWorld] = vc.center
      const cx = Math.max(5, Math.min(95, ((cxWorld - vx) / vw) * 100))
      const cy = Math.max(6, Math.min(94, ((cyWorld - vy) / vh) * 100))
      if (forcedId) autoMatchedCount++
      vectorRegions.push({
        key: `v${vectorRegions.length}`,
        matchedRoomId: forcedId,
        kind: 'vector',
        cx,
        cy,
        bbox: {
          minX: ((vc.minX - vx) / vw) * 100,
          minY: ((vc.minY - vy) / vh) * 100,
          maxX: ((vc.maxX - vx) / vw) * 100,
          maxY: ((vc.maxY - vy) / vh) * 100
        },
        areaRatio,
        color: rgb,
        tag,
        points: geom.points,
        d: geom.d,
        transform: attr || undefined,
        worldPts
      })
    }

    const inspectVector = (el: Element, tag: 'polygon' | 'path') => {
      if (sampleTags.length < 5) {
        const id = el.getAttribute('id')
        const cls = el.getAttribute('class')
        const fill = resolveVisualProp(el, svg, 'fill', cssMap)
        const desc = [tag, id && `#${id}`, cls && `.${cls}`, fill && `[${fill.slice(0, 12)}]`].filter(Boolean).join('')
        if (desc && !sampleTags.includes(desc)) sampleTags.push(desc)
      }
      const rid = matchRoomId(el, knownIds, nameToId)
      const fillRaw = resolveVisualProp(el, svg, 'fill', cssMap)
      const fillRgba = parseColor(fillRaw)
      const coloredRoom = fillRgba && isRoomRgb(fillRgba[0], fillRgba[1], fillRgba[2], fillRgba[3])
      if (!rid && !coloredRoom) return
      const rgb: [number, number, number] | undefined = fillRgba ? [fillRgba[0], fillRgba[1], fillRgba[2]] : undefined

      if (tag === 'polygon') {
        const ptsAttr = el.getAttribute('points') || ''
        pushVectorShape(el, 'polygon', parsePointsAttr(ptsAttr), {points: ptsAttr}, rid, rgb)
      } else {
        const dAttr = el.getAttribute('d') || ''
        const subs = parsePathSubpaths(dAttr)
        if (subs.length <= 1) {
          const pts = subs[0]?.pts ?? []
          pushVectorShape(el, 'path', pts, {d: dAttr}, rid, rgb)
        } else {
          // Compound path with multiple room subpaths (e.g. grouped by color): split each closed subpath
          for (const sub of subs) {
            pushVectorShape(el, 'path', sub.pts, {d: sub.d}, subs.length === 1 ? rid : null, rgb)
          }
        }
      }
    }

    for (const el of polygons) inspectVector(el, 'polygon')
    for (const el of paths) inspectVector(el, 'path')

    // Prefer vector regions if explicit IDs matched OR >= 2 colored room shapes were extracted
    const matchedVectors = vectorRegions.filter(r => r.matchedRoomId)
    if (matchedVectors.length >= 2 || vectorRegions.length >= 2) {
      const chosen = matchedVectors.length >= 2 ? matchedVectors : vectorRegions
      // Smallest area first when hit-testing so nested/adjacent rooms pick the tighter polygon
      const hitOrder = [...chosen].sort((a, b) => a.areaRatio - b.areaRatio)
      const hitTest = (xPct: number, yPct: number): MapRegion | null => {
        const wx = vx + (xPct / 100) * vw
        const wy = vy + (yPct / 100) * vh
        for (const r of hitOrder) {
          if (r.worldPts && pointInPolygon(wx, wy, r.worldPts)) return r
        }
        return null
      }
      const summary = `SVG(${Math.round(vw)}×${Math.round(vh)}) 矢量分区:${chosen.length} · 自动匹配:${autoMatchedCount}/${rooms.length}` +
        (hasTrace ? ' · 含轨迹' : '')
      return {
        viewBox, vx, vy, vw, vh, aspectRatio,
        svgUrl, cleanSvgUrl, hasTrace,
        regions: chosen,
        hitTest,
        dispose,
        summary
      }
    }

    // Tier 3: Embedded base64 PNG <image> inside SVG (standard in deebot-client!)
    for (const imgEl of images) {
      const href = imgEl.getAttribute('href')
        || imgEl.getAttribute('xlink:href')
        || imgEl.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
        || ''
      if (!href.startsWith('data:image/')) continue
      const loaded = await loadImage(href)
      if (!loaded) continue
      const ix = Number.parseFloat(imgEl.getAttribute('x') || '0') || 0
      const iy = Number.parseFloat(imgEl.getAttribute('y') || '0') || 0
      const iw = Number.parseFloat(imgEl.getAttribute('width') || '0') || loaded.naturalWidth || vw
      const ih = Number.parseFloat(imgEl.getAttribute('height') || '0') || loaded.naturalHeight || vh
      const {matrix, attr} = accumulatedTransform(imgEl, svg)
      const seg = segmentImageToRegions(
        loaded,
        {x: ix, y: iy, width: iw, height: ih, transform: attr || undefined, matrix},
        {vx, vy, vw, vh}
      )
      if (seg.regions.length >= 2) {
        const summary = `SVG(${Math.round(vw)}×${Math.round(vh)}) 底图识别:${seg.regions.length}区` +
          (hasTrace ? ' · 含轨迹' : '')
        return {
          viewBox, vx, vy, vw, vh, aspectRatio,
          svgUrl, cleanSvgUrl, hasTrace,
          regions: seg.regions,
          hitTest: seg.hitTest,
          dispose,
          summary
        }
      }
    }

    // Tier 4: Universal SVG-to-Canvas segmentation fallback (handles <rect>, <use>, <pattern>, etc.)
    const segSvg = svg.cloneNode(true) as Element
    const segDrawable = Array.from(segSvg.querySelectorAll('path, polyline')).filter(el => !insideDefs(el))
    for (const idx of traceIndices) {
      segDrawable[idx]?.setAttribute('opacity', '0')
    }
    // Hide pattern overlays and tiny icon markers in segmentation-only copy
    for (const node of Array.from(segSvg.querySelectorAll('use, circle, text'))) {
      if (!insideDefs(node)) node.setAttribute('opacity', '0')
    }
    for (const node of Array.from(segSvg.querySelectorAll('[fill^="url("]'))) {
      if (!insideDefs(node)) node.setAttribute('opacity', '0')
    }
    const segBlobUrl = serializeSvgBlob(segSvg, vw, vh)
    let segRegions: MapRegion[] = []
    let segHitTest: (xPct: number, yPct: number) => MapRegion | null = () => null
    try {
      const rendered = await loadImage(segBlobUrl)
      if (rendered) {
        const seg = segmentImageToRegions(
          rendered,
          {x: vx, y: vy, width: vw, height: vh, matrix: IDENTITY},
          {vx, vy, vw, vh}
        )
        segRegions = seg.regions
        segHitTest = seg.hitTest
      }
    } finally {
      try { URL.revokeObjectURL(segBlobUrl) } catch { /* ignore */ }
    }

    const summary = `SVG(${Math.round(vw)}×${Math.round(vh)}) poly:${polygons.length} path:${paths.length} img:${images.length} · 识别分区:${segRegions.length}` +
      (hasTrace ? ' · 含轨迹' : '') +
      (sampleTags.length ? ` [${sampleTags.join(', ')}]` : '')

    return {
      viewBox, vx, vy, vw, vh, aspectRatio,
      svgUrl, cleanSvgUrl, hasTrace,
      regions: segRegions,
      hitTest: segHitTest,
      dispose,
      summary
    }
  } catch (err) {
    return {
      viewBox: '0 0 100 100',
      vx: 0, vy: 0, vw: 100, vh: 100,
      aspectRatio: 1,
      hasTrace: false,
      regions: [],
      hitTest: () => null,
      dispose,
      summary: `解析异常 (${err instanceof Error ? err.message : 'CORS/网络受限'})`
    }
  }
}
