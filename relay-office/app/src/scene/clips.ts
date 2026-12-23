// Klip animasi dibagi semua karakter lewat nama tulang. Karakter bisa punya rangka sendiri (ukuran/proporsi beda,
// mis. sangat kecil atau sangat besar): klip hanya membawa rotasi tulang + posisi pinggul yang diskalakan ke tinggi
// pinggul karakter itu. Translasi tulang lain dan skala di anims.glb hanya nilai diam rangka bersama, jadi dibuang
// (tanpa efek pada karakter yang memakai rangka bersama).
import * as THREE from 'three'
import type { HandRule } from '../core/config.ts'

const HIPS = 'Hips'
const cache = new WeakMap<THREE.AnimationClip[], Map<string, THREE.AnimationClip[]>>()

// klip tambahan (mis. hasil pasang animasi Mixamo, config `animsExtra`): menggantikan klip bawaan yang sama namanya
let extra: THREE.AnimationClip[] = []
const merged = new WeakMap<THREE.AnimationClip[], THREE.AnimationClip[]>()
export function setExtraClips(list: THREE.AnimationClip[]) {
  extra = list
}
/** Muat file klip tambahan (JSON dari scripts/mixamo-import.mjs). Gagal = diabaikan (animasi bawaan tetap jalan). */
export async function loadExtraClips(url?: string) {
  if (!url) return
  try {
    const r = await fetch(url)
    if (!r.ok) return
    const j = (await r.json()) as { clips?: unknown[] }
    setExtraClips((j.clips ?? []).map((c) => THREE.AnimationClip.parse(c as never)))
  } catch {
    /* abaikan */
  }
}
function withExtra(clips: THREE.AnimationClip[]): THREE.AnimationClip[] {
  if (!extra.length) return clips
  let m = merged.get(clips)
  if (!m) {
    const names = new Set(extra.map((c) => c.name))
    m = [...clips.filter((c) => !names.has(c.name)), ...extra]
    merged.set(clips, m)
  }
  return m
}

function hipsY(root: THREE.Object3D): number | null {
  let y: number | null = null
  root.traverse((o) => {
    if (y === null && o.name === HIPS) y = o.position.y
  })
  return y
}

/** Pinggul sepanjang klip tidak pernah lebih dari 70% tinggi pinggul berdiri rangka klip. */
function seated(track: THREE.KeyframeTrack, standY: number): boolean {
  let max = -Infinity
  for (let i = 1; i < track.values.length; i += 3) max = Math.max(max, track.values[i])
  return max < standY * 0.7
}

/** Klip untuk satu model: rotasi + pinggul diskalakan sesuai tinggi pinggul model terhadap rangka klip. */
export function clipsFor(base: THREE.AnimationClip[], animRoot: THREE.Object3D, model: THREE.Object3D): THREE.AnimationClip[] {
  const clips = withExtra(base)
  const a = hipsY(animRoot)
  const m = hipsY(model)
  const ratio = a && m ? m / a : 1
  const key = ratio.toFixed(3)
  let byRatio = cache.get(clips)
  if (!byRatio) cache.set(clips, (byRatio = new Map()))
  const hit = byRatio.get(key)
  if (hit) return hit
  const out = clips.map((clip) => {
    const tracks: THREE.KeyframeTrack[] = []
    for (const t of clip.tracks) {
      if (t.name.endsWith('.quaternion')) tracks.push(t)
      else if (t.name === `${HIPS}.position`) {
        // Klip yang pinggulnya selalu jauh di bawah tinggi berdiri (duduk, mengetik, gamepad, berenang) bertumpu pada
        // kursi/air yang tingginya tetap: pinggul tidak diskalakan, supaya karakter kecil tidak tenggelam ke kursi
        // dan karakter besar tidak melayang. Lompat tidak termasuk karena puncaknya di atas tinggi berdiri.
        if (Math.abs(ratio - 1) < 0.005 || (a && seated(t, a))) tracks.push(t)
        else {
          const c = t.clone()
          for (let i = 0; i < c.values.length; i++) c.values[i] *= ratio
          tracks.push(c)
        }
      }
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks)
  })
  byRatio.set(key, out)
  return out
}

