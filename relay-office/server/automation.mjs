// Status otomasi konten (HANYA BACA): database dashboard konten, antrean YouTube panjang, kesehatan bridge & n8n.
// Tidak menulis, tidak memanggil endpoint yang mengubah apa pun. Lokasi diatur di office.json -> "automation".
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const LABEL = {
  planned: "Direncanakan", script_review: "Naskah menunggu review", ready_for_review: "Video menunggu persetujuan",
  approved: "Disetujui", scheduled: "Terjadwal", publishing: "Sedang diposting", published: "Tayang", publish_failed: "Gagal posting",
};

async function ping(url, ms = 2000) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    const ct = r.headers.get("content-type") || "";
    return { up: r.ok || r.status < 500, json: ct.includes("json") ? await r.json() : null };
  } catch {
    return { up: false, json: null };
  }
}

export async function readAutomation(cfg) {
  if (!cfg) return null;
  const out = { at: Date.now(), dashboard: cfg.dashboard, bridge: "mati", n8n: "mati", counts: {}, needsOwner: [], failed: [], next: [], youtube: null };
  const [bridge, n8n] = await Promise.all([ping(`${cfg.dashboard}/health`), cfg.n8n ? ping(cfg.n8n) : { up: false }]);
  if (bridge.up) out.bridge = bridge.json?.busy ? "sibuk" : "siap";
  if (n8n.up) out.n8n = "nyala";

  if (cfg.db && existsSync(cfg.db)) {
    let db;
    try {
      db = new DatabaseSync(cfg.db, { readOnly: true });
      for (const r of db.prepare("select status, count(*) n from items group by status").all()) out.counts[r.status] = r.n;
      const pick = (sql, ...args) => db.prepare(sql).all(...args).map((r) => ({
        title: (r.title || "(tanpa judul)").slice(0, 90), format: r.format, status: r.status, label: LABEL[r.status] ?? r.status,
        due: r.due_at || null, error: r.error ? String(r.error).split("\n")[0].slice(0, 140) : null,
      }))
      out.needsOwner = pick("select title, format, status, due_at, error from items where status in ('script_review','ready_for_review') order by coalesce(due_at, updated_at) limit 8");
      out.failed = pick("select title, format, status, due_at, error from items where status = 'publish_failed' order by updated_at desc limit 5");
      const now = Date.now();
      out.next = pick("select title, format, status, due_at, error from items where due_at is not null and status not in ('published','publish_failed')")
        .filter((r) => Date.parse(r.due) >= now - 5 * 60_000)
        .sort((x, y) => Date.parse(x.due) - Date.parse(y.due))
        .slice(0, 4);
    } catch (e) {
      out.dbError = String(e.message || e).slice(0, 120);
    } finally {
      db?.close();
    }
  }

  if (cfg.youtubeQueue && existsSync(cfg.youtubeQueue)) {
    try {
      const q = JSON.parse(await readFile(cfg.youtubeQueue, "utf8"));
      const by = {};
      for (const t of Array.isArray(q) ? q : []) by[t.status] = (by[t.status] || 0) + 1;
      const ready = (Array.isArray(q) ? q : []).filter((t) => /siap/i.test(t.status || "")).map((t) => (t.judul_kerja || t.folder || "").slice(0, 90));
      out.youtube = { by, ready: ready.slice(0, 5) };
    } catch {
      out.youtube = null;
    }
  }
  return out;
}
