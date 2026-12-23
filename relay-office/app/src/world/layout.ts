// Format template office (ditulis oleh blender/scripts/export_all.py).
// Aplikasi tidak pernah menulis koordinat sendiri: semuanya datang dari file ini.

export interface Bounds2 { minX: number; maxX: number; minZ: number; maxZ: number }
export interface Obstacle extends Bounds2 { id: string; height: number }
export interface Room extends Bounds2 { id: string; name: string }
export interface Slot {
  id: string
  room: string
  kind: string
  index: number
  pose: string
  position: [number, number, number]
  facing: [number, number]
  yaw: number
  approach?: [number, number, number]
}
export interface OfficeLayout {
  format: 'agent-office-layout'
  version: number
  template: string
  bounds: Bounds2
  nav: { cellSize: number; agentRadius: number }
  rooms: Room[]
  obstacles: Obstacle[]
  slots: Slot[]
  screens: string[]
  zones?: (Bounds2 & { id: string; kind: string })[]
}

export async function loadLayout(base: string): Promise<OfficeLayout> {
  const res = await fetch(`${base}/office_layout.json`)
  if (!res.ok) throw new Error(`office_layout.json tidak ditemukan di ${base}`)
  const layout = (await res.json()) as OfficeLayout
  if (layout.format !== 'agent-office-layout') throw new Error('format layout tidak dikenal')
  return layout
}

export function slotById(layout: OfficeLayout, id: string): Slot {
  const s = layout.slots.find((x) => x.id === id)
  if (!s) throw new Error(`slot ${id} tidak ada di template ${layout.template}`)
  return s
}
