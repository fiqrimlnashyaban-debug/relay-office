#!/usr/bin/env node
// Hook Claude Code -> server office lokal. Selalu keluar dengan kode 0 dan paling lama ~0,3 detik,
// jadi Claude Code tidak pernah terganggu walau office sedang ditutup. new-claude-office
import { readFile } from "node:fs/promises";
import { sanitizeHookPayload } from "./sanitize.mjs";

const MAX_INPUT = 1024 * 1024;
const endpoint = process.env.NEW_CLAUDE_OFFICE_URL || "http://127.0.0.1:4180/api/events";
const tokenFile = process.env.NEW_CLAUDE_OFFICE_TOKEN_FILE;

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const c of process.stdin) {
    size += c.length;
    if (size > MAX_INPUT) return null;
    chunks.push(c);
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null;
  } catch {
    return null;
  }
}

async function main() {
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(endpoint) || !tokenFile) return;
  const payload = sanitizeHookPayload(await readStdin());
  if (!payload) return;
  let token;
  try {
    token = (await readFile(tokenFile, "utf8")).trim();
  } catch {
    return; // office tidak berjalan
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 300);
  try {
    await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "x-office-token": token },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
  } catch {
    // office tidak boleh mengganggu Claude Code
  } finally {
    clearTimeout(t);
  }
}

try {
  await main();
} catch {
  /* abaikan */
}
process.exit(0);
