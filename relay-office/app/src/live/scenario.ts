// Skenario simulasi: rangkaian event mirip sesi Claude Code sungguhan (prompt -> delegasi -> alat -> error -> selesai).
// Dipakai tombol "Simulasi" di aplikasi dan scripts/simulate.mjs (lewat server). Tanpa dependensi.
import type { OfficeEvent } from './reducer.ts'

export interface Step { wait: number; event: Omit<OfficeEvent, 'at'> }

const PROMPTS = [
  'Tambahkan halaman pengaturan profil dan tesnya',
  'Perbaiki bug login yang kadang gagal di Safari',
  'Buat landing page promo akhir tahun',
  'Audit keamanan endpoint upload file',
  'Optimasi kecepatan halaman produk',
  'Rapikan tampilan dashboard admin',
]
const TASKS = [
  'Rancang struktur data & API', 'Bangun komponen UI', 'Tulis tes end-to-end', 'Review perubahan kode',
  'Cek keamanan input', 'Tulis teks halaman', 'Cek performa & aksesibilitas', 'Siapkan rilis',
]
const FILES = ['src/app/page.tsx', 'src/api/upload.ts', 'src/components/Form.tsx', 'tests/login.spec.ts', 'server/auth.ts',
  'styles/theme.css', 'README.md', 'src/lib/db.ts']
const CMDS = ['Jalankan tes', 'Build produksi', 'Cek lint', 'Jalankan migrasi', 'Instal dependensi']
const ERRORS = ['TypeError: Cannot read properties of undefined', 'Test failed: expected 200 got 500',
  'ECONNREFUSED 127.0.0.1:5432', 'Lint error: unused variable']

export function makeScenario(roster: string[], mains: string[], rnd: () => number = Math.random, teamOf?: Record<string, string>): Step[] {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
  const main = pick(mains.filter((m) => roster.includes(m)).length ? mains : roster)
  // anggota satu tim dengan orchestrator (bila data tim ada), selain itu semua roster
  const mates = teamOf ? roster.filter((r) => r !== main && teamOf[r] === teamOf[main]) : []
  const team = mates.length ? mates : roster.filter((r) => r !== main)
  const sessionId = `sim-${Math.floor(rnd() * 1e9)}`
  const steps: Step[] = []
  const ev = (wait: number, e: Omit<OfficeEvent, 'at' | 'sessionId'>) => steps.push({ wait, event: { sessionId, ...e } })
  ev(0, { event: 'UserPromptSubmit', prompt: pick(PROMPTS) })
  ev(1500, { event: 'PreToolUse', tool: 'Read', detail: pick(FILES) })
  ev(800, { event: 'PostToolUse', tool: 'Read' })
  const n = 2 + Math.floor(rnd() * 3)
  const chosen = [...team].sort(() => rnd() - 0.5).slice(0, n)
  chosen.forEach((who, i) => {
    const tu = `${sessionId}-t${i}`
    const aid = `${sessionId}-a${i}`
    ev(900, { event: 'PreToolUse', tool: 'Task', toolUseId: tu, detail: who, task: { to: who, text: pick(TASKS) } })
    ev(600, { event: 'SubagentStart', agentType: who, agentId: aid })
  })
  // tiap anggota bekerja bergantian
  const fails = rnd() < 0.55 ? pick(chosen) : null
  for (let round = 0; round < 5; round++) {
    chosen.forEach((who, i) => {
      const aid = `${sessionId}-a${i}`
      const tool = pick(['Read', 'Edit', 'Write', 'Bash', 'Grep'])
      const detail = tool === 'Bash' ? pick(CMDS) : pick(FILES)
      ev(700 + rnd() * 900, { event: 'PreToolUse', agentType: who, agentId: aid, tool, detail })
      if (who === fails && tool === 'Bash' && round >= 1) {
        ev(1200, { event: 'PostToolUseFailure', agentType: who, agentId: aid, tool, detail, error: pick(ERRORS) })
      } else if (who === fails && round >= 2 && round <= 3) {
        ev(1000, { event: 'PostToolUseFailure', agentType: who, agentId: aid, tool: 'Bash', detail: 'Jalankan tes', error: pick(ERRORS) })
      } else {
        ev(900, { event: 'PostToolUse', agentType: who, agentId: aid, tool })
      }
    })
  }
  chosen.forEach((who, i) => {
    ev(1500, { event: 'SubagentStop', agentType: who, agentId: `${sessionId}-a${i}` })
    ev(300, { event: 'PostToolUse', tool: 'Task', toolUseId: `${sessionId}-t${i}` })
  })
  ev(1500, { event: 'Stop' })
  return steps
}
