// Sambungan data live: SSE dari server lokal (hook Claude Code) atau simulasi di browser.
import type { OfficeConfig } from '../core/config.ts'
import { useOffice } from '../core/store.ts'
import { applyEvent, emptyState, tick, type LiveConfig, type LiveState } from './reducer.ts'
import { makeScenario } from './scenario.ts'

export function liveConfigFrom(cfg: OfficeConfig): LiveConfig {
  const roster = cfg.agents.map((a) => a.id)
  return { roster, main: cfg.live?.main ?? roster[0], mainByFolder: cfg.live?.mainByFolder, panicAt: cfg.live?.panicAt ?? 'major' }
}

let apiToken: string | null = null

/** Panggil API chat server (butuh mode Live tersambung). */
export async function chatApi(op: 'send' | 'approve' | 'stop' | 'close' | 'folder-map', body: object): Promise<{ convId?: string; ok?: boolean; error?: string }> {
  if (!apiToken) return { error: 'Server office belum tersambung (mode Live)' }
  try {
    const r = await fetch(`/api/chat/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-office-token': apiToken }, body: JSON.stringify(body) })
    return await r.json()
  } catch {
    return { error: 'Gagal menghubungi server office' }
  }
}

/** POST ke API office (mengambil token sendiri bila belum tersambung). */
export async function officeApi(path: string, body: object): Promise<{ ok?: boolean; error?: string; errors?: string[] }> {
  try {
    if (!apiToken) {
      const r = await fetch('/api/token', { cache: 'no-store' })
      if (!r.ok) return { error: 'Server office belum berjalan (jalankan: npm run office)' }
      apiToken = ((await r.json()) as { token: string }).token
    }
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-office-token': apiToken }, body: JSON.stringify(body) })
    return await r.json()
  } catch {
    return { error: 'Gagal menghubungi server office' }
  }
}

/** Mulai mode yang dipilih; mengembalikan fungsi penghenti. */
export function startLive(cfg: OfficeConfig, mode: 'live' | 'sim'): () => void {
  const set = useOffice.getState().setLive
  const lcfg = liveConfigFrom(cfg)
  if (mode === 'sim') return startSim(cfg, lcfg)

  let es: EventSource | null = null
  let stopped = false
  let retry: ReturnType<typeof setTimeout> | null = null
  set(null, lcfg, 'connecting')
  const connect = async () => {
    try {
      const r = await fetch('/api/token', { cache: 'no-store' })
      if (!r.ok) throw new Error('token')
      const { token } = (await r.json()) as { token: string }
      if (stopped) return
      es = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`)
      apiToken = token
      es.onmessage = (m) => {
        const msg = JSON.parse(m.data) as { type: string; data: LiveState; config: LiveConfig; chat: never; automation: never; folders: never; folderAgents: never }
        if (msg.type === 'state') {
          set(msg.data, msg.config, 'connected')
          useOffice.getState().setExtras(msg.chat ?? null, msg.automation ?? null, msg.folders, msg.folderAgents)
        }
      }
      es.onerror = () => {
        es?.close()
        set(useOffice.getState().live, undefined, 'offline')
        if (!stopped) retry = setTimeout(connect, 4000)
      }
    } catch {
      set(useOffice.getState().live, undefined, 'offline')
      if (!stopped) retry = setTimeout(connect, 5000)
    }
  }
  connect()
  return () => {
    stopped = true
    es?.close()
    if (retry) clearTimeout(retry)
  }
}

function startSim(cfg: OfficeConfig, lcfg: LiveConfig): () => void {
  const state = emptyState()
  const set = useOffice.getState().setLive
  const timers: ReturnType<typeof setTimeout>[] = []
  let stopped = false
  const publish = () => set({ ...state, version: state.version }, lcfg, 'sim')
  const mains = cfg.live?.mains ?? [lcfg.main]
  const run = () => {
    if (stopped) return
    let t = 0
    const teamOf = Object.fromEntries(cfg.agents.map((a) => [a.id, a.team ?? '']))
    for (const step of makeScenario(lcfg.roster, mains, Math.random, teamOf)) {
      t += step.wait
      timers.push(setTimeout(() => {
        applyEvent(state, { ...step.event, at: Date.now() }, lcfg)
        publish()
      }, t))
    }
    timers.push(setTimeout(run, t + 6000 + Math.random() * 6000))
  }
  publish()
  run()
  // skenario kedua berjalan bersamaan (orchestrator lain), supaya office lebih hidup
  timers.push(setTimeout(run, 9000))
  timers.push(setTimeout(run, 17000))
  const iv = setInterval(() => {
    if (tick(state, Date.now(), lcfg)) publish()
  }, 2000)
  return () => {
    stopped = true
    timers.forEach(clearTimeout)
    clearInterval(iv)
  }
}
