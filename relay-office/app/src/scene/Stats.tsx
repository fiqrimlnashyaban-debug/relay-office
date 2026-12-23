// ?stats=1 -> angka beban render di pojok layar (draw call, segitiga, lampu, FPS) + window.__officeStats / __officeScene
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

export const STATS_ON = new URLSearchParams(location.search).get('stats') === '1'

export function Stats() {
  const { gl, scene } = useThree()
  const acc = useRef({ frames: 0, t: 0, ms: 0 })
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    gl.info.autoReset = false
    // pemeriksaan otomatis (posisi tulang dsb.) hanya di mode ?stats=1
    ;(window as unknown as { __officeScene: THREE.Scene }).__officeScene = scene
    // elemen DOM biasa (bukan <Html>) supaya tidak membuat root React tiap pembaruan
    const d = document.createElement('div')
    d.style.cssText = 'position:fixed;right:8px;bottom:8px;font:12px ui-monospace,monospace;color:#fff;background:#0009;padding:4px 8px;border-radius:6px;pointer-events:none;z-index:50'
    document.body.appendChild(d)
    box.current = d
    return () => {
      d.remove()
      gl.info.autoReset = true
    }
  }, [gl])
  useFrame((_, dt) => {
    const a = acc.current
    a.frames++
    a.t += dt
    if (a.t < 1) {
      gl.info.reset()
      return
    }
    let lights = 0
    let skinned = 0
    let meshes = 0
    scene.traverseVisible((o) => {
      if ((o as THREE.Light).isLight) lights++
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned++
      else if ((o as THREE.Mesh).isMesh) meshes++
    })
    const s = {
      fps: Math.round(a.frames / a.t), calls: gl.info.render.calls, tris: gl.info.render.triangles, lights, skinned, meshes,
      geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs?.length ?? 0,
      dpr: gl.getPixelRatio(),
    }
    ;(window as unknown as { __officeStats: typeof s }).__officeStats = s
    if (box.current) box.current.textContent = (`${s.fps} fps · ${s.calls} draw · ${(s.tris / 1e6).toFixed(2)}M tri · ${s.lights} lampu · ${s.skinned} karakter-mesh · dpr ${s.dpr}`)
    a.frames = 0
    a.t = 0
    gl.info.reset()
  })
  return null
}
