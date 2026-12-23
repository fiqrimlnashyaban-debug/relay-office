// Tim pilihan pembeli (layar Pilih Karakter) -> roster office. Fungsi murni: dipakai server (menggabungkan team.json
// ke config saat disajikan) dan tes. Tidak ada nama orang/ruangan di sini; semuanya dari config `setup` + layout.
import type { AgentConfig, OfficeConfig, RoutineStep } from './config.ts'

export interface TeamMember {
  id: string
  name: string
  character: string
  role: string
  /** id peran dari setup.roles (atau "custom") */
  roleId?: string
  leader: boolean
  /** id ketua tim (untuk anggota); ketua = dirinya sendiri */
  team: string
}
export interface TeamFile {
  version: 1
  members: TeamMember[]
  /** ketua -> id ruangan tim (dari setup.rooms) */
  rooms: Record<string, string>
}
export interface SetupRoom {
  id: string
  label: string
  /** ruangan tambahan yang ikut milik tim (mis. ruang server) */
  extra?: string[]
}
export interface SetupRole {
  id: string
  label: string
  brief: string
}
export interface SetupConfig {
  /** jumlah orang yang direncanakan (diisi saat pemasangan) */
  count?: number
  /** karakter yang boleh dipilih (NPC tidak termasuk) */
  characters: string[]
  rooms: SetupRoom[]
  roles: SetupRole[]
  /** rutinitas agent; slot "$desk" = meja agent itu */
  routine: RoutineStep[]
  /** variasi kegiatan santai per agent (diputar bergantian) */
  leisure?: string[]
  spawn?: string
}

interface SlotLite {
  id: string
  room: string
  kind: string
  index: number
}

/** Nama -> id aman (huruf kecil a-z0-9), unik terhadap `taken`. */
export function slugId(name: string, taken: Set<string>): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20) || 'agent'
  let id = base
  for (let i = 2; taken.has(id); i++) id = `${base}${i}`
  return id
}

export function roleSlug(role: string): string {
  return role.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'agent'
}

/** Meja per ruangan (urut index). */
export function desksByRoom(slots: SlotLite[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const s of [...slots].filter((x) => x.kind === 'desk').sort((a, b) => a.index - b.index)) (out[s.room] ??= []).push(s.id)
  return out
}

/** Periksa tim; mengembalikan daftar masalah (kosong = valid). */
export function validateTeam(team: TeamFile, setup: SetupConfig, slots: SlotLite[]): string[] {
  const errs: string[] = []
  const desks = desksByRoom(slots)
  const ids = new Set<string>()
  const leaders = team.members.filter((m) => m.leader)
  if (!team.members.length) errs.push('Belum ada karakter yang dipilih.')
  if (!leaders.length) errs.push('Minimal satu ketua tim.')
  if (leaders.length > setup.rooms.length) errs.push(`Maksimal ${setup.rooms.length} ketua tim (jumlah ruang tim).`)
  const usedRooms = new Set<string>()
  for (const l of leaders) {
    const r = team.rooms[l.id]
    if (!r || !setup.rooms.some((x) => x.id === r)) errs.push(`Ruangan tim ${l.name} belum dipilih.`)
    else if (usedRooms.has(r)) errs.push('Satu ruangan hanya untuk satu tim.')
    else usedRooms.add(r)
  }
  const chars = new Set<string>()
  for (const m of team.members) {
    if (!/^[a-z0-9]{1,24}$/.test(m.id)) errs.push(`Id tidak valid: ${m.id}`)
    if (ids.has(m.id)) errs.push(`Nama ganda: ${m.name}`)
    ids.add(m.id)
    if (!m.name.trim()) errs.push('Ada karakter tanpa nama.')
    if (!m.role.trim()) errs.push(`${m.name}: tugas belum diisi.`)
    if (!setup.characters.includes(m.character)) errs.push(`${m.name}: karakter tidak tersedia.`)
    if (chars.has(m.character)) errs.push(`${m.name}: karakter sudah dipakai.`)
    chars.add(m.character)
    if (!m.leader && !leaders.some((l) => l.id === m.team)) errs.push(`${m.name}: pilih tim (ketua) dulu.`)
  }
  for (const l of leaders) {
    const n = team.members.filter((m) => m.team === l.id).length
    const cap = (desks[team.rooms[l.id]] ?? []).length
    if (cap && n > cap) errs.push(`Tim ${l.name}: ${n} orang, meja hanya ${cap}.`)
  }
  return errs
}

/** Gabungkan tim ke config: agents, teamRooms, orchestrator (ketua), karakter Walk in. */
export function applyTeam(cfg: OfficeConfig, team: TeamFile, slots: SlotLite[]): OfficeConfig {
  const setup = cfg.setup
  if (!setup) return cfg
  const desks = desksByRoom(slots)
  const leaders = team.members.filter((m) => m.leader)
  const leisure = setup.leisure?.length ? setup.leisure : ['leisure']
  const agents: AgentConfig[] = []
  for (const l of leaders) {
    const room = team.rooms[l.id]
    const list = [l, ...team.members.filter((m) => !m.leader && m.team === l.id)]
    list.forEach((m, i) => {
      const desk = (desks[room] ?? [])[i]
      const routine: RoutineStep[] = setup.routine.map((s, k) => {
        if (s.slot === '$desk') return desk ? { ...s, slot: desk } : { room, dwell: s.dwell }
        if (s.pool === '$leisure') return { ...s, pool: leisure[(i + k + agents.length) % leisure.length] }
        return { ...s }
      })
      agents.push({ id: m.id, name: m.name, character: m.character, spawn: setup.spawn ?? cfg.agents[0]?.spawn ?? '', routine, team: l.id })
    })
  }
  const teamRooms: Record<string, string[]> = {}
  for (const l of leaders) {
    const r = setup.rooms.find((x) => x.id === team.rooms[l.id])
    if (r) teamRooms[l.id] = [r.id, ...(r.extra ?? [])]
  }
  const roomNames: Record<string, string> = { ...(cfg.roomNames ?? {}) }
  for (const l of leaders) if (team.rooms[l.id]) roomNames[team.rooms[l.id]] = `Ruang Tim ${l.name}`
  return {
    ...cfg,
    roomNames,
    teamReady: true,
    team,
    agents,
    teamRooms,
    live: { ...(cfg.live ?? {}), main: leaders[0]?.id, mains: leaders.map((l) => l.id), mainByFolder: [] },
    player: { ...(cfg.player ?? { character: '' }), character: leaders[0]?.character ?? cfg.player?.character ?? '' },
  }
}
