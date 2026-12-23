// Memasang hook New Claude Office di ~/.claude/settings.json (cadangan dibuat sekali).
// HANYA dijalankan atas persetujuan pemilik. Hook lain yang sudah ada tidak diubah.
import { readFile, writeFile, copyFile, mkdir, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const hook = join(root, "hooks", "office-hook.mjs");
const tokenFile = join(root, ".runtime", "token");
const settingsPath = join(homedir(), ".claude", "settings.json");
const backup = `${settingsPath}.before-new-claude-office`;
const MARKER = "new-claude-office";
const EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest",
  "Notification", "SubagentStart", "SubagentStop", "Stop", "StopFailure", "SessionEnd"];

await mkdir(dirname(settingsPath), { recursive: true });
let settings = {};
try {
  settings = JSON.parse(await readFile(settingsPath, "utf8"));
  try { await access(backup); } catch { await copyFile(settingsPath, backup); }
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
settings.hooks ||= {};
// node yang ditemukan di PATH (biasanya symlink stabil), cadangan: node yang menjalankan skrip ini
let nodeBin = process.execPath;
try { nodeBin = execSync("command -v node", { encoding: "utf8" }).trim() || nodeBin; } catch { /* pakai execPath */ }
const command = `NEW_CLAUDE_OFFICE_TOKEN_FILE='${tokenFile}' '${nodeBin}' '${hook}' # ${MARKER}`;
for (const ev of EVENTS) {
  const list = Array.isArray(settings.hooks[ev]) ? settings.hooks[ev] : [];
  let found = false;
  for (const g of list) for (const h of g.hooks || []) if (String(h.command || "").includes(MARKER)) { h.command = command; h.timeout = 2; found = true; }
  if (!found) list.push({ matcher: "*", hooks: [{ type: "command", command, timeout: 2 }] });
  settings.hooks[ev] = list;
}
await writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
console.log(`Hook New Claude Office terpasang di ${settingsPath}\nCadangan: ${backup}\nLepas lagi: node scripts/uninstall-hooks.mjs`);
