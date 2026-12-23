// Angin: pohon/palem bergoyang lewat shader titik (tanpa tulang, murah untuk banyak salinan).
// Material dipilih dari config `wind.materials` (nama material glTF -> aturan), jadi tidak ada nama aset di kode.
// Goyangan dihitung di ruang dunia: makin tinggi dari pangkal (y = 0), makin jauh bergeser (kuadrat tinggi),
// fase berbeda per posisi supaya pohon tidak bergerak serempak. Bayangan ikut bergoyang (material kedalaman sendiri).
import * as THREE from 'three'
import type { WindRule } from '../core/config.ts'

export const windTime = { value: 0 }

function patch(shader: THREE.WebGLProgramParametersWithUniforms, r: Required<WindRule>, dir: THREE.Vector2) {
  shader.uniforms.uWindTime = windTime
  shader.uniforms.uWind = { value: new THREE.Vector4(r.amp, r.height, r.speed, r.flutter) }
  shader.uniforms.uWindDir = { value: dir }
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
uniform float uWindTime;
uniform vec4 uWind;
uniform vec2 uWindDir;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
{
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  float h = clamp(wp.y / uWind.y, 0.0, 1.0);
  float bend = h * h;
  float ph = dot(wp.xz, vec2(0.21, 0.13));
  float t = uWindTime * uWind.z;
  float sway = (0.35 + 0.65 * sin(t + ph) + 0.25 * sin(t * 2.3 + ph * 1.7)) * uWind.x * bend;
  float fl = sin(uWindTime * 7.0 + wp.x * 4.0 + wp.y * 5.0 + wp.z * 3.0) * uWind.w * h;
  vec3 off = vec3(uWindDir.x * sway + fl, fl * 0.5, uWindDir.y * sway - fl * 0.6);
  transformed += inverse(mat3(modelMatrix)) * off;
}`,
    )
}

/** Pasang angin ke mesh yang materialnya ada di aturan. Mengembalikan jumlah mesh yang diberi angin. */
export function applyWind(root: THREE.Object3D, rules?: Record<string, WindRule>, direction: [number, number] = [1, 0.4]): number {
  if (!rules || !Object.keys(rules).length) return 0
  const dir = new THREE.Vector2(...direction).normalize()
  const done = new Map<THREE.Material, Required<WindRule>>()
  let n = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || Array.isArray(m.material)) return
    const mat = m.material
    const name = mat.name
    const rule = rules[name]
    if (!rule) return
    const r: Required<WindRule> = { amp: rule.amp, height: rule.height, speed: rule.speed ?? 1.2, flutter: rule.flutter ?? 0.01 }
    if (!done.has(mat)) {
      mat.onBeforeCompile = (s) => patch(s, r, dir)
      mat.customProgramCacheKey = () => 'wind:' + name
      mat.needsUpdate = true
      done.set(mat, r)
    }
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
    depth.onBeforeCompile = (s) => patch(s, r, dir)
    depth.customProgramCacheKey = () => 'wind-depth:' + name
    m.customDepthMaterial = depth
    n++
  })
  return n
}
