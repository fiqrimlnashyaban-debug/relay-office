// Server office lokal (hanya 127.0.0.1): menerima event dari hook Claude Code, mengolahnya dengan reducer
// yang sama dengan aplikasi, lalu menyiarkan state ke browser lewat SSE. Juga menyajikan app/dist.
// Keamanan: token acak per jalan (disimpan di .runtime/token, mode 600), cek Host (anti DNS-rebinding),
// token untuk halaman hanya diberikan ke permintaan same-origin. Semua data hanya di memori.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, mkdir, rm, rename } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { applyEvent, emptyState, tick } from "../app/src/live/reducer.ts";
import { applyTeam, validateTeam } from "../app/src/core/team.ts";
import { createChat } from "./chat.mjs";
import { readAutomation } from "./automation.mjs";
import { discoverFolders, publicFolders } from "./folders.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DIST = join(ROOT, "app", "dist");
// paket jual: model/template hanya di app/public (tidak digandakan di dist) -> file yang tidak ada di dist dicari di sini
const PUBLIC = join(ROOT, "app", "public");
const CONFIG = join(ROOT, "app", "public", "config", "office.json");
const RUNTIME = join(ROOT, ".runtime");
// tim pilihan pembeli (layar Pilih Karakter); digabung ke config saat disajikan, jadi tidak perlu build ulang
const TEAM = process.env.NEW_CLAUDE_OFFICE_TEAM || join(ROOT, "team.json");
const TOKEN_FILE = join(RUNTIME, "token");
const FOLDER_MAP = join(RUNTIME, "folder-map.json");
const CHATS = join(RUNTIME, "chats.json");
const PORT = Number.parseInt(process.env.NEW_CLAUDE_OFFICE_PORT || "4180", 10);
const HOST = "127.0.0.1";
const TOKEN = randomBytes(24).toString("hex");
const DEBUG = !!process.env.NEW_CLAUDE_OFFICE_DEBUG;

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".glb": "model/gltf-binary",
  ".wasm": "application/wasm", ".jpg": "image/jpeg", ".webp": "image/webp",
};

let fullCfg = {};
// pemetaan folder -> agent yang diatur pemilik di office: { "<path>": "<agent id>" }
let folderMap = {};
try {
  if (existsSync(FOLDER_MAP)) folderMap = JSON.parse(readFileSync(FOLDER_MAP, "utf8"));
} catch {
  folderMap = {};
}
let folders = [];
const mapList = () => Object.entries(folderMap).map(([path, agent]) => ({ path, agent }));
async function layoutSlots(cfg) {
  try {
    return JSON.parse(await readFile(join(ROOT, "app", "public", cfg.template, "office_layout.json"), "utf8")).slots || [];
  } catch {
    return [];
  }
}
/** config + tim (bila ada): sumber yang sama untuk halaman dan data live */
async function mergedConfig() {
  const cfg = JSON.parse(await readFile(CONFIG, "utf8"));
  if (!cfg.setup || !existsSync(TEAM)) return cfg;
  try {
    return applyTeam(cfg, JSON.parse(await readFile(TEAM, "utf8")), await layoutSlots(cfg));
  } catch {
    return cfg;
  }
}
async function loadLiveConfig() {
  try {
    const cfg = await mergedConfig();
    fullCfg = cfg;
    const roster = (cfg.agents || []).map((a) => a.id);
    try {
      folders = discoverFolders(cfg.chat?.folders || []);
    } catch {
      /* abaikan */
    }
    return { roster, main: cfg.live?.main || roster[0] || "agent", mainByFolder: cfg.live?.mainByFolder || [], folderMap: mapList(), panicAt: cfg.live?.panicAt || "major" };
  } catch {
    return { roster: [], main: "agent", mainByFolder: [], panicAt: "major" };
  }
}

let liveCfg = await loadLiveConfig();
const state = emptyState();
const clients = new Set();
let pending = null;

let automation = null;
const chat = createChat({
  onChange: () => broadcast(),
  // proses chat milik karakter X: semua event hook dari sesi itu ditampilkan sebagai X
  storeFile: CHATS,
  onSession: (sid, agent) => {
    state.sessions[sid] = agent;
    broadcast();
  },
});