/** Koreksi lengan per karakter (extras `arm_in` dari Blender, derajat; + = ke arah badan): lengan atas diputar di
 *  sendi bahu terhadap sumbu depan karakter, setelah mixer.update. Mixer menulis ulang rotasi tiap frame, jadi tidak
 *  menumpuk. Mengembalikan null bila karakter tidak butuh koreksi. */
export function armTuck(model: THREE.Object3D): (() => void) | null {
  let deg = 0
  model.traverse((o) => {
    if (typeof o.userData?.arm_in === 'number') deg = o.userData.arm_in
  })
  if (Math.abs(deg) < 0.5) return null
  const bones: [THREE.Object3D, number][] = []
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone && (o.name === 'LeftArm' || o.name === 'RightArm')) bones.push([o, o.name === 'LeftArm' ? 1 : -1])
  })
  if (!bones.length) return null
  const rad = THREE.MathUtils.degToRad(deg)
  const back = new THREE.Vector3(0, 0, -1) // sumbu +Y Blender (ke belakang) = -Z three
  const mq = new THREE.Quaternion()
  const pq = new THREE.Quaternion()
  const qc = new THREE.Quaternion()
  const axis = new THREE.Vector3()
  return () => {
    model.getWorldQuaternion(mq)
    for (const [b, sg] of bones) {
      b.parent!.getWorldQuaternion(pq)
      axis.copy(back).applyQuaternion(mq).applyQuaternion(pq.invert())
      qc.setFromAxisAngle(axis, rad * sg)
      b.quaternion.premultiply(qc)
    }
  }
}

interface ReachArm {
  side: 1 | -1
  upper: THREE.Bone
  fore: THREE.Bone
  hand: THREE.Bone
  thigh: THREE.Bone | null
  knee: THREE.Bone | null
  /** arah "depan paha" dalam ruang lokal tulang paha (saat duduk menghadap ke atas) */
  front: THREE.Vector3
  phase: number
}

/** Tangan ke titik tujuan per klip (config `handTargets`): lengan atas + bawah diputar dengan hitungan dua-tulang
 *  setelah mixer.update, siku diarahkan ke bawah-samping. Dipakai karena panjang lengan & tebal paha tiap karakter
 *  berbeda: satu klip tidak bisa pas untuk semua (tangan di bawah meja, menembus paha). Mengembalikan null bila
 *  tidak ada aturan. Pemakaian per frame: reach(namaKlip, dt, waktu). */
