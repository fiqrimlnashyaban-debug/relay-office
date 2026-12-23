import { Suspense, useEffect, useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { loadConfig, type OfficeConfig } from './core/config.ts'
import { loadLayout, type OfficeLayout } from './world/layout.ts'
import { NavGrid } from './world/nav.ts'
import { Office } from './scene/Office.tsx'
import { Agent } from './scene/Agent.tsx'
import { NavDebug } from './scene/NavDebug.tsx'
import { useOffice } from './core/store.ts'
import { Hud } from './ui/Hud.tsx'
import { Lighting, Effects, autoTime, type TimeOfDay } from './scene/Look.tsx'
import { CameraRig } from './scene/CameraRig.tsx'
import { Loader } from './ui/Loader.tsx'
import { Player } from './scene/Player.tsx'
import { Stats, STATS_ON } from './scene/Stats.tsx'
import { startLive } from './live/client.ts'
import { CharacterSelect } from './ui/CharacterSelect.tsx'
import { loadExtraClips } from './scene/clips.ts'

// ?fx=0 mematikan efek layar (untuk membandingkan / mesin lemah)
const NO_FX = new URLSearchParams(location.search).get('fx') === '0'

export default function App() {
  const [cfg, setCfg] = useState<OfficeConfig | null>(null)
  const [layout, setLayout] = useState<OfficeLayout | null>(null)
  const [error, setError] = useState<string | null>(null)
  const debug = useOffice((s) => s.debug)
  const agents = useOffice((s) => s.agents)
  const mode = useOffice((s) => s.mode)
  const timePick = useOffice((s) => s.time)
  const [clock, setClock] = useState(() => autoTime())
  useEffect(() => {
    const iv = setInterval(() => setClock(autoTime()), 60_000)
    return () => clearInterval(iv)
  }, [])
  const time: TimeOfDay = timePick === 'auto' ? clock : timePick
  // layar Pilih Karakter: otomatis bila tim belum dipilih, atau dibuka dari tombol "Atur tim"
  const [setupOpen, setSetupOpen] = useState(false)
  useEffect(() => {
    const open = () => setSetupOpen(true)
    window.addEventListener('office:setup', open)
    return () => window.removeEventListener('office:setup', open)
  }, [])

  useEffect(() => {
    loadConfig()
      .then(async (c) => {
        await loadExtraClips(c.animsExtra)
        const l = await loadLayout(c.template)
        for (const r of l.rooms) if (c.roomNames?.[r.id]) r.name = c.roomNames[r.id]
        setCfg(c)
        setLayout(l)
      })
      .catch((e) => setError(String(e)))
  }, [])

  const liveMode = useOffice((s) => s.liveMode)
  useEffect(() => (cfg ? startLive(cfg, liveMode) : undefined), [cfg, liveMode])

  const grid = useMemo(() => (layout ? new NavGrid(layout) : null), [layout])
  if (error) return <div className="error">Gagal memuat office: {error}</div>
  if (!cfg || !layout || !grid) return <div className="loading">Memuat office…</div>

  const showSetup = !!cfg.setup && (!cfg.teamReady || setupOpen)
  return (
    <>
      <Canvas frameloop={showSetup ? 'never' : 'always'} shadows="percentage" camera={{ fov: 35, near: 0.1, far: 300 }} dpr={[1, 1.5]} gl={{ antialias: false }}>
        <Lighting layout={layout} time={time} />
        <Suspense fallback={null}>
          <Office url={`${cfg.template}/office.glb`} time={time} wind={cfg.wind} />
          {cfg.agents.map((a) => (
            <Agent key={a.id} agent={a} cfg={cfg} layout={layout} grid={grid} />
          ))}
          {(cfg.npcs ?? []).map((a) => (
            <Agent key={a.id} agent={a} cfg={cfg} layout={layout} grid={grid} npc />
          ))}
        </Suspense>
        {debug && <NavDebug grid={grid} paths={Object.values(agents).map((a) => a.path)} />}
        {mode === 'walk' ? (
          <Suspense fallback={null}>
            <Player cfg={cfg} layout={layout} />
          </Suspense>
        ) : (
          <CameraRig layout={layout} />
        )}
        {!NO_FX && <Effects walk={mode === 'walk'} time={time} />}
        {STATS_ON && <Stats />}
      </Canvas>
      {!showSetup && <Hud cfg={cfg} layout={layout} />}
      {showSetup && <CharacterSelect cfg={cfg} layout={layout} onClose={cfg.teamReady ? () => setSetupOpen(false) : undefined} />}
      <Loader />
    </>
  )
}
