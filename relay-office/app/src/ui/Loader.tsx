import { useProgress } from '@react-three/drei'

/** Layar tunggu selama model office & karakter diunduh. */
export function Loader() {
  const { active, progress } = useProgress()
  if (!active && progress >= 100) return null
  return (
    <div className="loader">
      <div className="loader-card">
        <div className="loader-title">Menyiapkan office…</div>
        <div className="loader-bar"><span style={{ width: `${Math.round(progress)}%` }} /></div>
        <div className="loader-pct">{Math.round(progress)}%</div>
      </div>
    </div>
  )
}
