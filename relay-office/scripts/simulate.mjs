// Kirim skenario simulasi ke server office yang sedang berjalan (npm run office), berulang sampai Ctrl+C.
// Pemakaian: node scripts/simulate.mjs [jumlah_putaran]
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { makeScenario } from "../app/src/live/scenario.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const token = (await readFile(`${root}.runtime/token`, "utf8")).trim();
const cfg = JSON.parse(await readFile(`${root}app/public/config/office.json`, "utf8"));
const roster = cfg.agents.map((a) => a.id);
const mains = cfg.live?.mains || [cfg.live?.main || roster[0]];
const rounds = Number(process.argv[2] || 3);
const url = `http://127.0.0.1:${process.env.NEW_CLAUDE_OFFICE_PORT || 4180}/api/events`;

for (let r = 0; r < rounds; r++) {
  const teamOf = Object.fromEntries(cfg.agents.map((a) => [a.id, a.team || ""]))
  for (const step of makeScenario(roster, mains, Math.random, teamOf)) {
    await new Promise((res) => setTimeout(res, step.wait));
    await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-office-token": token },
      body: JSON.stringify({ ...step.event, at: Date.now() }) });
  }
  console.log(`putaran ${r + 1} selesai`);
}
