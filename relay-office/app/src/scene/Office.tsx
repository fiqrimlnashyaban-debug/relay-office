import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { useOffice } from '../core/store.ts'
import type { OfficeConfig } from '../core/config.ts'
import { applyWind, windTime } from './wind.ts'

// ------------------------------------------------------------------ layar animasi
// Layar (node SCREEN_*) diberi tekstur kanvas yang bergerak. Nanti bisa diganti isi live agent.
const THEMES = [
  { bg: '#0f1b2d', fg: ['#7fd1ff', '#c3e88d', '#ffcb6b', '#f78c6c', '#c792ea'] },
  { bg: '#1a1626', fg: ['#ff79c6', '#8be9fd', '#50fa7b', '#f1fa8c', '#bd93f9'] },
  { bg: '#102420', fg: ['#9ae6b4', '#68d391', '#f6e05e', '#63b3ed', '#e2e8f0'] },
]

function rng(seed: number) {
  let s = seed * 9301 + 49297
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280)
}

function canvasTex(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return { canvas, ctx: canvas.getContext('2d')!, tex }
}

function codeScreen(theme: (typeof THEMES)[number], seed: number) {
  const W = 256, H = 160
  const { ctx, tex } = canvasTex(W, H)
  const rand = rng(seed)
  const lines = Array.from({ length: 40 }, () => ({
    indent: Math.floor(rand() * 4),
    segs: Array.from({ length: 1 + Math.floor(rand() * 4) }, () => ({ w: 12 + rand() * 46, c: Math.floor(rand() * 5) })),
  }))
  let offset = 0
  const draw = (dt: number) => {
    offset += dt * 9
    ctx.fillStyle = theme.bg
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(255,255,255,0.06)'
    ctx.fillRect(0, 0, W, 14)
    const lh = 10
    const first = Math.floor(offset / lh)
    for (let i = 0; i < 16; i++) {
      const ln = lines[(first + i) % lines.length]
      let x = 10 + ln.indent * 12
      const y = 20 + i * lh - (offset % lh)
      for (const s of ln.segs) {
        ctx.fillStyle = theme.fg[s.c]
        ctx.globalAlpha = 0.9
        ctx.fillRect(x, y, s.w, 4)
        x += s.w + 6
      }
    }
    ctx.globalAlpha = 1
    if (Math.floor(offset / 6) % 2 === 0) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(10, H - 14, 6, 8)
    }
    tex.needsUpdate = true
  }
  draw(0)
  return { tex, draw }
}

/** Layar arcade: "invaders" warna-warni yang bergeser + skor berkedip. */
function arcadeScreen(seed: number) {
  const W = 128, H = 104
  const { ctx, tex } = canvasTex(W, H)
  const rand = rng(seed + 10)
  const cols = ['#ff4fa3', '#3fe0f0', '#ffe45c', '#7cff6b']
  const ship = { x: 60 }
  let t = rand() * 10
  const draw = (dt: number) => {
    t += dt
    ctx.fillStyle = '#05060f'
    ctx.fillRect(0, 0, W, H)
    const dx = Math.sin(t * 0.8) * 10
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 7; c++) {
        ctx.fillStyle = cols[(r + seed) % cols.length]
        const x = 14 + c * 14 + dx
        const y = 12 + r * 11 + ((t * 2) % 10)
        ctx.fillRect(x, y, 8, 6)
        if (Math.floor(t * 3) % 2) ctx.fillRect(x - 1, y + 6, 2, 2), ctx.fillRect(x + 7, y + 6, 2, 2)
      }
    }
    ship.x = 60 + Math.sin(t * 1.7) * 40
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(ship.x, H - 14, 12, 5)
    ctx.fillRect(ship.x + 5, H - 17, 2, 3)
    ctx.fillStyle = '#ffe45c'
    ctx.fillRect(ship.x + 5, H - 30 - ((t * 60) % 50), 2, 6)
    if (Math.floor(t * 2) % 2) {
      ctx.fillStyle = '#ff4fa3'
      ctx.fillRect(4, 3, 30, 4)
    }
    tex.needsUpdate = true
  }
  draw(0)
  return { tex, draw }
}

// ------------------------------------------------------------------ air & kaustik
function waterNormals(size = 128) {
  // peta tinggi dari jumlah gelombang sinus berfrekuensi bulat -> bisa diulang tanpa sambungan
  const waves = [[1, 2, 0.3], [3, 1, 1.2], [2, 5, 2.1], [6, 3, 0.7], [5, 7, 2.9], [9, 4, 1.7]]
  const h = new Float32Array(size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0
      for (const [kx, ky, ph] of waves) v += Math.sin(((kx * x + ky * y) / size) * Math.PI * 2 + ph) / (kx + ky)
      h[y * size + x] = v
    }
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)]
      const d = h[((y - 1 + size) % size) * size + x], u = h[((y + 1) % size) * size + x]
      const n = new THREE.Vector3((l - r) * 6, (d - u) * 6, 1).normalize()
      const i = (y * size + x) * 4
      data[i] = (n.x * 0.5 + 0.5) * 255
      data[i + 1] = (n.y * 0.5 + 0.5) * 255
      data[i + 2] = (n.z * 0.5 + 0.5) * 255
      data[i + 3] = 255
    }
  const tex = new THREE.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

