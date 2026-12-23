import { useMemo } from 'react'
import * as THREE from 'three'
import type { NavGrid, Vec2 } from '../world/nav.ts'

function PathLine({ pts }: { pts: Vec2[] }) {
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints(pts.map((v) => new THREE.Vector3(v.x, 0.03, v.z)))
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#00c8ff' }))
  }, [pts])
  return <primitive object={line} />
}

export function NavDebug({ grid, paths }: { grid: NavGrid; paths: Vec2[][] }) {
  const mesh = useMemo(() => {
    const cells: [number, number][] = []
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) if (grid.isBlocked(c, r)) cells.push([c, r])
    const geo = new THREE.PlaneGeometry(grid.cell * 0.92, grid.cell * 0.92)
    geo.rotateX(-Math.PI / 2)
    const m = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({ color: '#ff3b3b', transparent: true, opacity: 0.35, depthWrite: false }),
      cells.length,
    )
    const mat = new THREE.Matrix4()
    cells.forEach(([c, r], i) => {
      const p = grid.center(c, r)
      m.setMatrixAt(i, mat.makeTranslation(p.x, 0.012, p.z))
    })
    return m
  }, [grid])
  return (
    <group>
      <primitive object={mesh} />
      {paths.map((p, i) => (p.length > 1 ? <PathLine key={i} pts={p} /> : null))}
    </group>
  )
}
