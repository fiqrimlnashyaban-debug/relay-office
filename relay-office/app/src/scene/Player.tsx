// Mode "Walk in": berjalan di dalam office dengan WASD + mouse, orang pertama / ketiga (V).
// Tabrakan: lingkaran pemain vs kotak penghalang dari office_layout.json (tanpa koordinat di kode).
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { clipsFor, armTuck } from './clips.ts'
import type { OfficeConfig } from '../core/config.ts'
import type { OfficeLayout } from '../world/layout.ts'
import { useOffice } from '../core/store.ts'
import { isTyping } from '../core/typing.ts'
import { positions, player } from '../world/positions.ts'

// ukuran pemain mengikuti karakter semi-chibi (~1,72 m)
const RADIUS = 0.3
const EYE = 1.5
const GRAVITY = 14
const JUMP = 4.2
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export interface WalkState { thirdPerson: boolean; locked: boolean }

/** Titik mulai: slot ber-kind "spawn" pertama di layout. */
export function spawnPoint(layout: OfficeLayout) {
  const s = layout.slots.find((x) => x.kind === 'spawn') ?? layout.slots[0]
  return { x: s.position[0], z: s.position[2], yaw: s.yaw }
}

function blocked(layout: OfficeLayout, x: number, z: number) {
  for (const o of layout.obstacles) {
    const cx = Math.max(o.minX, Math.min(x, o.maxX))
    const cz = Math.max(o.minZ, Math.min(z, o.maxZ))
    if ((x - cx) ** 2 + (z - cz) ** 2 < RADIUS * RADIUS) return true
  }
  const b = layout.bounds
  return x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ
}

export function Player({ cfg, layout }: { cfg: OfficeConfig; layout: OfficeLayout }) {
  const { camera, gl, size } = useThree()
  const cam = camera as THREE.PerspectiveCamera
  const start = useMemo(() => spawnPoint(layout), [layout])
  const st = useRef({ x: start.x, z: start.z, y: 0, vy: 0, yaw: start.yaw + Math.PI, pitch: -0.05, moving: false, run: false, bodyYaw: start.yaw })
  const keys = useRef<Record<string, boolean>>({})
  const third = useOffice((s) => s.walkThird)
  const setThird = useOffice((s) => s.setWalkThird)
  const setLocked = useOffice((s) => s.setWalkLocked)
  const thirdRef = useRef(third)
  thirdRef.current = third
  const focus = useOffice((s) => s.focus)

  // tab ruangan di mode jalan = pindah (teleport) ke titik kosong terdekat dari tengah ruangan
  useEffect(() => {
    const room = focus ? layout.rooms.find((r) => r.id === focus) : null
    if (!room) return
    const cx = (room.minX + room.maxX) / 2
    const cz = room.maxZ - Math.min(2.6, (room.maxZ - room.minZ) / 3)
    for (let ring = 0; ring < 40; ring++) {
      for (let k = 0; k < Math.max(1, ring * 8); k++) {
        const a = (k / Math.max(1, ring * 8)) * Math.PI * 2
        const x = cx + Math.cos(a) * ring * 0.25
        const z = cz + Math.sin(a) * ring * 0.25
        // butuh ruang pandang: 1,2 m ke depan (arah -Z) juga kosong
        const clear = [0, 0.4, 0.8, 1.2].every((d) => !blocked(layout, x, z - d))
        if (x > room.minX && x < room.maxX && z > room.minZ && z < room.maxZ && clear) {
          Object.assign(st.current, { x, z, yaw: 0, pitch: -0.08, bodyYaw: Math.PI })
          return
        }
      }
    }
  }, [focus, layout])

  // kamera lebar untuk mode jalan, dikembalikan saat keluar. Layar tegak (HP, video 9:16): sudut pandang vertikal
  // diperbesar supaya sudut mendatar tetap >= 62 derajat (tanpa ini pandangan terasa sangat "zoom").
  useEffect(() => {
    const old = cam.fov
    const aspect = size.width / Math.max(1, size.height)
    const minH = THREE.MathUtils.degToRad(62)
    const v = 2 * Math.atan(Math.tan(minH / 2) / aspect)
    cam.fov = Math.max(68, THREE.MathUtils.radToDeg(v))
    cam.updateProjectionMatrix()
    return () => {
      cam.fov = old
      cam.updateProjectionMatrix()
    }
  }, [cam, size.width, size.height])

  useEffect(() => {
    const el = gl.domElement
    let dragging = false
    const look = (dx: number, dy: number) => {
      st.current.yaw -= dx * 0.0025
      st.current.pitch = Math.max(-1.2, Math.min(1.1, st.current.pitch - dy * 0.0022))
    }
    const onDown = () => {
      dragging = true
      if (document.pointerLockElement !== el) {
        // bisa ditolak (mis. di dalam iframe/panel); seret mouse tetap berfungsi
        try {
          const r = el.requestPointerLock?.() as unknown as Promise<void> | undefined
          r?.catch?.(() => {})
        } catch {
          /* abaikan */
        }
      }
    }
    const onUp = () => (dragging = false)
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement === el || dragging) look(e.movementX, e.movementY)
    }
    const onLock = () => setLocked(document.pointerLockElement === el)
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      // saat mengetik (chat, form): tombol dilepas tetap dicatat supaya karakter berhenti, tombol ditekan diabaikan
      if (down && isTyping(e)) return
      keys.current[e.code] = down
      if (down && e.code === 'KeyV') setThird(!thirdRef.current)
      // E: buka layar agent terdekat; Esc menutupnya
      if (down && e.code === 'KeyE') {
        const st = useOffice.getState()
        if (st.terminal) st.setTerminal(null)
        else if (st.near) {
          st.setTerminal(st.near)
          if (document.pointerLockElement === el) document.exitPointerLock()
        }
      }
      if (down && e.code === 'Escape' && useOffice.getState().terminal) useOffice.getState().setTerminal(null)
      if (down && e.code === 'Space' && st.current.y <= 0.001) st.current.vy = JUMP
      if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault()
    }
    const kd = onKey(true)
    const ku = onKey(false)
    el.addEventListener('mousedown', onDown)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('mousemove', onMove)
    document.addEventListener('pointerlockchange', onLock)
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    return () => {
      el.removeEventListener('mousedown', onDown)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('mousemove', onMove)
      document.removeEventListener('pointerlockchange', onLock)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      if (document.pointerLockElement === el) document.exitPointerLock()
      setLocked(false)
      player.active = false
      useOffice.getState().setNear(null)
    }
  }, [gl, setThird, setLocked])

  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    const s = st.current
    const k = keys.current
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0)
    const r = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0)
    s.run = !!(k.ShiftLeft || k.ShiftRight)
    const speed = (s.run ? cfg.player?.runSpeed ?? 3.0 : cfg.player?.walkSpeed ?? 1.5) * dt
    // arah pandang kamera: yaw=0 menghadap -Z
    const fx = -Math.sin(s.yaw)
    const fz = -Math.cos(s.yaw)
    // kanan = (-fz, fx)
    let mx = fx * f - fz * r
    let mz = fz * f + fx * r
    const len = Math.hypot(mx, mz)
    s.moving = len > 0
    if (len > 0) {
      mx = (mx / len) * speed
      mz = (mz / len) * speed
      if (!blocked(layout, s.x + mx, s.z)) s.x += mx
      if (!blocked(layout, s.x, s.z + mz)) s.z += mz
      const want = Math.atan2(mx, mz)
      s.bodyYaw += wrap(want - s.bodyYaw) * Math.min(1, 12 * dt)
    }
    s.vy -= GRAVITY * dt
    s.y = Math.max(0, s.y + s.vy * dt)
    if (s.y === 0) s.vy = 0

    // posisi pemain untuk sapaan agent + agent terdekat untuk tombol E
    player.x = s.x
    player.z = s.z
    player.active = true
    let near: string | null = null
    let best = 2.3
    for (const [id, p] of positions) {
      if (p.npc) continue
      const d = Math.hypot(p.x - s.x, p.z - s.z)
      if (d < best) {
        best = d
        near = id
      }
    }
    if (useOffice.getState().near !== near) useOffice.getState().setNear(near)

    if (thirdRef.current) {
      // kamera mundur maksimal 3 m, tapi berhenti sebelum menembus dinding/benda (kotak penghalang)
      let dist = 3.0
      for (let d = 0.4; d <= 3.0; d += 0.1) {
        const px = s.x - fx * d
        const pz = s.z - fz * d
        if (layout.obstacles.some((o) => o.height > 1.0 && px > o.minX - 0.12 && px < o.maxX + 0.12 && pz > o.minZ - 0.12 && pz < o.maxZ + 0.12)) {
          dist = Math.max(0.4, d - 0.15)
          break
        }
      }
      const cp = Math.cos(s.pitch)
      tmp.set(s.x - fx * dist * cp, s.y + 1.85 - Math.sin(s.pitch) * dist, s.z - fz * dist * cp)
      tmp.y = Math.max(0.4, Math.min(2.6, tmp.y))
      cam.position.copy(tmp)
      cam.lookAt(s.x, s.y + 1.35, s.z)
    } else {
      cam.position.set(s.x, s.y + EYE, s.z)
      cam.rotation.set(s.pitch, s.yaw, 0, 'YXZ')
    }
  })

  return cfg.player?.character ? <Avatar cfg={cfg} state={st} visible={third} /> : null
}