export function handReach(model: THREE.Object3D, rules?: Record<string, HandRule>) {
  if (!rules || !Object.keys(rules).length) return null
  const bones = new Map<string, THREE.Bone>()
  let thighR = 0.08
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone && !bones.has(o.name)) bones.set(o.name, o as THREE.Bone)
    if (typeof o.userData?.thigh_r === 'number') thighR = o.userData.thigh_r
  })
  model.updateMatrixWorld(true)
  const modelQ = model.getWorldQuaternion(new THREE.Quaternion())
  const arms: ReachArm[] = []
  for (const [name, side] of [['Left', 1], ['Right', -1]] as const) {
    const upper = bones.get(name + 'Arm')
    const fore = bones.get(name + 'ForeArm')
    const hand = bones.get(name + 'Hand')
    if (!upper || !fore || !hand) continue
    const thigh = bones.get(name + 'UpLeg') ?? null
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(modelQ)
    if (thigh) front.applyQuaternion(thigh.getWorldQuaternion(new THREE.Quaternion()).invert())
    arms.push({ side, upper, fore, hand, thigh, knee: bones.get(name + 'Leg') ?? null, front, phase: side > 0 ? 0 : 1.7 })
  }
  if (!arms.length) return null

  const S = new THREE.Vector3()
  const E = new THREE.Vector3()
  const W = new THREE.Vector3()
  const T = new THREE.Vector3()
  const P = new THREE.Vector3()
  const u = new THREE.Vector3()
  const w = new THREE.Vector3()
  const n = new THREE.Vector3()
  const qa = new THREE.Quaternion()
  const qb = new THREE.Quaternion()
  const qc = new THREE.Quaternion()
  const saved = arms.map(() => [new THREE.Quaternion(), new THREE.Quaternion()] as const)
  let weight = 0
  let last: HandRule | null = null

  /** putar tulang terhadap sumbu dunia */
  const turn = (b: THREE.Bone, q: THREE.Quaternion) => {
    b.parent!.getWorldQuaternion(qa)
    b.getWorldQuaternion(qb)
    b.quaternion.copy(qa.invert().multiply(q).multiply(qb))
    b.updateMatrixWorld(true)
  }

  const solve = (a: ReachArm) => {
    a.upper.getWorldPosition(S)
    a.fore.getWorldPosition(E)
    a.hand.getWorldPosition(W)
    const la = S.distanceTo(E)
    const lb = E.distanceTo(W)
    const d = THREE.MathUtils.clamp(S.distanceTo(T), Math.abs(la - lb) + 1e-3, la + lb - 1e-3)
    // 1) tekuk siku sampai jarak bahu-pergelangan = jarak ke tujuan
    u.subVectors(S, E)
    w.subVectors(W, E)
    const cur = u.angleTo(w)
    const want = Math.acos(THREE.MathUtils.clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1))
    n.crossVectors(u, w)
    if (n.lengthSq() < 1e-10) n.subVectors(T, S).cross(P)
    n.normalize()
    turn(a.fore, qc.setFromAxisAngle(n, want - cur))
    // 2) arahkan lengan atas ke tujuan
    a.hand.getWorldPosition(W)
    u.subVectors(W, S).normalize()
    w.subVectors(T, S).normalize()
    turn(a.upper, qc.setFromUnitVectors(u, w))
    // 3) putar di sumbu bahu-tujuan supaya siku menghadap arah P (bawah-samping-belakang)
    a.fore.getWorldPosition(E)
    const ax = w
    u.subVectors(E, S).addScaledVector(ax, -E.clone().sub(S).dot(ax))
    n.copy(P).addScaledVector(ax, -P.dot(ax))
    if (u.lengthSq() > 1e-8 && n.lengthSq() > 1e-8) {
      const ang = Math.atan2(ax.dot(u.clone().cross(n)), u.dot(n))
      turn(a.upper, qc.setFromAxisAngle(ax, ang))
    }
  }

  return (clip: string, dt: number, time: number) => {
    const rule = rules[clip] ?? null
    weight += ((rule ? 1 : 0) - weight) * Math.min(1, 5 * dt)
    if (rule) last = rule
    if (weight < 0.01 || !last) return
    const r = last
    const tap = (a: ReachArm) => (r.tap ? r.tap * Math.max(0, Math.sin(time * (r.speed ?? 13) + a.phase)) : 0)
    model.updateMatrixWorld(true)
    model.getWorldQuaternion(qa)
    arms.forEach((a, i) => {
      // titik tujuan pergelangan
      if (r.space === 'thigh') {
        if (!a.thigh || !a.knee) return
        a.thigh.getWorldPosition(T)
        a.knee.getWorldPosition(E)
        T.lerp(E, r.along ?? 0.55)
        a.thigh.getWorldQuaternion(qb)
        T.addScaledVector(W.copy(a.front).applyQuaternion(qb), thighR + (r.lift ?? 0.035) + tap(a))
      } else {
        const p = a.side > 0 ? r.left : r.right
        if (!p) return
        T.set(p[0], p[1] + tap(a), p[2])
        model.localToWorld(T)
      }
      model.getWorldQuaternion(qa)
      P.set(a.side * 0.6, -1, -0.35).normalize().applyQuaternion(qa)
      saved[i][0].copy(a.upper.quaternion)
      saved[i][1].copy(a.fore.quaternion)
      solve(a)
      if (weight < 0.999) {
        a.upper.quaternion.copy(saved[i][0].clone().slerp(a.upper.quaternion, weight))
        a.fore.quaternion.copy(saved[i][1].clone().slerp(a.fore.quaternion, weight))
        a.upper.updateMatrixWorld(true)
      }
    })
  }
}
