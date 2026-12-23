// Chat ke agent dari office + kartu izin (selalu terlihat) + status otomasi konten.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { OfficeConfig } from '../core/config.ts'
import { useOffice, type Automation } from '../core/store.ts'
import { chatApi } from '../live/client.ts'

const hhmm = (t: number) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
const STATUS: Record<string, string> = { starting: 'menyiapkan…', working: 'bekerja', waiting: 'menunggu izin', idle: 'siap' }

export function ChatView({ cfg }: { cfg: OfficeConfig }) {
  const chat = useOffice((s) => s.chat)
  const focus = useOffice((s) => s.chatFocus)
  const liveStatus = useOffice((s) => s.liveStatus)
  const convs = useMemo(() => [...(chat?.convs ?? [])].sort((a, b) => b.updatedAt - a.updatedAt), [chat])
  const [active, setActive] = useState<string | null>(null)
  const [agent, setAgent] = useState(cfg.agents[0]?.id ?? '')
  const liveFolders = useOffice((s) => s.folders)
  const folderAgents = useOffice((s) => s.folderAgents)
  const folders = liveFolders.length ? liveFolders : (cfg.chat?.folders ?? []).map((f) => ({ id: f.id, label: f.label, hint: '', lastUsed: 0 }))
  const defaultFolder = (id: string) => {
    // folder yang dipetakan pemilik ke agent ini, lalu folder bawaan timnya, lalu folder terakhir dipakai
    const mapped = Object.entries(folderAgents).find(([, a]) => a === id)?.[0]
    const team = cfg.agents.find((a) => a.id === id)?.team ?? ''
    return mapped ?? cfg.chat?.teamFolder?.[team] ?? folders[0]?.id ?? ''
  }
  const [folder, setFolder] = useState(defaultFolder(agent))
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  // dibuka dari layar agent / kartu izin
  useEffect(() => {
    if (!focus) return
    if (focus.convId) setActive(focus.convId)
    else if (focus.agent) {
      setActive(null)
      setAgent(focus.agent)
      setFolder(defaultFolder(focus.agent))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n])

  const conv = convs.find((c) => c.id === active) ?? null
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' }) // jangan dikembalikan: di browser baru hasilnya Promise
  }, [conv?.messages.length])

  if (liveStatus !== 'connected') {
    return <div className="empty">Chat butuh server office (mode <b>Live</b>). Jalankan launcher di Desktop.</div>
  }

  const send = async () => {
    const t = text.trim()
    if (!t) return
    setErr('')
    const r = await chatApi('send', conv ? { convId: conv.id, text: t } : { agent, folder, text: t })
    if (r.error) return setErr(r.error)
    setText('')
    if (r.convId) setActive(r.convId)
  }

  return (
    <div className="chat">
      <div className="conv-tabs">
        {convs.map((c) => (
          <button key={c.id} className={c.id === active ? 'on' : ''} onClick={() => setActive(c.id)} title={c.folderLabel}>
            <span className={`dot ${c.status === 'working' || c.status === 'starting' ? 'on' : c.status === 'waiting' ? 'wait' : ''}`} />
            {c.agentName} · {c.folderLabel}
          </button>
        ))}
        <button className={active === null ? 'on' : ''} onClick={() => setActive(null)}>+ Baru</button>
      </div>

      {!conv && (
        <div className="new-conv">
          <label>Ke
            <select value={agent} onChange={(e) => { setAgent(e.target.value); setFolder(defaultFolder(e.target.value)) }}>
              {cfg.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>Folder
            <select value={folder} onChange={(e) => setFolder(e.target.value)}>
              {folders.map((f) => <option key={f.id} value={f.id} title={f.hint}>{f.label}</option>)}
            </select>
          </label>
          <div className="hint">Tugas baru = sesi Claude Code baru di folder itu. Beberapa tugas bisa berjalan bersamaan; hindari dua tugas di folder yang sama.</div>
        </div>
      )}

      {conv && (
        <div className="conv-head">
          <b>{conv.agentName}</b> · {conv.folderLabel}{conv.claudeAgent ? ` · ${conv.claudeAgent}` : ''}
          <span className="st">{STATUS[conv.status] ?? conv.status}</span>
          {conv.status !== 'idle' && <button onClick={() => chatApi('stop', { convId: conv.id })}>Hentikan</button>}
          <button onClick={() => { chatApi('close', { convId: conv.id }); setActive(null) }} title="Tutup percakapan">✕</button>
        </div>
      )}

      <div className="msgs">
        {conv?.messages.map((m, i) => (
          <div key={i} className={`m ${m.role}`}>
            {m.role === 'agent' || m.role === 'user' ? <div className="bubble-t">{m.text}</div> : <div className="line">{m.text}</div>}
            <span className="t">{hhmm(m.at)}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="composer">
        <textarea value={text} placeholder={conv ? `Balas ${conv.agentName}…` : `Tulis perintah untuk ${cfg.agents.find((a) => a.id === agent)?.name ?? 'agent'}…`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <button onClick={send} disabled={!text.trim()}>Kirim</button>
      </div>
      {err && <div className="note">{err}</div>}
    </div>
  )
}

/** Kartu izin: selalu tampil di atas (juga saat panel diperkecil / mode jalan). */
export function Approvals({ cfg }: { cfg: OfficeConfig }) {
  const approvals = useOffice((s) => s.chat?.approvals ?? NONE)
  const name = (id: string) => cfg.agents.find((a) => a.id === id)?.name ?? id
  if (!approvals.length) return null
  return (
    <div className="approvals">
      {approvals.slice(0, 3).map((a) => (
        <div key={a.id} className="approval">
          <div className="ap-head">🔐 <b>{name(a.agent)}</b> · {a.folderLabel} minta izin</div>
          <div className="ap-detail">{a.detail}</div>
          <div className="ap-actions">
            <button className="yes" onClick={() => chatApi('approve', { id: a.id, allow: true })}>Izinkan</button>
            <button className="no" onClick={() => chatApi('approve', { id: a.id, allow: false })}>Tolak</button>
            <button className="link" onClick={() => useOffice.getState().openChat({ convId: a.convId })}>Lihat chat</button>
          </div>
        </div>
      ))}
      {approvals.length > 3 && <div className="ap-more">+{approvals.length - 3} permintaan lain</div>}
    </div>
  )
}
const NONE: never[] = []

const FMT: Record<string, string> = { video: 'Video', carousel: 'Carousel', image: 'Gambar' }
function when(d: string | null) {
  if (!d) return ''
  const t = new Date(d)
  return Number.isNaN(t.getTime()) ? d : t.toLocaleString('id-ID', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

export function AutomationView({ a }: { a: Automation | null }) {
  if (!a) return <div className="empty">Status otomasi belum terbaca (butuh mode Live dan pengaturan "automation" di config).</div>
  const chip = (label: string, v: string, ok: boolean) => <span className={`chip ${ok ? 'ok' : 'off'}`}>{label}: {v}</span>
  return (
    <div className="auto">
      <div className="chips">
        {chip('Bridge', a.bridge, a.bridge !== 'mati')}
        {chip('n8n', a.n8n, a.n8n === 'nyala')}
        <a className="chip link" href={`${a.dashboard}/contents`} target="_blank" rel="noreferrer">↗ Dashboard</a>
      </div>
      <div className="sec">Menunggu bro ({a.needsOwner.length})</div>
      {a.needsOwner.length ? a.needsOwner.map((x, i) => (
        <a key={i} className="item" href={`${a.dashboard}/contents`} target="_blank" rel="noreferrer">
          <span className="tag warn">{x.status === 'script_review' ? 'Naskah' : 'Video'}</span>{x.title}
        </a>
      )) : <div className="empty">Tidak ada yang menunggu.</div>}
      {a.failed.length > 0 && <>
        <div className="sec err">Gagal posting ({a.failed.length})</div>
        {a.failed.map((x, i) => <div key={i} className="item"><span className="tag err">Gagal</span>{x.title}<span className="when">{when(x.due)}</span></div>)}
      </>}
      <div className="sec">Jadwal berikutnya</div>
      {a.next.length ? a.next.map((x, i) => (
        <div key={i} className="item"><span className="tag">{FMT[x.format] ?? x.format}</span>{x.title}<span className="when">{when(x.due)}</span></div>
      )) : <div className="empty">Belum ada jadwal.</div>}
      {a.youtube && <>
        <div className="sec">YouTube panjang</div>
        <div className="item">{Object.entries(a.youtube.by).map(([k, v]) => `${v} ${k}`).join(' · ')}</div>
        {a.youtube.ready.map((t, i) => <div key={i} className="item"><span className="tag">Siap direkam</span>{t}</div>)}
      </>}
      <div className="foot">Hanya membaca. Menyetujui & mengunggah tetap di dashboard. Diperbarui {hhmm(a.at)}.</div>
    </div>
  )
}

/** Pengaturan folder -> tim: siapa yang tampil bekerja saat sesi Claude Code berjalan di folder itu. */
export function FolderMapView({ cfg }: { cfg: OfficeConfig }) {
  const folders = useOffice((s) => s.folders)
  const folderAgents = useOffice((s) => s.folderAgents)
  const liveStatus = useOffice((s) => s.liveStatus)
  if (liveStatus !== 'connected') return <div className="empty">Butuh server office (mode Live).</div>
  const leads = cfg.agents.filter((a) => /orchestrator|lead/i.test(a.id) || ['joyce', 'luffy', 'nova'].includes(a.id))
  const others = cfg.agents.filter((a) => !leads.includes(a))
  return (
    <div className="fmap">
      <div className="hint">Saat bro bekerja di folder ini (dari Desktop, terminal, atau chat office), karakter yang dipilih tampil bekerja. "Otomatis" = ditebak dari nama folder.</div>
      {folders.map((f) => (
        <div key={f.id} className="frow" title={f.hint}>
          <div className="fname"><b>{f.label}</b><span>{f.hint}</span></div>
          <select value={folderAgents[f.id] ?? ''} onChange={(e) => chatApi('folder-map', { folder: f.id, agent: e.target.value || null })}>
            <option value="">Otomatis</option>
            <optgroup label="Pemimpin tim">{leads.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
            <optgroup label="Anggota">{others.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
          </select>
        </div>
      ))}
    </div>
  )
}
