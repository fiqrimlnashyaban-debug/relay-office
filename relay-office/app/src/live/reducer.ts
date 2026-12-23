// Otak data live: event (dari hook Claude Code atau simulasi) -> status agent, tugas, komunikasi, log, tingkat error.
// Dipakai bersama oleh server (Node, type stripping) dan aplikasi (mode Simulasi). Tanpa dependensi.

export type Severity = 'info' | 'minor' | 'moderate' | 'major' | 'critical'
export const SEV_ORDER: Severity[] = ['info', 'minor', 'moderate', 'major', 'critical']
export type AgentLiveStatus = 'idle' | 'thinking' | 'working' | 'waiting' | 'done' | 'error'

/** Event yang sudah disaring hook (tanpa isi file, tanpa rahasia). */
export interface OfficeEvent {
  event: string // nama hook Claude Code atau 'Simulation'
  sessionId: string
  agentType?: string | null // nama sub-agent (mis. "whisky-builder")
  agentId?: string | null // id instance sub-agent
  tool?: string | null
  toolUseId?: string | null
  detail?: string | null // ringkasan aman: nama file, deskripsi perintah, kueri
  prompt?: string | null // potongan prompt pengguna (maks 140)
  task?: { to: string; text: string } | null // delegasi Task/Agent
  error?: string | null // baris pertama pesan error (maks 160)
  folder?: string | null // nama folder kerja (untuk memilih orchestrator)
  folderPath?: string | null // path lengkap folder kerja (hanya lokal)
  at: number // ms epoch
}

export interface LogLine { at: number; text: string; sev: Severity }
export interface AgentLive {
  id: string
  status: AgentLiveStatus
  activity: string // teks pendek untuk balon kata
  tool: string | null
  sev: Severity
  task: string | null
  updatedAt: number
  log: LogLine[]
  fails: number[] // waktu kegagalan terakhir (untuk eskalasi)
}
export interface TaskItem { id: string; from: string; to: string; text: string; status: 'running' | 'done' | 'failed'; startedAt: number; endedAt?: number }
export interface CommItem { at: number; from: string; to: string; text: string; kind: 'prompt' | 'delegate' | 'report' }
export interface FeedItem { at: number; agent: string; text: string; sev: Severity }

export interface LiveConfig {
  roster: string[] // id agent yang dikenal (dari config office)
  main: string // orchestrator default untuk sesi utama
  mainByFolder?: { match: string; agent: string }[]
  /** pemetaan dari pemilik: path folder (atau induknya) -> agent */
  folderMap?: { path: string; agent: string }[]
  panicAt?: Severity
}

export interface LiveState {
  agents: Record<string, AgentLive>
  tasks: TaskItem[]
  comms: CommItem[]
  feed: FeedItem[]
  sessions: Record<string, string> // sessionId -> agent utama
  subagents: Record<string, string> // agentId -> agent
  version: number
}

const MAX_LOG = 40
const MAX_LIST = 120
const TOOL_VERB: Record<string, string> = {
  Read: 'Membaca', Grep: 'Mencari', Glob: 'Mencari file', Edit: 'Mengubah', Write: 'Menulis', MultiEdit: 'Mengubah',
  NotebookEdit: 'Mengubah notebook', Bash: 'Menjalankan', WebFetch: 'Membuka web', WebSearch: 'Mencari di web',
  Task: 'Mendelegasikan', Agent: 'Mendelegasikan', Skill: 'Memakai skill', TodoWrite: 'Mencatat tugas',
}

export function emptyState(): LiveState {
  return { agents: {}, tasks: [], comms: [], feed: [], sessions: {}, subagents: {}, version: 0 }
}

export function sevAtLeast(a: Severity, b: Severity) {
  return SEV_ORDER.indexOf(a) >= SEV_ORDER.indexOf(b)
}

/** "whisky-builder" -> "whisky" bila ada di roster. */
export function mapAgentType(t: string | null | undefined, roster: string[]): string | null {
  if (!t) return null
  const s = t.toLowerCase()
  if (roster.includes(s)) return s
  const head = s.split(/[-_:\s]/)[0]
  if (roster.includes(head)) return head
  return roster.find((r) => s.includes(r)) ?? null
}