function snapshot() {
  const byPath = Object.fromEntries(folders.map((f) => [f.path, f.id]));
  const folderAgents = Object.fromEntries(Object.entries(folderMap).filter(([p]) => byPath[p]).map(([p, a]) => [byPath[p], a]));
  return { type: "state", data: state, config: { ...liveCfg, folderMap: undefined }, chat: chat.snapshot(), automation,
    folders: publicFolders(folders), folderAgents, at: Date.now() };
}
function broadcast() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    const line = `data: ${JSON.stringify(snapshot())}\n\n`;
    for (const c of clients) c.write(line);
  }, 150);
}

const json = (res, status, v) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(v));
};
const hostOk = (req) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "");
const authed = (req, url) => (req.headers["x-office-token"] || url.searchParams.get("token")) === TOKEN;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 32 * 1024) throw new Error("too large");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function validEvent(e) {
  return e && typeof e === "object" && typeof e.event === "string" && typeof e.sessionId === "string";
}

const server = createServer(async (req, res) => {
  if (!hostOk(req)) return json(res, 421, { error: "host ditolak" });
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("x-frame-options", "DENY");

  if (url.pathname === "/health") return json(res, 200, { ok: true, clients: clients.size });

  if (url.pathname === "/api/token") {
    // hanya untuk halaman office sendiri (browser mengirim Sec-Fetch-Site; situs lain tidak bisa memalsukannya)
    if (req.headers["sec-fetch-site"] !== "same-origin") return json(res, 403, { error: "hanya same-origin" });
    return json(res, 200, { token: TOKEN });
  }

  if (url.pathname === "/api/events" && req.method === "POST") {
    if (req.headers.origin) return json(res, 403, { error: "origin ditolak" });
    if (!authed(req, url)) return json(res, 401, { error: "unauthorized" });
    try {
      const body = await readBody(req);
      const list = Array.isArray(body) ? body.slice(0, 50) : [body];
      for (const e of list) {
        if (!validEvent(e)) continue;
        e.at = Number.isFinite(e.at) ? e.at : Date.now();
        if (DEBUG) console.log("event", e.event, e.agentType || "", e.tool || "", e.detail || "");
        applyEvent(state, e, liveCfg);
      }
      broadcast();
      return json(res, 202, { accepted: list.length });
    } catch {
      return json(res, 400, { error: "event tidak valid" });
    }
  }

  if (url.pathname.startsWith("/api/chat/") && req.method === "POST") {
    // hanya dari halaman office sendiri (Origin wajib & lokal) + token
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin || "")) return json(res, 403, { error: "origin ditolak" });
    if (!authed(req, url)) return json(res, 401, { error: "unauthorized" });
    let b;
    try {
      b = await readBody(req);
    } catch {
      return json(res, 400, { error: "body tidak valid" });
    }
    const op = url.pathname.slice("/api/chat/".length);
    if (op === "send") {
      const agent = (fullCfg.agents || []).find((a) => a.id === b.agent);
      const folder = folders.find((f) => f.id === b.folder);
      const text = typeof b.text === "string" ? b.text.trim().slice(0, 8000) : "";
      if (!text) return json(res, 400, { error: "pesan kosong" });
      if (!b.convId && (!agent || !folder)) return json(res, 400, { error: "agent/folder tidak dikenal" });
      const id = chat.send({ convId: b.convId, agent: agent?.id, agentName: agent?.name, folder: folder?.path, folderLabel: folder?.label, text });
      return json(res, 200, { convId: id });
    }
    if (op === "folder-map") {
      const f = folders.find((x) => x.id === b.folder);
      if (!f) return json(res, 400, { error: "folder tidak dikenal" });
      if (b.agent && (fullCfg.agents || []).some((a) => a.id === b.agent)) folderMap[f.path] = b.agent;
      else delete folderMap[f.path];
      writeFileSync(FOLDER_MAP, JSON.stringify(folderMap, null, 2), { mode: 0o600 });
      liveCfg = { ...liveCfg, folderMap: mapList() };
      // sesi yang sedang berjalan di folder itu ikut pindah tim mulai sekarang
      broadcast();
      return json(res, 200, { ok: true });
    }
    if (op === "approve") return json(res, 200, { ok: chat.decide(String(b.id), !!b.allow) });
    if (op === "stop") return json(res, 200, { ok: chat.interrupt(String(b.convId)) });
    if (op === "close") return json(res, 200, { ok: chat.close(String(b.convId)) });
    return json(res, 404, { error: "tidak ada" });
  }

  if (url.pathname === "/config/office.json") {
    try {
      return json(res, 200, await mergedConfig());
    } catch {
      return json(res, 500, { error: "config tidak terbaca" });
    }
  }

  if (url.pathname === "/api/setup/team" && req.method === "POST") {
    // hanya dari halaman office sendiri (Origin lokal) + token
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin || "")) return json(res, 403, { error: "origin ditolak" });
    if (!authed(req, url)) return json(res, 401, { error: "token salah" });
    let team;
    try {
      team = await readBody(req);
    } catch {
      return json(res, 400, { error: "body tidak valid" });
    }
    const cfg = JSON.parse(await readFile(CONFIG, "utf8"));
    if (!cfg.setup) return json(res, 400, { error: "office ini tidak memakai pemilihan tim" });
    const members = Array.isArray(team?.members) ? team.members.map((m) => ({
      id: String(m.id ?? ""), name: String(m.name ?? "").slice(0, 40), character: String(m.character ?? ""),
      role: String(m.role ?? "").slice(0, 300), roleId: m.roleId ? String(m.roleId).slice(0, 40) : undefined,
      leader: !!m.leader, team: String(m.team ?? ""),
    })) : [];
    const rooms = Object.fromEntries(Object.entries(team?.rooms ?? {}).map(([k, v]) => [String(k), String(v)]));
    const clean = { version: 1, members, rooms };
    const errs = validateTeam(clean, cfg.setup, await layoutSlots(cfg));
    if (errs.length) return json(res, 400, { error: errs.join(" ") , errors: errs });
    await writeFile(`${TEAM}.tmp`, JSON.stringify(clean, null, 2));
    await rename(`${TEAM}.tmp`, TEAM);
    liveCfg = await loadLiveConfig();
    broadcast();
    return json(res, 200, { ok: true });
  }

  if (url.pathname === "/api/state") {
    if (!authed(req, url)) return json(res, 401, { error: "unauthorized" });
    return json(res, 200, snapshot());
  }

  if (url.pathname === "/api/stream") {
    if (!authed(req, url)) return json(res, 401, { error: "unauthorized" });
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    req.on("close", () => {
      clearInterval(ping);
      clients.delete(res);
    });
    return;
  }

  // aplikasi hasil build (app/dist), SPA fallback ke index.html
  const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const safe = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
  let file = join(DIST, safe);
  if (!file.startsWith(DIST)) return json(res, 403, { error: "forbidden" });
  try {
    let body;
    try {
      body = await readFile(file);
    } catch {
      const pub = join(PUBLIC, safe);
      try {
        if (!pub.startsWith(PUBLIC)) throw new Error("forbidden");
        body = await readFile(pub);
        file = pub;
      } catch {
        file = join(DIST, "index.html");
        body = await readFile(file);
      }
    }
    res.writeHead(200, {
      "content-type": MIME[extname(file)] || "application/octet-stream",
      // html & json (config/layout) selalu baru; model & aset boleh di-cache sebentar
      "cache-control": [".html", ".json"].includes(extname(file)) ? "no-store" : "public, max-age=600",
    });
    res.end(body);
  } catch {
    json(res, 404, { error: "app belum di-build: jalankan npm --prefix app run build" });
  }
});

setInterval(async () => {
  if (tick(state, Date.now(), liveCfg)) broadcast();
}, 5_000).unref();
setInterval(async () => {
  liveCfg = await loadLiveConfig(); // roster & daftar folder ikut berubah bila config/riwayat berubah
}, 60_000).unref();
async function pollAutomation() {
  try {
    automation = await readAutomation(fullCfg.automation);
    broadcast();
  } catch {
    /* abaikan */
  }
}
setInterval(pollAutomation, 30_000).unref();
setTimeout(pollAutomation, 1500).unref();

await mkdir(RUNTIME, { recursive: true });
server.listen(PORT, HOST, async () => {
  await writeFile(TOKEN_FILE, `${TOKEN}\n`, { mode: 0o600 });
  console.log(`New Claude Office siap: http://${HOST}:${PORT}/  (hanya lokal)`);
  console.log(`Token: ${TOKEN_FILE}`);
});
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${PORT} sudah dipakai (office sudah berjalan?)` : e.message);
  process.exit(1);
});

async function shutdown() {
  chat.shutdown();
  for (const c of clients) c.end();
  await rm(TOKEN_FILE, { force: true });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
