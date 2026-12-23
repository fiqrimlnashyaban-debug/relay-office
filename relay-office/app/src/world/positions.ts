// Posisi terkini tiap karakter & pemain (ditulis tiap frame, dibaca kamera sinema, tombol E, sapaan).
export interface Pos { x: number; z: number; name: string; npc: boolean; anim?: string }
export const positions = new Map<string, Pos>()
export const player = { x: 0, z: 0, active: false }
// untuk pemeriksaan dari console browser
;(globalThis as unknown as { __officePositions: typeof positions }).__officePositions = positions
