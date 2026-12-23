/** True bila tombol ditekan saat pengguna sedang mengetik (kolom teks, area chat, pilihan, atau teks yang bisa diedit),
 *  sehingga tombol pintas office (C, P, V, E, WASD, Spasi, panah) tidak ikut berjalan. */
export function isTyping(e: KeyboardEvent): boolean {
  if (e.isComposing) return true
  const el = (e.target as HTMLElement | null) ?? null
  const active = document.activeElement as HTMLElement | null
  return [el, active].some((n) => !!n && (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) || n.isContentEditable))
}
