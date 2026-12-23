// Melepas hook New Claude Office saja; pengaturan dan hook lain tetap utuh.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

const settingsPath = join(homedir(), ".claude", "settings.json");
const MARKER = "new-claude-office";
const settings = JSON.parse(await readFile(settingsPath, "utf8"));
for (const [ev, groups] of Object.entries(settings.hooks || {})) {
  if (!Array.isArray(groups)) continue;
  settings.hooks[ev] = groups.filter((g) => !(g.hooks || []).some((h) => String(h.command || "").includes(MARKER)));
  if (!settings.hooks[ev].length) delete settings.hooks[ev];
}
if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
await writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
console.log("Hook New Claude Office dilepas. Pengaturan lain tidak diubah.");
