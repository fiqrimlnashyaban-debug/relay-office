// Kamera overview + preset per ruangan (dari daftar ruangan di layout). Transisi halus,
// lalu kendali kembali ke OrbitControls.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { OrbitControls as OrbitImpl } from 'three-stdlib'
import type { OfficeLayout, Bounds2 } from '../world/layout.ts'
import { useOffice } from '../core/store.ts'
import { positions } from '../world/positions.ts'

export function roomsBounds(layout: OfficeLayout): Bounds2 {
  const r = layout.rooms
  return {
    minX: Math.min(...r.map((x) => x.minX)), maxX: Math.max(...r.map((x) => x.maxX)),
    minZ: Math.min(...r.map((x) => x.minZ)), maxZ: Math.max(...r.map((x) => x.maxZ)),
  }
}

export const OVERVIEW_FOV = 35

function viewFor(b: Bounds2, overview: boolean, cam: THREE.PerspectiveCamera) {
  const cx = (b.minX + b.maxX) / 2
  const cz = (b.minZ + b.maxZ) / 2
  const elev = THREE.MathUtils.degToRad(overview ? 52 : 58)
  const vf = THREE.MathUtils.degToRad(OVERVIEW_FOV) / 2
  const hf = Math.atan(Math.tan(vf) * cam.aspect)
  const halfW = (b.maxX - b.minX) / 2 + (overview ? 0.6 : 0.4)
  const halfD = ((b.maxZ - b.minZ) / 2) * Math.sin(elev) + 0.8
  const dist = Math.max(halfW / Math.tan(hf), halfD / Math.tan(vf), overview ? 6 : 4.5) * (overview ? 1.14 : 1.08)
  const target = new THREE.Vector3(cx, 0.3, cz)
  const pos = target.clone().add(new THREE.Vector3(0, Math.sin(elev), Math.cos(elev)).multiplyScalar(dist))
  return { target, pos }
}

export function CameraRig({ layout }: { layout: OfficeLayout }) {
  const focus = useOffice((s) => s.focus)
  const cinema = useOffice((s) => s.cinema)
  const controls = useRef<OrbitImpl>(null)
  const { camera, size } = useThree()
  const cam = camera as THREE.PerspectiveCamera
  const anim = useRef<{ t: number; from: { p: THREE.Vector3; t: THREE.Vector3 }; to: { pos: THREE.Vector3; target: THREE.Vector3 } } | null>(null)
  const overview = useMemo(() => viewFor(roomsBounds(layout), true, cam), [layout, cam, size.width, size.height])

  useEffect(() => {
    cam.fov = OVERVIEW_FOV
    cam.updateProjectionMatrix()
    camera.position.copy(overview.pos)
    controls.current?.target.copy(overview.target)
  }, [camera, cam, overview])

  // untuk pemeriksaan/rekaman dari console browser (mis. gerak kamera terskrip)
  useEffect(() => {
    ;(globalThis as unknown as { __officeCam: unknown }).__officeCam = { camera, get controls() { return controls.current } }
  }, [camera])

  useEffect(() => {
    if (cinema) return
    const room = focus ? layout.rooms.find((r) => r.id === focus) : null
    const to = room ? viewFor(room, false, cam) : overview
    anim.current = { t: 0, from: { p: camera.position.clone(), t: controls.current?.target.clone() ?? to.target.clone() }, to }
  }, [focus, layout, overview, camera, cinema])

  // kamera sinema (C): melayang mengitari agent yang paling sibuk, ganti sasaran tiap ~9 detik
  const cine = useRef({ id: '', t: 0, ang: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() })
  useFrame((_, dt) => {
    const c = controls.current
    const st = useOffice.getState()
    if (st.cinema && c) {
      const k = cine.current
      k.t -= dt
      if (k.t <= 0 || !positions.has(k.id)) {
        const live = st.live?.agents ?? {}
        const busy = [...positions.entries()].filter(([id, p]) => !p.npc && ['working', 'thinking', 'error'].includes(live[id]?.status ?? ''))
          .sort((x, y) => (live[y[0]]?.updatedAt ?? 0) - (live[x[0]]?.updatedAt ?? 0))
        const pool = busy.length ? busy : [...positions.entries()].filter(([, p]) => !p.npc)
        const pick = busy.length ? pool[Math.floor(Math.random() * Math.min(3, pool.length))] : pool[Math.floor(Math.random() * pool.length)]
        if (pick) k.id = pick[0]
        k.t = 9
        k.ang = Math.random() * Math.PI * 2
      }
      const p = positions.get(k.id)
      if (p) {
        k.ang += dt * 0.12
        k.look.set(p.x, 1.1, p.z)
        k.pos.set(p.x + Math.sin(k.ang) * 6, 4.2, p.z + Math.cos(k.ang) * 6)
        camera.position.lerp(k.pos, Math.min(1, dt * 1.2))
        c.target.lerp(k.look, Math.min(1, dt * 1.8))
        c.update()
      }
      anim.current = null
      return
    }
    const a = anim.current
    if (!a || !c) return
    a.t = Math.min(1, a.t + dt / 1.1)
    const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2
    camera.position.lerpVectors(a.from.p, a.to.pos, e)
    c.target.lerpVectors(a.from.t, a.to.target, e)
    c.update()
    if (a.t >= 1) anim.current = null
  })

  return <OrbitControls ref={controls} enableDamping maxPolarAngle={Math.PI * 0.45} minDistance={2} maxDistance={110} />
}
