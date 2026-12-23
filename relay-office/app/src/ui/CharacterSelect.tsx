// Layar Pilih Karakter (seperti di game): karakter tampil satu per satu (◀ ▶ / panah keyboard), beri nama + tugas,
// jadikan ketua tim atau anggota tim seseorang. Hasilnya dikirim ke server (team.json) lalu office dimuat ulang.
// Daftar karakter, ruang tim, dan daftar tugas berasal dari config `setup`; NPC tidak termasuk.
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { OfficeConfig } from '../core/config.ts'
import type { OfficeLayout } from '../world/layout.ts'
import { isTyping } from '../core/typing.ts'
import { slugId, validateTeam, desksByRoom, type TeamFile, type TeamMember } from '../core/team.ts'
import { clipsFor, armTuck } from '../scene/clips.ts'
import { officeApi } from '../live/client.ts'

function Preview({ cfg, id }: { cfg: OfficeConfig; id: string }) {
  const char = useGLTF(`${cfg.characters}/${id}.glb`)
  const anims = useGLTF(cfg.anims)
  const { camera } = useThree()
  const group = useRef<THREE.Group>(null)
  const { model, mixer, tuck } = useMemo(() => {
    const m = cloneSkinned(char.scene)
    m.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.frustumCulled = false
    })
    const mx = new THREE.AnimationMixer(m)
    const idle = clipsFor(anims.animations, anims.scene, m).find((c) => c.name === (cfg.locomotion.idle || 'idle'))
    if (idle) mx.clipAction(idle).play()
    return { model: m, mixer: mx, tuck: armTuck(m) }
  }, [char.scene, anims.animations, anims.scene, cfg.locomotion.idle])
  useEffect(() => {
    const box = new THREE.Box3().setFromObject(model)
    const h = Math.max(0.5, box.max.y - box.min.y)
    camera.position.set(0, h * 0.62, h * 2.25)
    camera.lookAt(0, h * 0.5, 0)
    return () => {
      mixer.stopAllAction()
    }
  }, [model, mixer, camera])
  useFrame((_, dt) => {
    mixer.update(dt)
    tuck?.()
    if (group.current) group.current.rotation.y += dt * 0.45
  })
  return (
    <group ref={group}>
      <primitive object={model} />
    </group>
  )
}

const blank = { name: '', roleId: '', roleText: '', leader: false, team: '', room: '' }

