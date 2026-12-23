// Satu karakter: memuat GLB karakter + anims.glb (klip dibagi semua karakter lewat nama tulang, lihat clips.ts),
// berjalan di grid A* menuju slot, lalu memutar pose slot. Bila data live menyatakan agent sedang bekerja,
// ia ke mejanya; bila error parah (panik) ia ke tempat santai dengan alarm merah. Label = DOM biasa.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { AgentConfig, OfficeConfig } from '../core/config.ts'
import type { OfficeLayout, Slot } from '../world/layout.ts'
import { slotById } from '../world/layout.ts'
import type { NavGrid, Vec2 } from '../world/nav.ts'
import { useOffice } from '../core/store.ts'
import { activityText } from '../core/activity.ts'
import { sevAtLeast, type AgentLive } from '../live/reducer.ts'
import { positions, player } from '../world/positions.ts'
import { labelLayer } from './labels.ts'
import { clipsFor, armTuck, handReach } from './clips.ts'

type Mode = 'walk' | 'slideIn' | 'dwell' | 'slideOut'
type Override = 'desk' | 'panic' | null
interface Brain {
  mode: Mode
  pos: Vec2
  yaw: number
  targetYaw: number
  path: Vec2[]
  seg: number
  step: number
  slot: Slot
  t: number
  anim: string
  offsetY: number
  offsetTarget: number
  dwell: number
  recent: string[]
  override: Override
  pending: Slot | null // tujuan paksa setelah berdiri dari kursi
}

