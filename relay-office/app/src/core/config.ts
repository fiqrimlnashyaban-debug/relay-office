// Konfigurasi office: template, roster, dan rutinitas dibaca dari public/config/office.json.
// Tidak ada nama agent, ruangan, atau koordinat yang ditanam di kode.
import type { SetupConfig, TeamFile } from './team.ts'

/** Satu langkah rutinitas: ke slot tertentu, ATAU berkeliling ke titik acak di sebuah ruangan (room). */
export interface RoutineStep {
  slot?: string
  room?: string
  /** pilih acak satu slot KOSONG dari kelompok aktivitas (lihat OfficeConfig.pools) */
  pool?: string
  pose?: string
  dwell: number
}
export interface AgentConfig {
  id: string
  name: string
  character: string
  spawn: string
  routine: RoutineStep[]
  /** id tim (mis. "joyce", "luffy", "aiteam") untuk pengelompokan & simulasi */
  team?: string
  /** peran NPC (mis. "Satpam"); NPC tidak tampil di daftar agent dan tanpa label */
  role?: string
}
/** Titik tujuan pergelangan tangan.
 *  space "root": koordinat karakter (meter; x = kiri karakter, y = atas dari lantai, z = depan), mis. keyboard.
 *  space "thigh": di atas paha sendiri, `along` = 0..1 dari pangkal paha ke lutut, `lift` = jarak di atas permukaan. */
export interface HandRule {
  space: 'root' | 'thigh'
  left?: [number, number, number]
  right?: [number, number, number]
  along?: number
  lift?: number
  /** gerak tangan: naik-turun pergelangan (meter), mis. mengetik atau gerak tangan saat bicara */
  tap?: number
  /** kecepatan gerak tap (rad/detik, bawaan 13 = mengetik) */
  speed?: number
}
/** Goyangan angin untuk satu material (nama material glTF di template). */
export interface WindRule {
  /** geser maksimum di puncak (meter) */
  amp: number
  /** tinggi puncak dari lantai (meter); goyangan naik sebanding kuadrat tinggi */
  height: number
  /** kecepatan ayunan (rad/detik, bawaan 1.2) */
  speed?: number
  /** getar daun kecil (meter, bawaan 0.01) */
  flutter?: number
}
export interface OfficeConfig {
  template: string
  anims: string
  /** klip tambahan (JSON, mis. animasi Mixamo pembeli) yang menggantikan klip bawaan bernama sama */
  animsExtra?: string
  characters: string
  locomotion: { walk: string; idle: string; walkSpeed: number; turnSpeed: number; fade: number }
  agents: AgentConfig[]
  /** karakter latar (satpam, OB, karyawan...) dengan rutinitas sendiri, tidak terikat event agent */
  npcs?: AgentConfig[]
  /** ruang khusus tiap tim (id tim -> id ruangan); tim lain tidak masuk & tidak melewatinya */
  teamRooms?: Record<string, string[]>
  /** kelompok aktivitas: nama -> awalan id slot (mis. "SLOT_kitchen_eat_") */
  pools?: Record<string, string[]>
  /** pose slot -> nama klip bila berbeda (mis. eat -> sit) */
  poses?: Record<string, string>
  /** geser tinggi badan per pose (mis. swim turun ke air) dalam meter */
  poseOffsetY?: Record<string, number>
  /** posisi tangan per KLIP (setelah peta poses), diarahkan per karakter karena panjang lengan berbeda-beda */
  handTargets?: Record<string, HandRule>
  /** status otomasi konten pemilik (opsional; tanpa ini tab Otomasi disembunyikan) */
  automation?: Record<string, unknown>
  /** angin: material -> goyangan; `direction` = arah angin [x, z] dunia */
  wind?: { direction?: [number, number]; materials: Record<string, WindRule> }
  /** judul di panel (bawaan: New Claude Office) */
  title?: string
  /** nama tampilan ruangan (id ruangan -> nama), menimpa nama di layout template */
  roomNames?: Record<string, string>
  /** pemilihan karakter & tim oleh pembeli (layar Pilih Karakter); tidak ada = roster tetap dari `agents` */
  setup?: SetupConfig
  /** true bila tim sudah dipilih (diisi server dari team.json) */
  teamReady?: boolean
  /** tim tersimpan (untuk mengubah lagi di layar Pilih Karakter) */
  team?: TeamFile
  /** data live: orchestrator sesi utama, pemilihan per nama folder, ambang panik, kelompok slot saat panik */
  live?: {
    main?: string
    mains?: string[]
    mainByFolder?: { match: string; agent: string }[]
    panicAt?: 'minor' | 'moderate' | 'major' | 'critical'
    panicPool?: string
  }
  /** chat dari office: folder kerja yang boleh dipilih + folder bawaan per tim */
  chat?: { folders: { id: string; label: string; path: string }[]; teamFolder?: Record<string, string> }
  /** tautan cepat di panel (mis. dashboard konten lokal) */
  links?: { label: string; url: string }[]
  /** karakter yang dipakai saat mode Walk in (orang ketiga). Opsional. */
  player?: { character: string; walkSpeed?: number; runSpeed?: number }
}

export async function loadConfig(url = 'config/office.json'): Promise<OfficeConfig> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`konfigurasi ${url} tidak ditemukan`)
  const cfg = (await res.json()) as OfficeConfig
  // ?template=office-hq-v2 -> bandingkan versi template lain tanpa mengubah file config
  const t = new URLSearchParams(location.search).get('template')
  if (t && /^[a-z0-9-]+$/.test(t)) cfg.template = `templates/${t}`
  // ?anims=anims_own -> bandingkan paket animasi lain (mis. versi jual tanpa Mixamo)
  const an = new URLSearchParams(location.search).get('anims')
  if (an && /^[a-z0-9_-]+$/.test(an)) cfg.anims = `models/${an}.glb`
  return cfg
}
