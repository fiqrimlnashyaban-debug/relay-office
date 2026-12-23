// Antarmuka di atas kanvas: mode, waktu, tab ruangan, panel agent/tugas/alat (kiri), komunikasi (kanan),
// layar terminal agent (tombol E), petunjuk mode jalan.
import { useEffect, useState } from 'react'
import type { OfficeConfig } from '../core/config.ts'
import type { OfficeLayout } from '../world/layout.ts'
import { useOffice } from '../core/store.ts'
import { isTyping } from '../core/typing.ts'
import { activityText } from '../core/activity.ts'
import { SEV_ORDER, type AgentLive, type Severity } from '../live/reducer.ts'
import { ChatView, Approvals, AutomationView, FolderMapView } from './Chat.tsx'

const SEV_LABEL: Record<Severity, string> = { info: 'info', minor: 'ringan', moderate: 'sedang', major: 'berat', critical: 'kritis' }
const STATUS_LABEL: Record<string, string> = { idle: 'Idle', thinking: 'Berpikir', working: 'Bekerja', waiting: 'Menunggu izin', done: 'Selesai', error: 'Error' }
const NO_COMMS: never[] = []
// preferensi tampilan per browser (aman bila localStorage tidak tersedia)
function usePref(key: string, init: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState<boolean>(() => {
    try {
      const x = localStorage.getItem('office:' + key)
      return x === null ? init : x === '1'
    } catch {
      return init
    }
  })
  return [v, (nv: boolean) => {
    setV(nv)
    try {
      localStorage.setItem('office:' + key, nv ? '1' : '0')
    } catch {
      /* abaikan */
    }
  }]
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function Hud({ cfg, layout }: { cfg: OfficeConfig; layout: OfficeLayout }) {
  const st = useOffice()
  const { mode, setMode, time, setTime, focus, setFocus, panels, setPanels, cinema, setCinema } = st
  const names: Record<string, string> = Object.fromEntries(cfg.agents.map((a) => [a.id, a.name]))
  const nm = (id: string) => names[id] ?? id

  // C = kamera sinema (overview), P = panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return
      const s = useOffice.getState()
      if (e.code === 'KeyC' && s.mode === 'overview') s.setCinema(!s.cinema)
      if (e.code === 'KeyP') s.setPanels(!s.panels)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <div className="modes">
        <button className={mode === 'overview' ? 'on' : ''} onClick={() => setMode('overview')}>Overview</button>
        <button className={mode === 'walk' ? 'on' : ''} onClick={() => { setCinema(false); setMode('walk') }}>Walk in</button>
        {cfg.setup && <button onClick={() => window.dispatchEvent(new Event('office:setup'))}>👥 Atur tim</button>}
        <span className="sep-v" />
        {(['day', 'sunset', 'night', 'auto'] as const).map((t) => (
          <button key={t} className={time === t ? 'on' : ''} onClick={() => setTime(t)}>
            {{ day: 'Siang', sunset: 'Sunset', night: 'Malam', auto: 'Otomatis' }[t]}
          </button>
        ))}
        <span className="sep-v" />
        {mode === 'overview' && <button className={cinema ? 'on' : ''} title="Kamera sinema (C)" onClick={() => setCinema(!cinema)}>Sinema</button>}
        <button className={panels ? 'on' : ''} title="Panel (P)" onClick={() => setPanels(!panels)}>Panel</button>
      </div>

      {mode === 'walk' && <WalkHints names={names} />}

      <RoomPicker layout={layout} />

      {panels && mode === 'overview' && <LeftPanel cfg={cfg} layout={layout} nm={nm} />}
      {panels && mode === 'overview' && <CommsPanel nm={nm} cfg={cfg} />}
      <Approvals cfg={cfg} />
      <Terminal nm={nm} />
    </>
  )
}

