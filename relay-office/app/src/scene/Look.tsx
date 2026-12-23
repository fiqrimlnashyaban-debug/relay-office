// Pencahayaan, lingkungan, dan efek layar. Semua ukuran diturunkan dari batas layout,
// jadi template office mana pun mendapat cahaya & bayangan yang pas tanpa angka khusus.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Environment, Lightformer } from '@react-three/drei'
import { EffectComposer, N8AO, Bloom, Vignette, SMAA, ToneMapping, TiltShift2 } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import type { OfficeLayout } from '../world/layout.ts'

export type TimeOfDay = 'day' | 'sunset' | 'night'

/** Waktu otomatis dari jam lokal (tanpa lokasi): 06–16 siang, 16–19 sunset, selain itu malam. */
export function autoTime(d = new Date()): TimeOfDay {
  const h = d.getHours() + d.getMinutes() / 60
  return h >= 6 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'sunset' : 'night'
}

interface Preset {
  sunDir: [number, number, number] // arah DARI pusat KE matahari (three.js: -x = barat, +z = selatan)
  sunColor: string
  sunIntensity: number
  sky: { top: string; mid: string; horizon: string; ground: string; sun: string; glow: number }
  bg: string
  fog: string
  hemi: [string, string, number]
  env: number
  formers: { color: string; intensity: number; pos: [number, number, number]; rotY: number; scale: [number, number, number] }[]
  interior: number // kekuatan lampu hangat dalam ruangan (0 = mati)
}

const PRESETS: Record<TimeOfDay, Preset> = {
  day: {
    sunDir: [-0.45, 1.1, 0.7], sunColor: '#fff0d8', sunIntensity: 2.4,
    sky: { top: '#4f8fd0', mid: '#8fbfe6', horizon: '#d6e9f3', ground: '#a9c0b0', sun: '#fff4dc', glow: 0.35 }, bg: '#bcd9ea', fog: '#cfe3ee',
    hemi: ['#e6f3ff', '#b89a76', 0.55], env: 0.6, interior: 0,
    formers: [
      { color: '#fff4e0', intensity: 2, pos: [0, 6, 0], rotY: 0, scale: [12, 12, 1] },
      { color: '#bfe1ff', intensity: 1, pos: [-6, 2, 4], rotY: Math.PI / 3, scale: [8, 3, 1] },
      { color: '#ffd9b0', intensity: 0.8, pos: [6, 2, -4], rotY: -Math.PI / 3, scale: [8, 3, 1] },
    ],
  },
  // malam: cahaya bulan biru lemah, lampu dalam ruangan lebih kuat
  night: {
    sunDir: [0.5, 0.7, -0.4], sunColor: '#9fb4ff', sunIntensity: 0.35,
    sky: { top: '#070b1f', mid: '#141b44', horizon: '#2f3566', ground: '#12121c', sun: '#cfd8ff', glow: 0.35 }, bg: '#10152f', fog: '#141a36',
    hemi: ['#5a6aa8', '#1a1a24', 0.22], env: 0.22, interior: 1.7,
    formers: [
      { color: '#ffc98a', intensity: 1.2, pos: [0, 6, 0], rotY: 0, scale: [12, 12, 1] },
      { color: '#3a4a8a', intensity: 0.6, pos: [-6, 2, 4], rotY: Math.PI / 3, scale: [8, 3, 1] },
    ],
  },
  // matahari rendah di barat daya: dari kolam (sisi barat daya gedung) langit senja terlihat
  sunset: {
    sunDir: [-0.85, 0.22, 0.55], sunColor: '#ffad66', sunIntensity: 2.9,
    sky: { top: '#2b3a78', mid: '#c4637c', horizon: '#ff8f45', ground: '#5d4a4a', sun: '#ffd79a', glow: 1.5 }, bg: '#e7a27c', fog: '#e3a98b',
    hemi: ['#ffc7a0', '#4a3d58', 0.42], env: 0.5, interior: 1,
    formers: [
      { color: '#ff9a5a', intensity: 3, pos: [-8, 1.2, 5], rotY: Math.PI / 2.6, scale: [14, 3, 1] },
      { color: '#6d5a9e', intensity: 0.8, pos: [0, 7, 0], rotY: 0, scale: [14, 14, 1] },
      { color: '#ffd2a1', intensity: 0.6, pos: [7, 2, -5], rotY: -Math.PI / 3, scale: [8, 3, 1] },
    ],
  },
}

