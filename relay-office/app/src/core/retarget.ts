// Memindahkan gerakan dari rangka Mixamo (FBX, nama tulang "mixamorig...") ke rangka office (nama sama tanpa awalan).
// Cara: untuk tiap frame, perubahan putaran ruang-dunia tiap tulang sumber terhadap pose diamnya diterapkan ke tulang
// target yang sama namanya (pose diam target dipertahankan). Posisi pinggul diskalakan dengan rasio tinggi pinggul,
// perpindahan maju/samping dihapus (klip "di tempat"; office yang menggerakkan karakter). Dipakai oleh
// tools/mixamo-import.ts (Node) — tidak bergantung pada browser.
import * as THREE from 'three'

/** Nama file Mixamo -> nama klip office (urutan penting: yang lebih spesifik dulu). */
export const MIXAMO_NAMES: [RegExp, string][] = [
  [/sitting.?talk/i, 'sit_talk'],
  [/typing/i, 'typing'],
  [/sitting/i, 'sit'],
  [/breathing.?idle|^idle|[^a-z]idle/i, 'idle'],
  [/walk/i, 'walk'],
  [/run/i, 'run'],
  [/swim/i, 'swim'],
  [/drink/i, 'drink'],
  [/talk/i, 'talk'],
  [/clap/i, 'clap'],
  [/wav/i, 'wave'],
  [/jump/i, 'jump'],
]

export function clipNameFor(file: string): string | null {
  const base = file.replace(/\.fbx$/i, '')
  for (const [re, name] of MIXAMO_NAMES) if (re.test(base)) return name
  return null
}

const srcName = (n: string) => n.replace(/^mixamorig[:_]?/, '')

/**
 * @param source objek hasil FBXLoader (berisi rangka + animations[0])
 * @param target scene rangka office (mis. dari anims_own.glb), tidak diubah permanen
 * @param name nama klip hasil
 */
export function retargetMixamo(source: THREE.Object3D & { animations: THREE.AnimationClip[] }, target: THREE.Object3D, name: string, fps = 30): THREE.AnimationClip {
  const clip = source.animations[0]
  if (!clip) throw new Error('file FBX tidak berisi animasi')
  const sBones = new Map<string, THREE.Object3D>()
  source.traverse((o) => {
    if ((o as THREE.Bone).isBone) sBones.set(srcName(o.name), o)
  })
  const tBones: THREE.Object3D[] = []
  target.traverse((o) => {
    if ((o as THREE.Bone).isBone) tBones.push(o)
  })
  // urutan induk dulu (traverse sudah begitu)
  const hipsT = tBones.find((b) => b.name === 'Hips')
  const hipsS = sBones.get('Hips')
  if (!hipsT || !hipsS) throw new Error('tulang Hips tidak ditemukan (pastikan file dari Mixamo, rangka standar)')

  // pose diam
  source.updateMatrixWorld(true)
  target.updateMatrixWorld(true)
  const restS = new Map<string, THREE.Quaternion>()
  for (const [n, b] of sBones) restS.set(n, b.getWorldQuaternion(new THREE.Quaternion()))
  const restT = new Map<THREE.Object3D, { q: THREE.Quaternion; lq: THREE.Quaternion; lp: THREE.Vector3 }>()
  for (const b of tBones) restT.set(b, { q: b.getWorldQuaternion(new THREE.Quaternion()), lq: b.quaternion.clone(), lp: b.position.clone() })
  const sHips0 = hipsS.getWorldPosition(new THREE.Vector3())
  const tHips0 = hipsT.getWorldPosition(new THREE.Vector3())
  const ratio = tHips0.y / Math.max(1e-6, sHips0.y)

  const mixer = new THREE.AnimationMixer(source)
  mixer.clipAction(clip).play()
  const n = Math.max(2, Math.round(clip.duration * fps) + 1)
  const times: number[] = []
  const quats = new Map<THREE.Object3D, number[]>(tBones.map((b) => [b, []]))
  const hipPos: THREE.Vector3[] = []
  const qa = new THREE.Quaternion()
  const qp = new THREE.Quaternion()
  const v = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    const t = Math.min(clip.duration, i / fps)
    times.push(t)
    mixer.setTime(t)
    source.updateMatrixWorld(true)
    for (const b of tBones) {
      const r = restT.get(b)!
      const s = sBones.get(b.name)
      if (s) {
        // putaran dunia target = (putaran sumber sekarang * kebalikan diam sumber) * diam target
        s.getWorldQuaternion(qa)
        qa.multiply(restS.get(b.name)!.clone().invert()).multiply(r.q)
        b.parent!.getWorldQuaternion(qp)
        b.quaternion.copy(qp.invert().multiply(qa))
      } else b.quaternion.copy(r.lq)
      b.updateMatrixWorld(true)
      const arr = quats.get(b)!
      const k = arr.length
      // jaga kesinambungan tanda (q dan -q sama)
      if (k >= 4 && arr[k - 4] * b.quaternion.x + arr[k - 3] * b.quaternion.y + arr[k - 2] * b.quaternion.z + arr[k - 1] * b.quaternion.w < 0)
        arr.push(-b.quaternion.x, -b.quaternion.y, -b.quaternion.z, -b.quaternion.w)
      else arr.push(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w)
    }
    hipsS.getWorldPosition(v)
    hipPos.push(new THREE.Vector3((v.x - sHips0.x) * ratio, v.y * ratio, (v.z - sHips0.z) * ratio))
  }
  // hapus perpindahan maju/samping (garis lurus dari frame pertama ke terakhir); goyangan kecil tetap
  const a = hipPos[0], z = hipPos[hipPos.length - 1]
  const pos: number[] = []
  hipPos.forEach((p, i) => {
    const k = i / (hipPos.length - 1)
    const w = new THREE.Vector3(tHips0.x + p.x - (a.x + (z.x - a.x) * k), p.y, tHips0.z + p.z - (a.z + (z.z - a.z) * k))
    hipsT.parent!.worldToLocal(w)
    pos.push(w.x, w.y, w.z)
  })
  // kembalikan target ke pose diam
  for (const b of tBones) {
    const r = restT.get(b)!
    b.quaternion.copy(r.lq)
    b.position.copy(r.lp)
  }
  target.updateMatrixWorld(true)
  mixer.stopAllAction()

  const round = (x: number) => Math.round(x * 1e5) / 1e5
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack('Hips.position', times, pos.map(round))]
  for (const b of tBones) tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, quats.get(b)!.map(round)))
  return new THREE.AnimationClip(name, clip.duration, tracks)
}