const SLIDE_TIME = 0.6
// satu slot hanya untuk satu karakter: slot id -> id karakter yang sedang menuju/memakainya
const claims = new Map<string, string>()
const release = (who: string) => {
  for (const [k, v] of claims) if (v === who) claims.delete(k)
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const v2 = (p: number[]): Vec2 => ({ x: p[0], z: p[2] })
const SEV_COLOR: Record<string, string> = { minor: '#eab308', moderate: '#f97316', major: '#dc2626', critical: '#7f1d1d' }
const GREET = ['Halo bro!', 'Hai bos 👋', 'Siap, bro!', 'Pagi bro!', 'Semangat bro!']

export function Agent(props: { agent: AgentConfig; cfg: OfficeConfig; layout: OfficeLayout; grid: NavGrid; npc?: boolean }) {
  const { agent, cfg, layout, grid, npc } = props
  const loco = cfg.locomotion
  const char = useGLTF(`${cfg.characters}/${agent.character}.glb`)
  const anims = useGLTF(cfg.anims)
  const setAgent = useOffice((s) => s.setAgent)

  const model = useMemo(() => {
    const m = cloneSkinned(char.scene)
    m.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.frustumCulled = false
      }
    })
    return m
  }, [char.scene])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const tuck = useMemo(() => armTuck(model), [model])
  const reach = useMemo(() => handReach(model, cfg.handTargets), [model, cfg.handTargets])
  const actions = useMemo(() => {
    const out: Record<string, THREE.AnimationAction> = {}
    for (const clip of clipsFor(anims.animations, anims.scene, model)) out[clip.name] = mixer.clipAction(clip)
    return out
  }, [anims.animations, anims.scene, model, mixer])
  // properti tangan yang disembunyikan pada pose tertentu (extras `hide_when` dari Blender)
  const hideables = useMemo(() => {
    const list: THREE.Object3D[] = []
    model.traverse((o) => {
      if (o.userData?.hide_when) list.push(o)
    })
    return list
  }, [model])
  // ruang tim lain: tidak boleh dimasuki (NPC boleh ke mana saja)
  const forbidden = useMemo(() => {
    const own = agent.team
    if (npc || !own || !cfg.teamRooms) return new Set<string>()
    return new Set(Object.entries(cfg.teamRooms).filter(([t]) => t !== own).flatMap(([, rooms]) => rooms))
  }, [agent.team, cfg.teamRooms, npc])
  const avoidRects = useMemo(() => layout.rooms.filter((r) => forbidden.has(r.id)), [layout, forbidden])
  // meja agent = slot meja pertama di rutinitasnya
  const desk = useMemo(() => {
    const st = agent.routine.find((r) => r.slot && r.slot.includes('_desk_')) ?? agent.routine.find((r) => r.slot)
    return st?.slot ? layout.slots.find((s) => s.id === st.slot) ?? null : null
  }, [agent.routine, layout])

  const group = useRef<THREE.Group>(null)
  const alarm = useRef<THREE.Group>(null)
  const brain = useRef<Brain | null>(null)
  const label = useRef<{ el: HTMLDivElement; html: string; greetUntil: number; greetText: string; lastGreet: number } | null>(null)

  const play = (pose: string) => {
    const b = brain.current!
    const name = cfg.poses?.[pose] ?? pose
    const next = actions[name] ?? actions[loco.idle]
    if (!next || b.anim === name) return
    const prev = actions[b.anim]
    next.reset().setEffectiveWeight(1).fadeIn(loco.fade).play()
    if (prev) prev.fadeOut(loco.fade)
    b.anim = name
    for (const o of hideables) o.visible = !String(o.userData.hide_when).split(',').includes(name)
    b.offsetTarget = cfg.poseOffsetY?.[pose] ?? 0
  }

  const report = () => {
    const b = brain.current!
    setAgent(agent.id, { pose: b.anim, mode: b.mode, target: b.slot.id, path: b.mode === 'walk' ? b.path : [], kind: b.slot.kind })
  }

  /** Titik acak yang bisa dilalui di dalam ruangan (untuk langkah berkeliling). */
  const wanderSlot = (roomId: string, pose: string): Slot | null => {
    if (forbidden.has(roomId)) return null
    const r = layout.rooms.find((x) => x.id === roomId)
    if (!r) return null
    for (let i = 0; i < 40; i++) {
      const x = r.minX + 0.6 + Math.random() * Math.max(0.1, r.maxX - r.minX - 1.2)
      const z = r.minZ + 0.6 + Math.random() * Math.max(0.1, r.maxZ - r.minZ - 1.2)
      if (!grid.isFree({ x, z })) continue
      const yaw = Math.random() * Math.PI * 2
      return { id: `wander:${roomId}`, room: roomId, kind: 'wander', index: 0, pose, position: [x, 0, z],
        facing: [Math.sin(yaw), Math.cos(yaw)], yaw }
    }
    return null
  }

  /** Slot kosong dari kelompok aktivitas: acak dengan bobot jarak (dekat lebih mungkin), hindari 4 tempat terakhir. */
  const poolSlot = (pool: string, b: Brain): Slot | null => {
    const prefixes = cfg.pools?.[pool] ?? []
    const free = layout.slots.filter((s) => prefixes.some((p) => s.id.startsWith(p)) && !claims.has(s.id) && !forbidden.has(s.room))
    const fresh = free.filter((s) => !b.recent.includes(s.id))
    const list = fresh.length ? fresh : free
    if (!list.length) return null
    const w = list.map((s) => 1 / (1 + Math.hypot(s.position[0] - b.pos.x, s.position[2] - b.pos.z) / 10))
    let r = Math.random() * w.reduce((a, c) => a + c, 0)
    for (let i = 0; i < list.length; i++) if ((r -= w[i]) <= 0) return list[i]
    return list[list.length - 1]
  }

  const walkTo = (b: Brain, slot: Slot, dwell: number) => {
    release(agent.id)
    if (!slot.id.startsWith('wander:')) claims.set(slot.id, agent.id)
    b.dwell = dwell
    b.recent = [slot.id, ...b.recent].slice(0, 4)
    const target = v2(slot.approach ?? slot.position)
    b.path = grid.findPath(b.pos, target, avoidRects) ?? [b.pos, target]
    b.slot = slot
    b.seg = 1
    b.mode = 'walk'
    play(loco.walk)
    report()
  }

  const goTo = (b: Brain, stepIdx: number) => {
    const n = agent.routine.length
    let slot: Slot | null = null
    let idx = stepIdx
    let dwell = 5
    // lewati slot yang sedang dipakai karakter lain
    for (let i = 0; i < n && !slot; i++) {
      idx = stepIdx + i
      const step = agent.routine[idx % n]
      dwell = step.dwell
      if (step.room) slot = wanderSlot(step.room, step.pose ?? loco.idle)
      else if (step.pool) slot = poolSlot(step.pool, b)
      else if (step.slot) {
        const owner = claims.get(step.slot)
        const sl = slotById(layout, step.slot)
        if ((!owner || owner === agent.id) && !forbidden.has(sl.room)) slot = sl
      }
    }
    if (!slot) {
      // semua tujuan penuh: tunggu sebentar di tempat lalu coba lagi
      release(agent.id)
      b.step = stepIdx
      b.slot = { id: 'wait', room: b.slot.room, kind: 'wait', index: 0, pose: loco.idle, position: [b.pos.x, 0, b.pos.z],
        facing: [Math.sin(b.yaw), Math.cos(b.yaw)], yaw: b.yaw }
      b.mode = 'dwell'
      b.t = 2 + Math.random() * 2
      play(loco.idle)
      report()
      return
    }
    b.step = idx
    walkTo(b, slot, dwell * (0.75 + Math.random() * 0.5)) // variasi lama aktivitas
  }

  /** Pindah paksa (kerja/panik): berdiri dulu bila sedang duduk. */
  const force = (b: Brain, slot: Slot | null) => {
    if (!slot) return
    if (b.mode === 'dwell' && b.slot.approach && b.slot.id !== slot.id) {
      b.pending = slot
      b.mode = 'slideOut'
      b.t = 0
      play(loco.idle)
      return
    }
    if (b.slot.id === slot.id && (b.mode === 'dwell' || b.mode === 'slideIn')) return
    walkTo(b, slot, 30)
  }

  useEffect(() => {
    const spawn = slotById(layout, agent.spawn)
    brain.current = {
      mode: 'dwell', pos: v2(spawn.position), yaw: spawn.yaw, targetYaw: spawn.yaw, path: [], seg: 0,
      step: -1, slot: spawn, t: 0.5 + Math.random() * 3, anim: '', offsetY: 0, offsetTarget: 0, dwell: 1, recent: [],
      override: null, pending: null,
    }
    play(loco.idle)
    report()
    let el: HTMLDivElement | null = null
    if (!npc) {
      el = document.createElement('div')
      el.className = 'agent-label'
      labelLayer().appendChild(el)
      label.current = { el, html: '', greetUntil: 0, greetText: '', lastGreet: 0 }
    }
    return () => {
      mixer.stopAllAction()
      release(agent.id)
      positions.delete(agent.id)
      el?.remove()
      label.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mixer])

  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size, clock }, rawDt) => {
    const b = brain.current
    const g = group.current
    if (!b || !g) return
    const dt = Math.min(rawDt, 0.1)
    const st = useOffice.getState()
    const live: AgentLive | undefined = npc ? undefined : st.live?.agents[agent.id]
    const panicAt = st.liveCfg?.panicAt ?? 'major'
    const panic = !!live && live.status === 'error' && sevAtLeast(live.sev, panicAt)

    // ---- kendali data live: kerja -> meja, panik -> tempat santai
    const want: Override = panic ? 'panic' : live && ['thinking', 'working', 'waiting'].includes(live.status) && desk ? 'desk' : null
    if (want !== b.override) {
      b.override = want
      if (want === 'desk') {
        const owner = claims.get(desk!.id)
        if (!owner || owner === agent.id) force(b, desk)
      } else if (want === 'panic') {
        force(b, poolSlot(cfg.live?.panicPool ?? 'santai', b) ?? wanderSlot('lounge', loco.idle))
      } else if (b.mode === 'dwell') {
        b.t = Math.min(b.t, 2) // selesai kerja: lanjut rutinitas sebentar lagi
      }
    }

    const slotPos = v2(b.slot.position)
    const approach = b.slot.approach ? v2(b.slot.approach) : slotPos

    if (b.mode === 'walk') {
      let move = loco.walkSpeed * (b.override ? 1.35 : 1) * dt
      while (move > 0 && b.seg < b.path.length) {
        const tgt = b.path[b.seg]
        const dx = tgt.x - b.pos.x
        const dz = tgt.z - b.pos.z
        const d = Math.hypot(dx, dz)
        if (d > 1e-4) b.targetYaw = Math.atan2(dx, dz)
        if (d <= move) {
          b.pos = { ...tgt }
          b.seg++
          move -= d
        } else {
          b.pos = { x: b.pos.x + (dx / d) * move, z: b.pos.z + (dz / d) * move }
          move = 0
        }
      }
      if (b.seg >= b.path.length) {
        b.t = 0
        b.targetYaw = b.slot.yaw
        if (b.slot.approach) {
          b.mode = 'slideIn'
        } else {
          b.mode = 'dwell'
          b.t = b.dwell
          play(b.slot.pose)
        }
        report()
      }
    } else if (b.mode === 'slideIn') {
      b.t += dt / SLIDE_TIME
      const k = Math.min(1, b.t)
      const e = k * k * (3 - 2 * k)
      b.pos = { x: approach.x + (slotPos.x - approach.x) * e, z: approach.z + (slotPos.z - approach.z) * e }
      if (k > 0.35) play(b.slot.pose)
      if (k >= 1) {
        b.mode = 'dwell'
        b.t = b.dwell
        report()
      }
    } else if (b.mode === 'dwell') {
      // selama bekerja/panik, tetap di tempat
      if (!b.override) b.t -= dt
      if (b.t <= 0) {
        if (b.slot.approach) {
          b.mode = 'slideOut'
          b.t = 0
          play(loco.idle)
          report()
        } else {
          goTo(b, b.step + 1)
        }
      }
    } else if (b.mode === 'slideOut') {
      b.t += dt / SLIDE_TIME
      const k = Math.min(1, b.t)
      const e = k * k * (3 - 2 * k)
      b.pos = { x: slotPos.x + (approach.x - slotPos.x) * e, z: slotPos.z + (approach.z - slotPos.z) * e }
      if (k >= 1) {
        if (b.pending) {
          const p = b.pending
          b.pending = null
          walkTo(b, p, 30)
        } else goTo(b, b.step + 1)
      }
    }

    b.yaw += wrap(b.targetYaw - b.yaw) * Math.min(1, loco.turnSpeed * dt)
    b.offsetY += (b.offsetTarget - b.offsetY) * Math.min(1, 4 * dt)
    g.position.set(b.pos.x, b.offsetY, b.pos.z)
    g.rotation.y = b.yaw
    mixer.update(dt)
    tuck?.()
    reach?.(b.anim, dt, clock.elapsedTime)
    // kamera (orang pertama) masuk ke dalam badan karakter yang berdiri tepat di depan -> sembunyikan karakter itu
    {
      const cx = camera.position.x - b.pos.x
      const cz = camera.position.z - b.pos.z
      const inside = cx * cx + cz * cz < 0.45 * 0.45 && camera.position.y < b.offsetY + 2.3
      if (model.visible === inside) model.visible = !inside
    }
    positions.set(agent.id, { x: b.pos.x, z: b.pos.z, name: agent.name, npc: !!npc, anim: b.anim })

    // ---- alarm merah saat panik
    if (alarm.current) {
      alarm.current.visible = panic
      if (panic) {
        const s = 1 + 0.25 * Math.sin(clock.elapsedTime * 8)
        alarm.current.scale.setScalar(s)
      }
    }

    // ---- label DOM: posisi layar + isi (hanya ditulis bila berubah)
    const L = label.current
    if (!L) return
    tmp.set(b.pos.x, b.offsetY + 2.05, b.pos.z)
    const dist = camera.position.distanceTo(tmp)
    tmp.project(camera)
    const visible = tmp.z < 1 && Math.abs(tmp.x) < 1.2 && Math.abs(tmp.y) < 1.2 && dist < (st.mode === 'walk' ? 16 : 140)
    if (!visible) {
      if (L.el.style.display !== 'none') L.el.style.display = 'none'
      return
    }
    L.el.style.display = ''
    const sx = (tmp.x * 0.5 + 0.5) * size.width
    const sy = (-tmp.y * 0.5 + 0.5) * size.height
    L.el.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) scale(${Math.max(0.6, Math.min(1, 14 / dist)).toFixed(2)})`
    // sapaan saat pemain mendekat (mode Walk in)
    const now = performance.now()
    if (player.active && Math.hypot(player.x - b.pos.x, player.z - b.pos.z) < 2.6 && now - L.lastGreet > 40_000) {
      L.lastGreet = now
      L.greetUntil = now + 3500
      L.greetText = panic ? `Tolong bro! ${live?.activity ?? 'ada error'}` : GREET[Math.floor(Math.random() * GREET.length)]
    }
    const me = st.agents[agent.id]
    const working = !!live && ['thinking', 'working', 'waiting'].includes(live.status)
    const status = panic ? 'Panik!' : working ? (live!.status === 'waiting' ? 'Menunggu izin' : live!.status === 'thinking' ? 'Berpikir' : 'Bekerja') : me?.mode === 'dwell' && me.pose === 'typing' ? 'Bekerja' : activityText(me)
    const recent = live && live.activity && Date.now() - live.updatedAt < 6000
    const bubble = now < L.greetUntil ? L.greetText : recent && working ? live!.activity : panic ? live!.activity : ''
    const sevC = live && live.sev !== 'info' ? SEV_COLOR[live.sev] : ''
    const dot = panic ? 'err' : working ? 'on' : ''
    // dari jauh (overview): cukup titik + nama, kecuali sedang bekerja/panik/ada balon
    const far = dist > 30 && !bubble && !working && !panic
    const html = far
      ? `<div class="pill compact"><span class="dot ${dot}"></span><b>${esc(agent.name)}</b></div>`
      : `${bubble ? `<div class="bubble"${sevC ? ` style="border-color:${sevC}"` : ''}>${esc(bubble)}</div>` : ''}<div class="pill${panic ? ' panic' : ''}"${sevC && !panic ? ` style="box-shadow:0 0 0 2px ${sevC}"` : ''}><span class="dot ${dot}"></span><b>${esc(agent.name)}</b><span class="sep">·</span><span>${esc(status)}</span></div>`
    if (html !== L.html) {
      L.html = html
      L.el.innerHTML = html
    }
  })

  return (
    <group ref={group} name={`agent:${agent.id}`}>
      <primitive object={model} />
      {!npc && (
        <group ref={alarm} visible={false}>
          <mesh position={[0, 2.25, 0]}>
            <sphereGeometry args={[0.09, 12, 8]} />
            <meshBasicMaterial color="#ff2a2a" toneMapped={false} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
            <ringGeometry args={[0.38, 0.48, 32]} />
            <meshBasicMaterial color="#ff3030" transparent opacity={0.8} toneMapped={false} depthWrite={false} />
          </mesh>
        </group>
      )}
    </group>
  )
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}
