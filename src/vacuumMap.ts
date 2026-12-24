export interface ParsedRoomShape {
  id: string
  tag: 'polygon' | 'path'
  points?: string
  d?: string
  transform?: string
  cx: number
  cy: number
}

export interface ParsedVacuumMap {
  viewBox: string
  shapes: Record<string, ParsedRoomShape>
  summary: string
}

type Matrix = [number, number, number, number, number, number]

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

function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function parseTransform(raw: string | null): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0]
  if (!raw) return m
  const re = /(translate|scale|rotate|matrix)\s*\(([^)]+)\)/gi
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
  let m: Matrix = [1, 0, 0, 1, 0, 0]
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

function parsePointsAttr(points: string): [number, number][] {
  const nums = points.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite)
  const pts: [number, number][] = []
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i]!, nums[i + 1]!])
  }
  return pts
}

function parsePathPoints(d: string): [number, number][] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g)
  if (!tokens) return []
  const pts: [number, number][] = []
  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  const num = () => Number(tokens[i++])

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i]!)) {
      cmd = tokens[i++]!
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx
        cy = sy
      }
      continue
    }
    switch (cmd) {
      case 'M':
        cx = num(); cy = num(); sx = cx; sy = cy; pts.push([cx, cy]); cmd = 'L'; break
      case 'm':
        cx += num(); cy += num(); sx = cx; sy = cy; pts.push([cx, cy]); cmd = 'l'; break
      case 'L':
        cx = num(); cy = num(); pts.push([cx, cy]); break
      case 'l':
        cx += num(); cy += num(); pts.push([cx, cy]); break
      case 'H':
        cx = num(); pts.push([cx, cy]); break
      case 'h':
        cx += num(); pts.push([cx, cy]); break
      case 'V':
        cy = num(); pts.push([cx, cy]); break
      case 'v':
        cy += num(); pts.push([cx, cy]); break
      case 'C':
        i += 4; cx = num(); cy = num(); pts.push([cx, cy]); break
      case 'c':
        i += 4; cx += num(); cy += num(); pts.push([cx, cy]); break
      case 'S':
      case 'Q':
        i += 2; cx = num(); cy = num(); pts.push([cx, cy]); break
      case 's':
      case 'q':
        i += 2; cx += num(); cy += num(); pts.push([cx, cy]); break
      case 'T':
        cx = num(); cy = num(); pts.push([cx, cy]); break
      case 't':
        cx += num(); cy += num(); pts.push([cx, cy]); break
      case 'A':
        i += 5; cx = num(); cy = num(); pts.push([cx, cy]); break
      case 'a':
        i += 5; cx += num(); cy += num(); pts.push([cx, cy]); break
      default:
        i++
    }
  }
  return pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
}

function polygonCenter(pts: [number, number][]): [number, number] | null {
  if (!pts.length) return null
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
  if (Math.abs(area) > 1e-3) {
    const px = cx / (3 * area)
    const py = cy / (3 * area)
    if (px >= minX && px <= maxX && py >= minY && py <= maxY) return [px, py]
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2]
}

function matchRoomId(el: Element, knownIds: Set<string>): string | null {
  const candidates: string[] = []
  const attrs = ['data-room-id', 'data-segment-id', 'data-subset-id', 'data-id', 'id', 'class']
  for (const node of [el, el.parentElement]) {
    if (!node || node.tagName.toLowerCase() === 'svg') continue
    for (const a of attrs) {
      const val = node.getAttribute(a)
      if (val) candidates.push(val)
    }
  }
  for (const raw of candidates) {
    const tokens = raw.trim().split(/\s+/)
    for (const tok of tokens) {
      if (knownIds.has(tok)) return tok
      const m = tok.match(/(?:^|[-_])(?:room|segment|subset|area|r|s)[-_]?(\d+)$/i)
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

export async function parseVacuumSvgMap(signedUrl: string, roomIds: string[]): Promise<ParsedVacuumMap | null> {
  try {
    const res = await fetch(signedUrl, {mode: 'cors', credentials: 'omit'})
    if (!res.ok) return null
    const ct = res.headers.get('content-type') || ''
    const text = await res.text()
    if (!ct.includes('svg') && !text.includes('<svg')) {
      return {
        viewBox: '',
        shapes: {},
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
    const viewBox = vw > 0 && vh > 0 ? `${vx} ${vy} ${vw} ${vh}` : (vbRaw || '')

    const polygons = Array.from(svg.querySelectorAll('polygon')).filter(el => !insideDefs(el))
    const paths = Array.from(svg.querySelectorAll('path')).filter(el => !insideDefs(el))
    const images = Array.from(svg.querySelectorAll('image')).filter(el => !insideDefs(el))
    const knownIds = new Set(roomIds)
    const shapes: Record<string, ParsedRoomShape> = {}
    const sampleTags: string[] = []

    const inspectEl = (el: Element, tag: 'polygon' | 'path') => {
      if (sampleTags.length < 6) {
        const id = el.getAttribute('id')
        const cls = el.getAttribute('class')
        const pid = el.parentElement?.getAttribute('id')
        const pcls = el.parentElement?.getAttribute('class')
        const desc = [tag, id && `#${id}`, cls && `.${cls}`, pid && `p#${pid}`, pcls && `p.${pcls}`].filter(Boolean).join('')
        if (desc && !sampleTags.includes(desc)) sampleTags.push(desc)
      }
      const rid = matchRoomId(el, knownIds)
      if (!rid || shapes[rid] || vw <= 0 || vh <= 0) return
      const {matrix, attr} = accumulatedTransform(el, svg)
      const rawPts = tag === 'polygon'
        ? parsePointsAttr(el.getAttribute('points') || '')
        : parsePathPoints(el.getAttribute('d') || '')
      if (rawPts.length < 3) return
      const worldPts = rawPts.map(([x, y]) => applyMatrix(matrix, x, y))
      const center = polygonCenter(worldPts)
      if (!center) return
      const cx = Math.max(6, Math.min(94, ((center[0] - vx) / vw) * 100))
      const cy = Math.max(8, Math.min(92, ((center[1] - vy) / vh) * 100))
      shapes[rid] = {
        id: rid,
        tag,
        points: tag === 'polygon' ? (el.getAttribute('points') || '') : undefined,
        d: tag === 'path' ? (el.getAttribute('d') || '') : undefined,
        transform: attr || undefined,
        cx,
        cy
      }
    }

    for (const el of polygons) inspectEl(el, 'polygon')
    for (const el of paths) inspectEl(el, 'path')

    const matched = Object.keys(shapes).length
    const summary = `SVG(${viewBox || 'no-vb'}) poly:${polygons.length} path:${paths.length} img:${images.length} · 自动匹配:${matched}/${roomIds.length}` +
      (sampleTags.length ? ` [${sampleTags.join(', ')}]` : '')
    return {viewBox, shapes, summary}
  } catch {
    return null
  }
}