export function Lighting({ layout, time }: { layout: OfficeLayout; time: TimeOfDay }) {
  const p = PRESETS[time]
  const b = layout.bounds
  const cx = (b.minX + b.maxX) / 2
  const cz = (b.minZ + b.maxZ) / 2
  const half = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 2
  const d = Math.hypot(...p.sunDir)
  const dir = p.sunDir.map((v) => v / d)
  const sunPos: [number, number, number] = [cx + dir[0] * half * 1.8, dir[1] * half * 1.8, cz + dir[2] * half * 1.8]
  return (
    <>
      <color attach="background" args={[p.bg]} />
      <GradientSky dir={dir as [number, number, number]} sky={p.sky} />
      <fog attach="fog" args={[p.fog, half * 3.2, half * 7]} />
      <hemisphereLight args={p.hemi} />
      <directionalLight
        position={sunPos}
        target-position={[cx, 0, cz]}
        intensity={p.sunIntensity}
        color={p.sunColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-half * 1.3}
        shadow-camera-right={half * 1.3}
        shadow-camera-top={half * 1.3}
        shadow-camera-bottom={-half * 1.3}
        shadow-camera-near={1}
        shadow-camera-far={half * 5}
        shadow-bias={-0.0002}
        shadow-normalBias={0.02}
        shadow-radius={4}
      />
      {p.interior > 0 && <InteriorLights layout={layout} strength={p.interior} />}
      {/* lingkungan prosedural (tanpa unduhan HDR) untuk pantulan lembut */}
      <Environment key={time} resolution={256} environmentIntensity={p.env}>
        {p.formers.map((f, i) => (
          <Lightformer key={i} intensity={f.intensity} color={f.color} position={f.pos} rotation-y={f.rotY}
            rotation-x={f.pos[1] > 5 ? Math.PI / 2 : 0} scale={f.scale} />
        ))}
      </Environment>
    </>
  )
}

/** Kubah langit gradasi sederhana (nilai warna terkendali, aman untuk tone mapping AgX). */
function GradientSky({ dir, sky }: { dir: [number, number, number]; sky: Preset['sky'] }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
      ground: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, glow: { value: 1 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 top, mid, horizon, ground, sunCol, sunDir; uniform float glow; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.16, h));
        c = mix(c, top, smoothstep(0.16, 0.7, h));
        c = mix(c, ground, smoothstep(0.0, -0.08, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        c += sunCol * (pow(s, 900.0) * 1.6 + pow(s, 40.0) * 0.35 * glow + pow(s, 6.0) * 0.18 * glow);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }), [])
  mat.uniforms.top.value.set(sky.top).convertSRGBToLinear()
  mat.uniforms.mid.value.set(sky.mid).convertSRGBToLinear()
  mat.uniforms.horizon.value.set(sky.horizon).convertSRGBToLinear()
  mat.uniforms.ground.value.set(sky.ground).convertSRGBToLinear()
  mat.uniforms.sunCol.value.set(sky.sun).convertSRGBToLinear()
  mat.uniforms.sunDir.value.set(dir[0], dir[1], dir[2])
  mat.uniforms.glow.value = sky.glow
  // kubah selalu berpusat di kamera (kalau diam di tengah peta, ujungnya terpotong batas pandang kamera
  // dan muncul sebagai 'bulatan' saat kamera diputar jauh)
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ camera }) => {
    ref.current?.position.copy(camera.position)
  })
  return (
    <mesh ref={ref} material={mat} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[150, 32, 16]} />
    </mesh>
  )
}

