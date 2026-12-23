// Navigasi grid A* di atas lantai (bidang XZ three.js).
// - Sel kotak `cellSize` meter; sel diblok bila pusatnya ada di dalam penghalang
//   yang digelembungkan sebesar `agentRadius`.
// - 8 arah, diagonal hanya jika kedua sel tegak lurusnya bebas (tidak memotong sudut).
// - Jalur dihaluskan dengan cek garis pandang supercover (semua sel yang dilewati segmen).

export interface Vec2 { x: number; z: number }
export interface NavBox { minX: number; maxX: number; minZ: number; maxZ: number }
export interface NavInput {
  bounds: NavBox
  nav: { cellSize: number; agentRadius: number }
  obstacles: NavBox[]
}

const SQRT2 = Math.SQRT2

export class NavGrid {
  readonly cell: number
  readonly radius: number
  readonly originX: number
  readonly originZ: number
  readonly cols: number
  readonly rows: number
  readonly blocked: Uint8Array
  readonly boxes: NavBox[]
  /** larangan tambahan selama satu pencarian jalur (mis. ruang tim lain); null = tidak ada */
  private extra: Uint8Array | null = null
  private masks = new Map<string, Uint8Array>()

  constructor(input: NavInput) {
    this.cell = input.nav.cellSize
    this.radius = input.nav.agentRadius
    this.originX = input.bounds.minX
    this.originZ = input.bounds.minZ
    this.cols = Math.ceil((input.bounds.maxX - input.bounds.minX) / this.cell)
    this.rows = Math.ceil((input.bounds.maxZ - input.bounds.minZ) / this.cell)
    this.blocked = new Uint8Array(this.cols * this.rows)
    const r = this.radius
    this.boxes = input.obstacles.map((o) => ({ minX: o.minX - r, maxX: o.maxX + r, minZ: o.minZ - r, maxZ: o.maxZ + r }))
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const p = this.center(col, row)
        if (this.boxes.some((b) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ)) {
          this.blocked[row * this.cols + col] = 1
        }
      }
    }
  }

  cellOf(p: Vec2): [number, number] {
    return [Math.floor((p.x - this.originX) / this.cell), Math.floor((p.z - this.originZ) / this.cell)]
  }

  center(col: number, row: number): Vec2 {
    return { x: this.originX + (col + 0.5) * this.cell, z: this.originZ + (row + 0.5) * this.cell }
  }

  isBlocked(col: number, row: number): boolean {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return true
    const k = row * this.cols + col
    return this.blocked[k] === 1 || (this.extra !== null && this.extra[k] === 1)
  }

  private maskFor(rects: NavBox[]): Uint8Array {
    const key = rects.map((r) => `${r.minX},${r.maxX},${r.minZ},${r.maxZ}`).join('|')
    let m = this.masks.get(key)
    if (!m) {
      m = new Uint8Array(this.cols * this.rows)
      for (let row = 0; row < this.rows; row++)
        for (let col = 0; col < this.cols; col++) {
          const p = this.center(col, row)
          if (rects.some((r) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ)) m[row * this.cols + col] = 1
        }
      this.masks.set(key, m)
    }
    return m
  }

  isFree(p: Vec2): boolean {
    const [c, r] = this.cellOf(p)
    return !this.isBlocked(c, r)
  }

  /** Sel bebas terdekat (BFS) — dipakai bila titik awal/tujuan jatuh di sel terblok. */
  nearestFree(col: number, row: number): [number, number] | null {
    if (!this.isBlocked(col, row)) return [col, row]
    const seen = new Set<number>()
    const q: [number, number][] = [[col, row]]
    while (q.length) {
      const [c, r] = q.shift()!
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc
        const nr = r + dr
        if (nc < 0 || nr < 0 || nc >= this.cols || nr >= this.rows) continue
        const k = nr * this.cols + nc
        if (seen.has(k)) continue
        seen.add(k)
        if (!this.blocked[k]) return [nc, nr]
        q.push([nc, nr])
      }
    }
    return null
  }

  /** Semua sel yang dilalui segmen a→b (termasuk dua sel saat melewati tepat di sudut). */
  cellsOnSegment(a: Vec2, b: Vec2): [number, number][] {
    const out: [number, number][] = []
    const x0 = (a.x - this.originX) / this.cell
    const z0 = (a.z - this.originZ) / this.cell
    const x1 = (b.x - this.originX) / this.cell
    const z1 = (b.z - this.originZ) / this.cell
    let c = Math.floor(x0)
    let r = Math.floor(z0)
    const ce = Math.floor(x1)
    const re = Math.floor(z1)
    const dx = x1 - x0
    const dz = z1 - z0
    const sx = Math.sign(dx)
    const sz = Math.sign(dz)
    const tdx = sx !== 0 ? Math.abs(1 / dx) : Infinity
    const tdz = sz !== 0 ? Math.abs(1 / dz) : Infinity
    let tx = sx > 0 ? (c + 1 - x0) * tdx : sx < 0 ? (x0 - c) * tdx : Infinity
    let tz = sz > 0 ? (r + 1 - z0) * tdz : sz < 0 ? (z0 - r) * tdz : Infinity
    out.push([c, r])
    let remaining = Math.abs(ce - c) + Math.abs(re - r)
    while (remaining > 0) {
      const xDone = c === ce
      const zDone = r === re
      if (!xDone && !zDone && Math.abs(tx - tz) < 1e-9) {
        // lewat tepat di sudut: ikutkan kedua tetangga
        out.push([c + sx, r], [c, r + sz])
        c += sx
        r += sz
        tx += tdx
        tz += tdz
        remaining -= 2
      } else if (zDone || (!xDone && tx < tz)) {
        c += sx
        tx += tdx
        remaining--
      } else {
        r += sz
        tz += tdz
        remaining--
      }
      out.push([c, r])
    }
    return out
  }

  lineOfSight(a: Vec2, b: Vec2): boolean {
    if (!this.cellsOnSegment(a, b).every(([c, r]) => !this.isBlocked(c, r))) return false
    // Sel bebas belum tentu bebas sepenuhnya: kotak penghalang tidak sejajar grid. Cek juga
    // segmen terhadap kotak (yang sudah digelembungkan) secara tepat (uji slab).
    return !this.boxes.some((bx) => segmentHitsBox(a, b, bx))
  }

  /** Jalur dari `from` ke `to` (titik dunia), atau null bila tidak terjangkau.
   *  `avoid`: area yang tidak boleh dilewati (mis. ruang tim lain), kecuali area tempat titik awal/tujuan berada.
   *  Bila tujuan tidak terjangkau tanpa melewatinya, dicari ulang tanpa larangan. */
  findPath(from: Vec2, to: Vec2, avoid?: NavBox[]): Vec2[] | null {
    const inside = (p: Vec2, r: NavBox) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ
    const rects = (avoid ?? []).filter((r) => !inside(from, r) && !inside(to, r))
    if (rects.length) {
      this.extra = this.maskFor(rects)
      try {
        const p = this.findPathRaw(from, to)
        if (p) return p
      } finally {
        this.extra = null
      }
    }
    return this.findPathRaw(from, to)
  }

  private findPathRaw(from: Vec2, to: Vec2): Vec2[] | null {
    const s0 = this.cellOf(from)
    const g0 = this.cellOf(to)
    const s = this.nearestFree(s0[0], s0[1])
    const g = this.nearestFree(g0[0], g0[1])
    if (!s || !g) return null
    const startPt = this.isFree(from) ? from : this.center(s[0], s[1])
    const goalPt = this.isFree(to) ? to : this.center(g[0], g[1])
    const cells = this.astar(s, g)
    if (!cells) return null
    const raw: Vec2[] = [startPt, ...cells.slice(1, -1).map(([c, r]) => this.center(c, r)), goalPt]
    return this.smooth(raw)
  }

  private astar(s: [number, number], g: [number, number]): [number, number][] | null {
    const W = this.cols
    const N = this.cols * this.rows
    const gScore = new Float64Array(N).fill(Infinity)
    const came = new Int32Array(N).fill(-1)
    const closed = new Uint8Array(N)
    const start = s[1] * W + s[0]
    const goal = g[1] * W + g[0]
    const h = (k: number) => {
      const dx = Math.abs((k % W) - g[0])
      const dz = Math.abs(Math.floor(k / W) - g[1])
      return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz)
    }
    // heap biner sederhana [f, k]
    const heap: [number, number][] = []
    const push = (f: number, k: number) => {
      heap.push([f, k])
      let i = heap.length - 1
      while (i > 0) {
        const p = (i - 1) >> 1
        if (heap[p][0] <= heap[i][0]) break
        ;[heap[p], heap[i]] = [heap[i], heap[p]]
        i = p
      }
    }
    const pop = (): [number, number] => {
      const top = heap[0]
      const last = heap.pop()!
      if (heap.length) {
        heap[0] = last
        let i = 0
        for (;;) {
          const l = 2 * i + 1
          const r = l + 1
          let m = i
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r
          if (m === i) break
          ;[heap[m], heap[i]] = [heap[i], heap[m]]
          i = m
        }
      }
      return top
    }
    gScore[start] = 0
    push(h(start), start)
    const dirs: [number, number, number][] = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2],
    ]
    while (heap.length) {
      const [, k] = pop()
      if (closed[k]) continue
      if (k === goal) break
      closed[k] = 1
      const c = k % W
      const r = Math.floor(k / W)
      for (const [dc, dr, cost] of dirs) {
        const nc = c + dc
        const nr = r + dr
        if (this.isBlocked(nc, nr)) continue
        if (dc !== 0 && dr !== 0 && (this.isBlocked(c + dc, r) || this.isBlocked(c, r + dr))) continue
        const nk = nr * W + nc
        const ng = gScore[k] + cost
        if (ng < gScore[nk]) {
          gScore[nk] = ng
          came[nk] = k
          push(ng + h(nk), nk)
        }
      }
    }
    if (start !== goal && came[goal] === -1) return null
    const out: [number, number][] = []
    for (let k = goal; k !== -1; k = came[k]) {
      out.push([k % W, Math.floor(k / W)])
      if (k === start) break
    }
    return out.reverse()
  }

  private smooth(pts: Vec2[]): Vec2[] {
    if (pts.length <= 2) return pts
    const out: Vec2[] = [pts[0]]
    let i = 0
    while (i < pts.length - 1) {
      let j = pts.length - 1
      while (j > i + 1 && !this.lineOfSight(pts[i], pts[j])) j--
      out.push(pts[j])
      i = j
    }
    return out
  }
}

/** Apakah segmen a→b memotong bagian dalam kotak (uji slab Liang–Barsky). */
function segmentHitsBox(a: Vec2, b: Vec2, bx: NavBox): boolean {
  const dx = b.x - a.x
  const dz = b.z - a.z
  let t0 = 0
  let t1 = 1
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q > 0
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
    return true
  }
  const eps = 1e-6
  if (!clip(-dx, a.x - (bx.minX + eps))) return false
  if (!clip(dx, bx.maxX - eps - a.x)) return false
  if (!clip(-dz, a.z - (bx.minZ + eps))) return false
  if (!clip(dz, bx.maxZ - eps - a.z)) return false
  return t1 - t0 > 1e-9
}