function mainFor(cfg: LiveConfig, folder?: string | null, folderPath?: string | null) {
  if (folderPath) {
    const best = (cfg.folderMap ?? []).filter((m) => folderPath === m.path || folderPath.startsWith(`${m.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0]
    if (best) return best.agent
  }
  const f = (folder ?? '').toLowerCase()
  const hit = cfg.mainByFolder?.find((m) => f.includes(m.match.toLowerCase()))
  return hit?.agent ?? cfg.main
}

function agentOf(s: LiveState, id: string, now: number): AgentLive {
  return (s.agents[id] ??= { id, status: 'idle', activity: '', tool: null, sev: 'info', task: null, updatedAt: now, log: [], fails: [] })
}

function pushLimited<T>(list: T[], item: T, max = MAX_LIST) {
  list.push(item)
  if (list.length > max) list.splice(0, list.length - max)
}

function log(a: AgentLive, at: number, text: string, sev: Severity = 'info') {
  pushLimited(a.log, { at, text, sev }, MAX_LOG)
}

/** Terapkan satu event. Mengubah state di tempat dan mengembalikannya. */
export function applyEvent(s: LiveState, e: OfficeEvent, cfg: LiveConfig): LiveState {
  const now = e.at
  const roster = cfg.roster
  // siapa pelakunya: sub-agent yang dikenal, atau orchestrator sesi ini
  let who: string | null = null
  if (e.agentId && s.subagents[e.agentId]) who = s.subagents[e.agentId]
  if (!who && e.agentType && e.event !== 'SubagentStart') who = mapAgentType(e.agentType, roster)
  const main = (s.sessions[e.sessionId] ??= mainFor(cfg, e.folder, e.folderPath))
  if (!who) who = main
  const a = agentOf(s, who, now)
  a.updatedAt = now

  switch (e.event) {
    case 'SessionStart':
      a.status = 'idle'
      log(a, now, 'Sesi dimulai')
      break
    case 'UserPromptSubmit': {
      a.status = 'thinking'
      a.activity = 'Berpikir…'
      const text = e.prompt || '(prompt)'
      pushLimited(s.comms, { at: now, from: 'Kamu', to: who, text, kind: 'prompt' })
      log(a, now, `Prompt: ${text}`)
      break
    }
    case 'PreToolUse': {
      // tetap panik selama tingkat error masih di atas ambang (pulih lewat tick bila tidak ada kegagalan baru)
      a.status = sevAtLeast(a.sev, cfg.panicAt ?? 'major') ? 'error' : 'working'
      a.tool = e.tool ?? null
      const verb = TOOL_VERB[e.tool ?? ''] ?? e.tool ?? 'Bekerja'
      a.activity = e.detail ? `${verb} ${e.detail}` : verb
      if ((e.tool === 'Task' || e.tool === 'Agent') && e.task) {
        const to = mapAgentType(e.task.to, roster) ?? e.task.to
        const id = e.toolUseId || `${now}-${to}`
        pushLimited(s.tasks, { id, from: who, to, text: e.task.text, status: 'running', startedAt: now })
        pushLimited(s.comms, { at: now, from: who, to, text: e.task.text, kind: 'delegate' })
        const t = agentOf(s, to, now)
        t.status = 'thinking'
        t.task = e.task.text
        t.activity = 'Menerima tugas'
        log(t, now, `Tugas dari ${who}: ${e.task.text}`)
      }
      log(a, now, a.activity)
      pushLimited(s.feed, { at: now, agent: who, text: a.activity, sev: 'info' })
      break
    }
    case 'PostToolUse':
      a.status = sevAtLeast(a.sev, cfg.panicAt ?? 'major') ? 'error' : 'working'
      // pulih perlahan: kegagalan lama dilupakan
      a.fails = a.fails.filter((t) => now - t < 120_000)
      if (!a.fails.length && a.sev !== 'info' && now - a.updatedAt >= 0) a.sev = stepDown(a.sev)
      if (e.tool === 'Task' || e.tool === 'Agent') finishTask(s, e.toolUseId, now, 'done')
      break
    case 'PostToolUseFailure': {
      a.fails = [...a.fails.filter((t) => now - t < 120_000), now]
      let sev: Severity = 'moderate'
      if (a.fails.length >= 3) sev = 'major'
      if (a.fails.length >= 6) sev = 'critical'
      if (/fatal|panic|segfault|oom|critical/i.test(e.error ?? '')) sev = 'critical'
      a.sev = maxSev(a.sev, sev)
      a.status = sevAtLeast(a.sev, cfg.panicAt ?? 'major') ? 'error' : 'working'
      const text = `Gagal: ${e.tool ?? 'alat'}${e.error ? ` — ${e.error}` : ''}`
      a.activity = text
      log(a, now, text, sev)
      pushLimited(s.feed, { at: now, agent: who, text, sev })
      break
    }
    case 'PermissionRequest':
    case 'Notification':
      a.status = 'waiting'
      a.activity = 'Menunggu izin'
      log(a, now, 'Menunggu persetujuan', 'minor')
      break
    case 'SubagentStart': {
      const id = mapAgentType(e.agentType, roster)
      if (id && e.agentId) {
        s.subagents[e.agentId] = id
        const t = agentOf(s, id, now)
        t.status = 'working'
        t.activity = 'Mulai bekerja'
        log(t, now, 'Mulai bekerja')
      }
      break
    }
    case 'SubagentStop': {
      const id = (e.agentId && s.subagents[e.agentId]) || mapAgentType(e.agentType, roster)
      if (id) {
        const t = agentOf(s, id, now)
        t.status = 'done'
        t.activity = 'Selesai'
        log(t, now, 'Selesai')
        const running = [...s.tasks].reverse().find((k) => k.to === id && k.status === 'running')
        if (running) {
          finishTask(s, running.id, now, 'done')
          pushLimited(s.comms, { at: now, from: id, to: running.from, text: 'Tugas selesai', kind: 'report' })
        }
        t.task = null
        if (e.agentId) delete s.subagents[e.agentId]
      }
      break
    }
    case 'Stop':
      a.status = 'done'
      a.activity = 'Selesai'
      log(a, now, 'Selesai menjawab')
      break
    case 'StopFailure':
      a.sev = maxSev(a.sev, 'major')
      a.status = 'error'
      a.activity = `Berhenti karena error${e.error ? `: ${e.error}` : ''}`
      log(a, now, a.activity, 'major')
      pushLimited(s.feed, { at: now, agent: who, text: a.activity, sev: 'major' })
      break
    case 'SessionEnd':
      a.status = 'idle'
      a.activity = ''
      break
    case 'Simulation':
      // simulasi lama: hanya status + aktivitas
      a.status = (e.detail as AgentLiveStatus) || 'working'
      break
  }
  s.version++
  return s
}

/** Dipanggil berkala: status selesai -> idle, error pulih bertahap bila tidak berulang. */
export function tick(s: LiveState, now: number, cfg: LiveConfig): boolean {
  let changed = false
  for (const a of Object.values(s.agents)) {
    if (a.status === 'done' && now - a.updatedAt > 20_000) {
      a.status = 'idle'
      a.activity = ''
      changed = true
    }
    if (a.sev !== 'info' && now - (a.fails.at(-1) ?? 0) > 120_000 && now - a.updatedAt > 20_000) {
      a.sev = stepDown(a.sev)
      a.updatedAt = now
      if (!sevAtLeast(a.sev, cfg.panicAt ?? 'major') && a.status === 'error') a.status = 'idle'
      changed = true
    }
    if ((a.status === 'working' || a.status === 'thinking') && now - a.updatedAt > 180_000) {
      a.status = 'idle'
      changed = true
    }
  }
  if (changed) s.version++
  return changed
}

function finishTask(s: LiveState, id: string | null | undefined, now: number, status: 'done' | 'failed') {
  const t = id ? s.tasks.find((k) => k.id === id) : undefined
  if (t && t.status === 'running') {
    t.status = status
    t.endedAt = now
  }
}

function maxSev(a: Severity, b: Severity): Severity {
  return sevAtLeast(a, b) ? a : b
}
function stepDown(a: Severity): Severity {
  return SEV_ORDER[Math.max(0, SEV_ORDER.indexOf(a) - 1)]
}