function Avatar({ cfg, state, visible }: { cfg: OfficeConfig; state: React.RefObject<{ x: number; z: number; y: number; moving: boolean; run: boolean; bodyYaw: number }>; visible: boolean }) {
  const char = useGLTF(`${cfg.characters}/${cfg.player!.character}.glb`)
  const anims = useGLTF(cfg.anims)
  const model = useMemo(() => {
    const m = cloneSkinned(char.scene)
    m.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.frustumCulled = false
      }
      if (o.userData?.hide_when) o.visible = String(o.userData.hide_when).split(',').includes('walk') ? false : true
    })
    return m
  }, [char.scene])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const clips = useMemo(() => clipsFor(anims.animations, anims.scene, model), [anims.animations, anims.scene, model])
  const tuck = useMemo(() => armTuck(model), [model])
  const cur = useRef('')
  const group = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    const s = state.current
    const g = group.current
    if (!s || !g) return
    const want = s.moving ? cfg.locomotion.walk : cfg.locomotion.idle
    if (cur.current !== want) {
      const clip = clips.find((c) => c.name === want)
      if (clip) {
        const next = mixer.clipAction(clip)
        next.reset().fadeIn(0.2).play()
        const prev = clips.find((c) => c.name === cur.current)
        if (prev) mixer.clipAction(prev).fadeOut(0.2)
      }
      cur.current = want
    }
    mixer.timeScale = s.moving && s.run ? 1.7 : 1
    g.position.set(s.x, s.y, s.z)
    g.rotation.y = s.bodyYaw
    mixer.update(Math.min(dt, 0.1))
    tuck?.()
  })
  return (
    <group ref={group} visible={visible}>
      <primitive object={model} />
    </group>
  )
}
