// Folder kerja yang pernah dipakai di Claude Code (dibaca dari riwayat ~/.claude/projects, hanya baca).
// Dipakai untuk pilihan folder di chat office dan pengaturan "folder -> tim". Folder worktree digabung ke repo induknya;
// folder sementara (scratch) diabaikan. Hanya folder yang masih ada yang ditampilkan.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const PROJECTS = join(homedir(), ".claude", "projects");

/** Akar repo untuk folder worktree (…/repo/.claude/worktrees/nama -> …/repo). */
export function repoRoot(p) {
  const i = p.indexOf("/.claude/worktrees/");
  return i > 0 ? p.slice(0, i) : p;
}

export const folderId = (p) => createHash("sha1").update(p).digest("hex").slice(0, 10);

function firstCwd(file) {
  // cukup baca 64 KB pertama: baris awal sesi memuat "cwd"
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(65536);
    const n = readSync(fd, buf, 0, buf.length, 0);
    const m = buf.subarray(0, n).toString("utf8").match(/"cwd":"((?:[^"\\]|\\.)*)"/);
    return m ? JSON.parse(`"${m[1]}"`) : null;
  } finally {
    closeSync(fd);
  }
}

export function discoverFolders(configFolders = []) {
  const found = new Map(); // path -> { lastUsed }
  if (existsSync(PROJECTS)) {
    for (const dir of readdirSync(PROJECTS)) {
      const full = join(PROJECTS, dir);
      let files;
      try {
        files = readdirSync(full).filter((f) => f.endsWith(".jsonl")).map((f) => join(full, f));
      } catch {
        continue;
      }
      if (!files.length) continue;
      const newest = files.map((f) => ({ f, t: statSync(f).mtimeMs })).sort((a, b) => b.t - a.t)[0];
      let cwd;
      try {
        cwd = firstCwd(newest.f);
      } catch {
        continue;
      }
      if (!cwd || /\/Library\/Application Support\/Claude\/(scratch|.*workspaces)/.test(cwd) || /\/(private\/)?tmp\//.test(cwd)) continue;
      const root = repoRoot(cwd);
      if (root === homedir() || !existsSync(root)) continue;
      const prev = found.get(root);
      if (!prev || prev.lastUsed < newest.t) found.set(root, { lastUsed: newest.t });
    }
  }
  const out = new Map();
  for (const f of configFolders) {
    if (f.path && existsSync(f.path)) out.set(f.path, { id: f.id, label: f.label, path: f.path, lastUsed: found.get(f.path)?.lastUsed ?? 0 });
  }
  for (const [path, v] of found) {
    if (!out.has(path)) out.set(path, { id: folderId(path), label: basename(path), path, lastUsed: v.lastUsed });
  }
  return [...out.values()].sort((a, b) => b.lastUsed - a.lastUsed);
}

/** Versi aman untuk browser: tanpa path lengkap, hanya label + petunjuk lokasi singkat. */
export function publicFolders(list) {
  const home = homedir();
  return list.map((f) => ({ id: f.id, label: f.label, hint: f.path.startsWith(home) ? `~${f.path.slice(home.length)}` : f.path, lastUsed: f.lastUsed }));
}
