// Teks status aktivitas (label di atas kepala + daftar di panel), dari pose dan jenis slot.
const BY_KIND: Record<string, string> = {
  arcade: 'Main game', billiard: 'Main biliar', foos: 'Main foosball', hockey: 'Main air hockey', pong: 'Main pingpong',
  view: 'Melihat pemandangan', chat: 'Ngobrol', reception: 'Berjaga', robot: 'Cek robot', check: 'Cek server',
  console: 'Memantau server', film: 'Syuting', record: 'Rekam video', shoot: 'Foto produk', pose: 'Sesi foto', bar: 'Minum di bar',
  wander: 'Berkeliling',
}
const BY_POSE: Record<string, string> = {
  typing: 'Mengetik', idle: 'Diam', walk: 'Berjalan', drink: 'Ngopi', eat: 'Makan', sit: 'Santai', sit_talk: 'Diskusi',
  cook: 'Memasak', swim: 'Berenang', lie: 'Rebahan', talk: 'Ngobrol', wave: 'Menyapa', clap: 'Tepuk tangan', spa: 'Berendam',
  beanbag: 'Santai', lowsit: 'Santai', view: 'Melihat pemandangan',
}

export function activityText(s: { mode: string; pose: string; kind?: string } | undefined): string {
  if (!s) return '…'
  if (s.mode === 'walk') return 'Berjalan'
  if (s.mode === 'slideIn') return 'Duduk'
  if (s.mode === 'slideOut') return 'Berdiri'
  if (s.kind === 'meeting' || s.kind === 'talk') return s.pose === 'sit_talk' ? 'Meeting' : 'Ngobrol'
  return (s.kind && BY_KIND[s.kind]) || BY_POSE[s.pose] || s.pose
}