export function CharacterSelect({ cfg, layout, onClose }: { cfg: OfficeConfig; layout: OfficeLayout; onClose?: () => void }) {
  const setup = cfg.setup!
  const chars = setup.characters
  const [idx, setIdx] = useState(0)
  const [members, setMembers] = useState<TeamMember[]>(() => cfg.team?.members ?? [])
  const [rooms, setRooms] = useState<Record<string, string>>(() => cfg.team?.rooms ?? {})
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState<string | null>(null)
  const [msg, setMsg] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const current = chars[idx]
  const owner = members.find((m) => m.character === current)
  const leaders = members.filter((m) => m.leader)
  const desks = useMemo(() => desksByRoom(layout.slots), [layout.slots])
  const roleOf = (id: string) => setup.roles.find((r) => r.id === id)
  const roomLabel = (id: string) => setup.rooms.find((r) => r.id === id)?.label ?? id
  const target = setup.count ?? 0

  // tampilkan isian karakter yang sedang dilihat (bila sudah dipilih) supaya bisa diubah
  useEffect(() => {
    const m = members.find((x) => x.character === current)
    if (m) {
      setEditing(m.id)
      const known = setup.roles.find((r) => r.label === m.role)
      setForm({ name: m.name, roleId: m.roleId ?? (known ? known.id : 'custom'), roleText: known ? '' : m.role, leader: m.leader,
        team: m.leader ? '' : m.team, room: m.leader ? rooms[m.id] ?? '' : '' })
    } else {
      setEditing(null)
      setForm((f) => ({ ...blank, leader: false, team: f.team && leaders.some((l) => l.id === f.team) ? f.team : leaders[0]?.id ?? '' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return
      if (e.key === 'ArrowRight') setIdx((i) => (i + 1) % chars.length)
      if (e.key === 'ArrowLeft') setIdx((i) => (i - 1 + chars.length) % chars.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chars.length])

  const usedRooms = new Set(Object.entries(rooms).filter(([lid]) => lid !== editing && leaders.some((l) => l.id === lid)).map(([, r]) => r))
  const teamSize = (lid: string) => members.filter((m) => m.team === lid).length
  const cap = (lid: string) => (desks[rooms[lid]] ?? []).length

  const commit = () => {
    const name = form.name.trim()
    const role = form.roleId === 'custom' ? form.roleText.trim() : roleOf(form.roleId)?.label ?? ''
    const errs: string[] = []
    if (!name) errs.push('Isi nama dulu.')
    if (!role) errs.push('Pilih atau tulis tugasnya.')
    if (form.leader && !form.room) errs.push('Pilih ruangan untuk tim ini.')
    if (!form.leader && !form.team) errs.push(leaders.length ? 'Pilih masuk tim siapa.' : 'Buat ketua tim dulu (centang "Ketua tim").')
    if (!form.leader && form.team && !editing && cap(form.team) && teamSize(form.team) >= cap(form.team)) errs.push('Meja di tim itu sudah penuh.')
    if (errs.length) return setMsg(errs)
    const taken = new Set(members.filter((m) => m.id !== editing).map((m) => m.id))
    const id = editing && members.find((m) => m.id === editing)?.name === name ? editing : slugId(name, taken)
    const m: TeamMember = { id, name, character: current, role, roleId: form.roleId || undefined, leader: form.leader, team: form.leader ? id : form.team }
    let next = members.filter((x) => x.id !== editing)
    // ketua diganti id/namanya: anggota ikut pindah
    if (editing && editing !== id) next = next.map((x) => (x.team === editing ? { ...x, team: id } : x))
    // dulu ketua, sekarang bukan: anggotanya dilepas
    if (editing && !form.leader) next = next.map((x) => (x.team === editing || x.team === id ? { ...x, team: '' } : x))
    next.push(m)
    const r = { ...rooms }
    if (editing) delete r[editing]
    if (form.leader) r[id] = form.room
    setMembers(next)
    setRooms(r)
    setEditing(id)
    setMsg([])
    // lanjut ke karakter berikutnya yang belum dipilih
    const used = new Set(next.map((x) => x.character))
    for (let k = 1; k <= chars.length; k++) {
      const j = (idx + k) % chars.length
      if (!used.has(chars[j])) {
        setIdx(j)
        break
      }
    }
  }

  const remove = (id: string) => {
    setMembers(members.filter((m) => m.id !== id).map((m) => (m.team === id ? { ...m, team: '' } : m)))
    const r = { ...rooms }
    delete r[id]
    setRooms(r)
    if (editing === id) {
      setEditing(null)
      setForm(blank)
    }
  }

  const save = async () => {
    const team: TeamFile = { version: 1, members, rooms }
    const errs = validateTeam(team, setup, layout.slots)
    if (errs.length) return setMsg(errs)
    setSaving(true)
    const r = await officeApi('/api/setup/team', team)
    setSaving(false)
    if (!r.ok) return setMsg(r.errors ?? [r.error ?? 'Gagal menyimpan'])
    location.reload()
  }

  return (
    <div className="cs">
      <div className="cs-stage">
        <Canvas camera={{ fov: 30, near: 0.05, far: 50 }} dpr={[1, 1.5]}>
          <hemisphereLight args={['#fff7ea', '#7a8796', 1.6]} />
          <directionalLight position={[2, 4, 3]} intensity={2.2} />
          <Suspense fallback={null}>
            <Preview key={current} cfg={cfg} id={current} />
          </Suspense>
        </Canvas>
        <button className="cs-nav left" onClick={() => setIdx((idx - 1 + chars.length) % chars.length)} aria-label="Karakter sebelumnya">◀</button>
        <button className="cs-nav right" onClick={() => setIdx((idx + 1) % chars.length)} aria-label="Karakter berikutnya">▶</button>
        <div className="cs-count">Karakter {idx + 1} / {chars.length}{owner ? ` · dipakai ${owner.name}` : ''}</div>
      </div>

      <div className="cs-panel">
        <div className="cs-head">
          <div>
            <div className="cs-title">Pilih tim kamu</div>
            <div className="cs-sub">{members.length}{target ? ` dari ${target}` : ''} orang dipilih</div>
          </div>
          {onClose && <button className="cs-x" onClick={onClose} aria-label="Tutup">×</button>}
        </div>

        <label>Nama
          <input value={form.name} maxLength={40} placeholder="mis. Eve" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>Tugas
          <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
            <option value="">— pilih tugas —</option>
            {setup.roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            <option value="custom">Lainnya (tulis sendiri)</option>
          </select>
        </label>
        {form.roleId === 'custom' && (
          <label>Tugas lainnya
            <input value={form.roleText} maxLength={120} placeholder="mis. Analis data penjualan" onChange={(e) => setForm({ ...form, roleText: e.target.value })} />
          </label>
        )}
        {form.roleId && form.roleId !== 'custom' && <div className="cs-brief">{roleOf(form.roleId)?.brief}</div>}

        <label className="cs-check">
          <input type="checkbox" checked={form.leader} onChange={(e) => setForm({ ...form, leader: e.target.checked })} />
          Ketua tim
        </label>
        {form.leader ? (
          <label>Ruangan tim
            <select value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })}>
              <option value="">— pilih ruangan —</option>
              {setup.rooms.map((r) => (
                <option key={r.id} value={r.id} disabled={usedRooms.has(r.id)}>{r.label} · {(desks[r.id] ?? []).length} meja{usedRooms.has(r.id) ? ' (dipakai)' : ''}</option>
              ))}
            </select>
          </label>
        ) : (
          <label>Masuk tim
            <select value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })}>
              <option value="">{leaders.length ? '— pilih ketua —' : 'belum ada ketua tim'}</option>
              {leaders.filter((l) => l.id !== editing).map((l) => (
                <option key={l.id} value={l.id}>Tim {l.name} ({teamSize(l.id)}/{cap(l.id) || '?'})</option>
              ))}
            </select>
          </label>
        )}

        <button className="cs-primary" onClick={commit}>{editing ? 'Simpan perubahan' : 'Pakai karakter ini'}</button>
        {editing && <button className="cs-ghost" onClick={() => remove(editing)}>Lepas karakter ini</button>}
        {msg.length > 0 && <div className="cs-msg">{msg.map((m) => <div key={m}>{m}</div>)}</div>}

        <div className="cs-teams">
          {leaders.map((l) => (
            <div key={l.id} className="cs-team">
              <div className="cs-team-h">Tim {l.name} · {roomLabel(rooms[l.id] ?? '')}</div>
              {members.filter((m) => m.team === l.id).map((m) => (
                <button key={m.id} className={m.character === current ? 'on' : ''} onClick={() => setIdx(chars.indexOf(m.character))}>
                  {m.leader ? '★ ' : ''}{m.name} <span>{m.role}</span>
                </button>
              ))}
            </div>
          ))}
          {members.some((m) => !m.leader && !leaders.some((l) => l.id === m.team)) && (
            <div className="cs-team">
              <div className="cs-team-h">Belum masuk tim</div>
              {members.filter((m) => !m.leader && !leaders.some((l) => l.id === m.team)).map((m) => (
                <button key={m.id} onClick={() => setIdx(chars.indexOf(m.character))}>{m.name} <span>{m.role}</span></button>
              ))}
            </div>
          )}
        </div>

        <button className="cs-save" disabled={saving || !members.length} onClick={save}>{saving ? 'Menyimpan…' : 'Selesai & masuk office'}</button>
      </div>
    </div>
  )
}