/** Pemilih ruangan ringkas: satu tombol, daftar ruangan muncul saat dibuka. */
function RoomPicker({ layout }: { layout: OfficeLayout }) {
  const focus = useOffice((s) => s.focus)
  const [open, setOpen] = useState(false)
  const pick = (id: string | null) => {
    const s = useOffice.getState()
    s.setCinema(false)
    s.setFocus(id)
    setOpen(false)
  }
  const current = focus ? layout.rooms.find((r) => r.id === focus)?.name ?? focus : 'Semua ruangan'
  return (
    <div className="rooms">
      <button className="rooms-btn" onClick={() => setOpen(!open)}>📍 {current} <span className="chev">{open ? '▴' : '▾'}</span></button>
      {open && (
        <div className="rooms-menu">
          <button className={focus === null ? 'on' : ''} onClick={() => pick(null)}>Semua ruangan</button>
          {layout.rooms.map((r) => (
            <button key={r.id} className={focus === r.id ? 'on' : ''} onClick={() => pick(r.id)}>{r.name}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function WalkHints({ names }: { names: Record<string, string> }) {
  const third = useOffice((s) => s.walkThird)
  const locked = useOffice((s) => s.walkLocked)
  const near = useOffice((s) => s.near)
  const terminal = useOffice((s) => s.terminal)
  return (
    <>
      {!third && <div className="crosshair" />}
      {!locked && !terminal && <div className="walk-hint">Klik layar untuk melihat sekeliling · WASD untuk berjalan</div>}
      {near && !terminal && <div className="near-hint">Tekan <kbd>E</kbd> untuk melihat layar {names[near] ?? near}</div>}
      <div className="keys">
        <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>jalan</span>
        <span><kbd>Shift</kbd>lari</span>
        <span><kbd>Spasi</kbd>lompat</span>
        <span><kbd>V</kbd>{third ? 'orang pertama' : 'orang ketiga'}</span>
        <span><kbd>E</kbd>layar agent</span>
        <span><kbd>Esc</kbd>lepas mouse</span>
      </div>
    </>
  )
}

function LeftPanel({ cfg, layout, nm }: { cfg: OfficeConfig; layout: OfficeLayout; nm: (id: string) => string }) {
  const [tab, setTab] = useState<'agent' | 'tugas' | 'alat' | 'otomasi'>('agent')
  const automation = useOffice((s) => s.automation)
  const live = useOffice((s) => s.live)
  const liveStatus = useOffice((s) => s.liveStatus)
  const liveMode = useOffice((s) => s.liveMode)
  const setLiveMode = useOffice((s) => s.setLiveMode)
  const agents = useOffice((s) => s.agents)
  const debug = useOffice((s) => s.debug)
  const setDebug = useOffice((s) => s.setDebug)
  const la = live?.agents ?? {}
  const active = Object.values(la).filter((a) => ['thinking', 'working', 'waiting'].includes(a.status)).length
  const tasks = live?.tasks ?? []
  const running = tasks.filter((t) => t.status === 'running').length
  const done = tasks.filter((t) => t.status === 'done').length
  const progress = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  const sevCount = (lv: Severity) => Object.values(la).filter((a) => a.sev === lv).length
  const badge = { connecting: ['menyambung…', 'wait'], connected: ['Live', 'ok'], offline: ['Offline', 'off'], sim: ['Simulasi', 'sim'] }[liveStatus]
  const [min, setMin] = usePref('leftMin', false)
  const links = cfg.links ?? []

  if (min) {
    return (
      <div className="panel left mini" onClick={() => setMin(false)} title="Buka panel">
        <span className={`badge ${badge[1]}`}>● {badge[0]}</span>
        <span className="mini-stat"><b>{active}</b> aktif</span>
        <span className="mini-stat"><b>{running}</b> berjalan</span>
        {Object.values(la).some((a) => a.status === 'error') && <span className="mini-stat err">⚠ error</span>}
        {!!automation?.needsOwner.length && <span className="mini-stat warn">📋 {automation.needsOwner.length} menunggu</span>}
        {!!automation?.failed.length && <span className="mini-stat err">✕ {automation.failed.length} gagal posting</span>}
        <span className="chev">▸</span>
      </div>
    )
  }

  return (
    <div className="panel left">
      <div className="panel-head">
        <div>
          <div className="hud-title">{cfg.title ?? 'New Claude Office'}</div>
          <div className="hud-sub">{layout.rooms.length} ruangan · {layout.slots.length} titik aktivitas</div>
        </div>
        <span className={`badge ${badge[1]}`}>● {badge[0]}</span>
        <button className="icon" title="Perkecil" onClick={() => setMin(true)}>–</button>
      </div>
      {links.length > 0 && (
        <div className="links">
          {links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer">↗ {l.label}</a>
          ))}
        </div>
      )}
      <div className="seg">
        <button className={liveMode === 'live' ? 'on' : ''} onClick={() => setLiveMode('live')}>Live</button>
        <button className={liveMode === 'sim' ? 'on' : ''} onClick={() => setLiveMode('sim')}>Simulasi</button>
      </div>
      {liveMode === 'live' && liveStatus === 'offline' && (
        <div className="note">Server belum jalan. Jalankan <code>npm run office</code> di folder project, atau coba <b>Simulasi</b>.</div>
      )}
      <div className="cards">
        <div><b>{active}</b><span>Agent aktif</span></div>
        <div><b>{running}</b><span>Tugas berjalan</span></div>
        <div><b>{done}</b><span>Tugas selesai</span></div>
        <div><b>{progress}%</b><span>Progres</span></div>
      </div>
      <div className="sevrow">
        {SEV_ORDER.slice(1).reverse().map((lv) => (
          <span key={lv} className={`sev ${lv}`}>● {sevCount(lv)} {SEV_LABEL[lv]}</span>
        ))}
      </div>
      <div className="seg small">
        <button className={tab === 'agent' ? 'on' : ''} onClick={() => setTab('agent')}>Agent</button>
        <button className={tab === 'tugas' ? 'on' : ''} onClick={() => setTab('tugas')}>Tugas</button>
        <button className={tab === 'alat' ? 'on' : ''} onClick={() => setTab('alat')}>Alat</button>
        {cfg.automation && (
          <button className={tab === 'otomasi' ? 'on' : ''} onClick={() => setTab('otomasi')}>
            Otomasi{automation?.needsOwner.length ? <span className="count">{automation.needsOwner.length}</span> : null}
          </button>
        )}
      </div>
      <div className="list">
        {tab === 'agent' && cfg.agents.map((a) => {
          const l: AgentLive | undefined = la[a.id]
          const busy = l && ['thinking', 'working', 'waiting'].includes(l.status)
          const text = l && l.status !== 'idle' ? `${STATUS_LABEL[l.status]}${l.activity ? ` · ${l.activity}` : ''}` : activityText(agents[a.id])
          return (
            <div key={a.id} className="row" onClick={() => useOffice.getState().setTerminal(a.id)} title="Lihat layar agent">
              <span className={`dot ${l?.status === 'error' ? 'err' : busy ? 'on' : ''}`} style={l && l.sev !== 'info' ? { background: `var(--sev-${l.sev})` } : undefined} />
              <b>{a.name}</b>
              <span className="status">{text}</span>
            </div>
          )
        })}
        {tab === 'otomasi' && <AutomationView a={automation} />}
        {tab === 'tugas' && (tasks.length ? [...tasks].reverse().slice(0, 40).map((t) => (
          <div key={t.id} className="row task">
            <span className={`tstate ${t.status}`}>{t.status === 'running' ? '⏳' : t.status === 'done' ? '✓' : '✕'}</span>
            <span><b>{nm(t.from)}</b> → <b>{nm(t.to)}</b>: {t.text}</span>
            <span className="time">{hhmm(t.startedAt)}{t.endedAt ? ` · ${Math.round((t.endedAt - t.startedAt) / 1000)} dtk` : ''}</span>
          </div>
        )) : <div className="empty">Belum ada tugas.</div>)}
        {tab === 'alat' && ((live?.feed.length ?? 0) ? [...live!.feed].reverse().slice(0, 60).map((f, i) => (
          <div key={i} className={`row feed sev-${f.sev}`}>
            <span className="time">{hhmm(f.at)}</span>
            <b>{nm(f.agent)}</b>
            <span>{f.text}</span>
          </div>
        )) : <div className="empty">Belum ada aktivitas alat.</div>)}
      </div>
      <button className="ghost" onClick={() => setDebug(!debug)}>{debug ? 'Sembunyikan grid' : 'Tampilkan grid'}</button>
    </div>
  )
}

function CommsPanel({ nm, cfg }: { nm: (id: string) => string; cfg: OfficeConfig }) {
  const comms = useOffice((s) => s.live?.comms ?? NO_COMMS)
  const chat = useOffice((s) => s.chat)
  const focus = useOffice((s) => s.chatFocus)
  const [min, setMin] = usePref('rightMin', true)
  const [tab, setTab] = useState<'chat' | 'kom' | 'folder'>('chat')
  useEffect(() => {
    if (focus) {
      setMin(false)
      setTab('chat')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n])
  const busy = chat?.convs.filter((c) => c.status === 'working' || c.status === 'starting').length ?? 0
  const waiting = chat?.approvals.length ?? 0
  if (min) {
    return (
      <div className="panel right mini" onClick={() => setMin(false)} title="Buka chat & komunikasi">
        <span>💬 Chat</span>
        {busy > 0 && <span className="mini-stat"><b>{busy}</b> bekerja</span>}
        {waiting > 0 && <span className="count">{waiting} izin</span>}
        <span className="chev">◂</span>
      </div>
    )
  }
  return (
    <div className="panel right">
      <div className="panel-head">
        <div className="seg small" style={{ flex: 1 }}>
          <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Chat</button>
          <button className={tab === 'kom' ? 'on' : ''} onClick={() => setTab('kom')}>Komunikasi</button>
          <button className={tab === 'folder' ? 'on' : ''} onClick={() => setTab('folder')}>Folder</button>
        </div>
        <button className="icon" title="Perkecil" onClick={() => setMin(true)}>–</button>
      </div>
      {tab === 'folder' ? <div className="list"><FolderMapView cfg={cfg} /></div> : tab === 'chat' ? <ChatView cfg={cfg} /> : (
        <div className="list">
          {comms.length ? [...comms].reverse().slice(0, 50).map((c, i) => (
            <div key={i} className={`msg ${c.kind}`}>
              <div className="who"><b>{c.from === 'Kamu' ? 'Kamu' : nm(c.from)}</b> → <b>{nm(c.to)}</b><span className="time">{hhmm(c.at)}</span></div>
              <div className="text">{c.text}</div>
            </div>
          )) : <div className="empty">Belum ada pesan.</div>}
        </div>
      )}
    </div>
  )
}

function Terminal({ nm }: { nm: (id: string) => string }) {
  const id = useOffice((s) => s.terminal)
  const a = useOffice((s) => (s.terminal ? s.live?.agents[s.terminal] : undefined))
  const close = () => useOffice.getState().setTerminal(null)
  useEffect(() => {
    if (!id) return
    const onKey = (e: KeyboardEvent) => e.code === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [id])
  if (!id) return null
  return (
    <div className="terminal-wrap" onClick={close}>
      <div className="terminal" onClick={(e) => e.stopPropagation()}>
        <div className="term-head">
          <span className="lights"><i /><i /><i /></span>
          <b>{nm(id)}</b>
          <span className="term-status">{a ? `${STATUS_LABEL[a.status]}${a.sev !== 'info' ? ` · error ${SEV_LABEL[a.sev]}` : ''}` : 'Belum ada data live'}</span>
          <button onClick={() => useOffice.getState().openChat({ agent: id })}>💬 Chat dengan {nm(id)}</button>
          <button onClick={close}>Tutup (Esc)</button>
        </div>
        {a?.task && <div className="term-task">Tugas: {a.task}</div>}
        <pre className="term-body">
          {a?.log.length ? a.log.map((l, i) => (
            <div key={i} className={`sev-${l.sev}`}><span className="time">{hhmm(l.at)}</span> {l.text}</div>
          )) : <div className="muted">$ menunggu aktivitas…</div>}
          <div className="cursor">▋</div>
        </pre>
      </div>
    </div>
  )
}