/** Lampu hangat per ruangan (dari daftar ruangan di layout) + cahaya kolam dari zona air. */
function InteriorLights({ layout, strength }: { layout: OfficeLayout; strength: number }) {
  // maksimal MAX_LIGHTS lampu (tiap lampu menambah biaya hitung di SEMUA permukaan): satu per ruangan terbesar
  const MAX_LIGHTS = 8
  const lights: { pos: [number, number, number]; color: string; intensity: number; distance: number }[] = []
  const rooms = [...layout.rooms]
    .filter((r) => !(layout.zones ?? []).some((z) => z.minX >= r.minX && z.maxX <= r.maxX && z.minZ >= r.minZ && z.maxZ <= r.maxZ))
    .sort((a, b) => (b.maxX - b.minX) * (b.maxZ - b.minZ) - (a.maxX - a.minX) * (a.maxZ - a.minZ))
    .slice(0, MAX_LIGHTS - 1)
  for (const r of rooms) {
    const w = r.maxX - r.minX
    const dpt = r.maxZ - r.minZ
    const span = Math.max(w, dpt)
    // sedikit di bawah plafon (bukan menempel) dan dibatasi supaya ruangan besar tidak menyilaukan
    lights.push({ pos: [(r.minX + r.maxX) / 2, 2.2, (r.minZ + r.maxZ) / 2], color: '#ffc98a', intensity: strength * 0.85 * Math.min(span, 12), distance: span * 1.1 })
  }
  for (const z of layout.zones ?? []) {
    if (z.kind !== 'water') continue
    const w = z.maxX - z.minX
    lights.push({ pos: [(z.minX + z.maxX) / 2, -0.55, (z.minZ + z.maxZ) / 2], color: '#58d6ff', intensity: strength * 1.2 * Math.max(1, w / 3), distance: Math.max(3, w * 0.8) })
  }
  return (
    <>
      {lights.map((l, i) => (
        <pointLight key={i} position={l.pos} color={l.color} intensity={l.intensity} distance={l.distance} decay={1.6} />
      ))}
    </>
  )
}

// AO layar (N8AO) memberi bercak/garis putih di area bayangan gelap pada scene ini -> dimatikan; kedalaman dari bayangan matahari & lampu
const AO_ON = false

export function Effects({ walk, time }: { walk: boolean; time: TimeOfDay }) {
  // komposer dibuat ulang saat mode berganti (key) supaya efek miniatur hanya di tampilan atas
  return (
    <EffectComposer key={(walk ? 'walk' : 'overview') + time} multisampling={0}>
      {AO_ON && !walk ? <N8AO aoRadius={walk ? 0.22 : 0.7} distanceFalloff={walk ? 0.2 : 0.7} intensity={walk ? 1.6 : 3.2} quality="high" halfRes={false} screenSpaceRadius={false} /> : <></>}
      <Bloom mipmapBlur luminanceThreshold={walk ? 0.95 : time !== 'day' ? 0.75 : 0.85} luminanceSmoothing={0.2} intensity={walk ? 0.45 : time !== 'day' ? 0.7 : 0.5} />
      {/* AgX: ACES memutihkan bayangan yang sangat gelap pada lantai mengkilap; AgX aman dan lebih sinematik */}
      <ToneMapping mode={ToneMappingMode.AGX} />
      {/* BrightnessContrast/HueSaturation sengaja tidak dipakai: memutihkan piksel yang sangat gelap */}
      <Vignette offset={0.3} darkness={0.45} />
      <SMAA />
      {!walk && <TiltShift2 blur={0.045} taper={0.75} start={[0.5, 0.0]} end={[0.5, 1.0]} samples={8} direction={[1, 1]} />}
    </EffectComposer>
  )
}