function causticTex(size = 256) {
  const { ctx, tex } = canvasTex(size, size)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  const rand = rng(77)
  ctx.lineWidth = 2.2
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'
  ctx.filter = 'blur(1.2px)'
  for (let i = 0; i < 70; i++) {
    const cx = rand() * size, cy = rand() * size, r = 8 + rand() * 18
    for (const ox of [-size, 0, size])
      for (const oy of [-size, 0, size]) {
        ctx.beginPath()
        for (let k = 0; k <= 7; k++) {
          const a = (k / 7) * Math.PI * 2
          const rr = r * (0.75 + 0.5 * Math.sin(a * 3 + i))
          const px = cx + ox + Math.cos(a) * rr, py = cy + oy + Math.sin(a) * rr
          if (k) ctx.lineTo(px, py)
          else ctx.moveTo(px, py)
        }
        ctx.stroke()
      }
  }
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

// kecerahan plafon per waktu (plafon tidak dihitung cahaya: lampu ruangan tepat di bawahnya membuat bercak silau)
const CEILING_TONE: Record<string, number> = { day: 0.9, sunset: 0.72, night: 0.5 }

export function Office({ url, time = 'day', wind }: { url: string; time?: string; wind?: OfficeConfig['wind'] }) {
  // decoder Draco disajikan lokal (public/draco) supaya tidak bergantung CDN
  const { scene } = useGLTF(url, `${import.meta.env.BASE_URL}draco/`)
  const mode = useOffice((s) => s.mode)
  const fx = useMemo(() => {
    const code = THEMES.map((t, i) => codeScreen(t, i + 1))
    const arcade = [0, 1, 2, 3].map((i) => arcadeScreen(i))
    const normals = waterNormals()
    const normals2 = normals.clone()
    normals2.needsUpdate = true
    const caustic = causticTex()
    const water = new THREE.MeshStandardMaterial({
      color: '#2bb3d6', transparent: true, opacity: 0.72, roughness: 0.06, metalness: 0.05,
      normalMap: normals, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.4, depthWrite: false,
    })
    normals.repeat.set(3, 1.4)
    const spa = new THREE.MeshStandardMaterial({
      color: '#7fe3f0', transparent: true, opacity: 0.8, roughness: 0.1, normalMap: normals2,
      normalScale: new THREE.Vector2(1.1, 1.1), emissive: '#3fd8f0', emissiveIntensity: 0.25, depthWrite: false,
    })
    normals2.repeat.set(1.2, 1.2)
    caustic.repeat.set(2.5, 1.1)
    return { code, arcade, water, spa, normals, normals2, caustic }
  }, [])

  const ceilingMats = useMemo(() => [] as THREE.MeshBasicMaterial[], [])
  const ceilings = useMemo(() => {
    const list: THREE.Object3D[] = []
    let k = 0
    let a = 0
    scene.traverse((o) => {
      if (o.userData?.ceiling) list.push(o)
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      const transparent = mats.some((x) => x.transparent)
      const flat = o.name.startsWith('FLOOR_') || o.name === 'GROUND' || o.name.includes('rug') || o.name.startsWith('path_')
      m.castShadow = !flat && !transparent && !o.userData?.ceiling
      m.receiveShadow = !o.userData?.ceiling
      if (o.userData?.ceiling && o.name.startsWith('CEILING_') && !o.name.includes('_light_')) {
        // plafon tanpa perhitungan cahaya: warna tetap (diatur per waktu), tanpa bercak silau dari lampu ruangan
        const src = m.material as THREE.MeshStandardMaterial
        const mat = new THREE.MeshBasicMaterial({ map: src.map ?? null, color: src.color.clone() })
        mat.userData.base = src.color.clone()
        ceilingMats.push(mat)
        m.material = mat
      }
      for (const mat of mats) if (mat.transparent) mat.depthWrite = false
      if (o.name.startsWith('SCREEN_')) {
        const s = o.name.includes('arcade') ? fx.arcade[a++ % fx.arcade.length] : fx.code[k++ % fx.code.length]
        m.material = new THREE.MeshBasicMaterial({ map: s.tex, toneMapped: false })
        m.castShadow = false
      } else if (o.name === 'pool_water') {
        m.material = fx.water
      } else if (o.name === 'jacuzzi_water') {
        m.material = fx.spa
      } else if (o.name === 'pool_basin') {
        const base = m.material as THREE.MeshStandardMaterial
        const mat = base.clone()
        mat.emissive = new THREE.Color('#a8f0ff')
        mat.emissiveMap = fx.caustic
        mat.emissiveIntensity = 0.55
        m.material = mat
      }
    })
    return list
  }, [scene, fx, ceilingMats])

  useEffect(() => {
    applyWind(scene, wind?.materials, wind?.direction)
  }, [scene, wind])

  useEffect(() => {
    const k = CEILING_TONE[time] ?? 0.85
    for (const m of ceilingMats) m.color.copy(m.userData.base as THREE.Color).multiplyScalar(k)
  }, [ceilingMats, ceilings, time])

  // langit-langit hanya tampil saat berjalan di dalam (mode Walk in)
  useEffect(() => {
    for (const o of ceilings) o.visible = mode === 'walk'
  }, [ceilings, mode])

  useFrame((state, dt) => {
    const d = Math.min(dt, 0.1)
    for (const s of fx.code) s.draw(d)
    for (const s of fx.arcade) s.draw(d)
    const t = state.clock.elapsedTime
    windTime.value = t
    fx.normals.offset.set(t * 0.02, t * 0.013)
    fx.normals2.offset.set(t * 0.09, -t * 0.07)
    fx.caustic.offset.set(Math.sin(t * 0.3) * 0.08 + t * 0.01, Math.cos(t * 0.25) * 0.08)
  })

  return <primitive object={scene} />
}
