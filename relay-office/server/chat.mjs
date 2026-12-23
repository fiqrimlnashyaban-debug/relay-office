// Chat dari office ke agent: tiap percakapan = satu proses Claude Code (`claude -p`, stream-json) di folder pilihan.
// Memakai login Claude Code pemilik (ANTHROPIC_API_KEY dibuang dari env supaya tidak memakai API berbayar).
// Permintaan izin alat dijawab pemilik lewat office (Izinkan/Tolak); tanpa jawaban 10 menit = ditolak.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import readline from "node:readline";

const IDLE_MS = 15 * 60_000; // proses dihentikan setelah diam 15 menit (dilanjutkan dengan --resume)
const APPROVAL_MS = 10 * 60_000;
const MAX_MSG = 80;

export function createChat({ onChange, onSession, storeFile }) {
  const convs = new Map(); // id -> conv
  const approvals = new Map(); // id -> { id, convId, agent, tool, detail, at, resolve }

  // daftar percakapan disimpan ke .runtime/chats.json supaya tetap ada setelah office/Mac restart
  let saveTimer = null;
  const save = () => {
    if (!storeFile || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const data = [...convs.values()].map((c) => ({
        id: c.id, agent: c.agent, agentName: c.agentName, folder: c.folder, folderLabel: c.folderLabel,
        claudeAgent: c.claudeAgent, sessionId: c.sessionId, messages: c.messages, createdAt: c.createdAt, updatedAt: c.updatedAt,
      }));
      try {
        writeFileSync(`${storeFile}.tmp`, JSON.stringify(data), { mode: 0o600 });
        renameSync(`${storeFile}.tmp`, storeFile);
      } catch {
        /* abaikan */
      }
    }, 800);
  };
  if (storeFile && existsSync(storeFile)) {
    try {
      for (const c of JSON.parse(readFileSync(storeFile, "utf8"))) {
        convs.set(c.id, { ...c, status: "idle", proc: null, send: null, idleTimer: null });
        if (c.sessionId) onSession(c.sessionId, c.agent);
      }
    } catch {
      /* file rusak: mulai kosong */
    }
  }
  const changed = () => {
    save();
    onChange();
  };

  /** Cari file agent Claude Code untuk karakter (mis. "nova" -> "nova-automation-lead"). */
  function agentFile(agentId, folder) {
    for (const dir of [join(folder, ".claude", "agents"), join(homedir(), ".claude", "agents")]) {
      if (!existsSync(dir)) continue;
      const hit = readdirSync(dir).find((f) => f.endsWith(".md") && (f === `${agentId}.md` || f.startsWith(`${agentId}-`)));
      if (hit) return hit.slice(0, -3);
    }
    return null;
  }

  function push(conv, msg) {
    conv.messages.push({ at: Date.now(), ...msg });
    if (conv.messages.length > MAX_MSG) conv.messages.splice(0, conv.messages.length - MAX_MSG);
    conv.updatedAt = Date.now();
    changed();
  }

  function start(conv) {
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      "--permission-prompts", "host", "--permission-prompt-tool", "stdio", "--permission-mode", "default"];
    if (conv.claudeAgent) args.push("--agent", conv.claudeAgent);
    if (conv.sessionId) args.push("--resume", conv.sessionId);
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY; // pakai langganan Claude Code, bukan API berbayar
    const p = spawn("claude", args, { cwd: conv.folder, env, stdio: ["pipe", "pipe", "pipe"] });
    conv.proc = p;
    conv.status = "starting";
    const send = (o) => {
      try {
        p.stdin.write(`${JSON.stringify(o)}\n`);
      } catch {
        /* proses sudah berhenti */
      }
    };
    conv.send = send;
    send({ type: "control_request", request_id: randomUUID(), request: { subtype: "initialize" } });
    readline.createInterface({ input: p.stdout }).on("line", (line) => {
      let m;
      try {
        m = JSON.parse(line);
      } catch {
        return;
      }
      if (m.type === "system" && m.subtype === "init" && m.session_id) {
        conv.sessionId = m.session_id;
        onSession(m.session_id, conv.agent); // event hook sesi ini = karakter ini
        changed();
      } else if (m.type === "assistant") {
        conv.status = "working";
        for (const b of m.message?.content ?? []) {
          if (b.type === "text" && b.text?.trim()) push(conv, { role: "agent", text: b.text.trim() });
          if (b.type === "tool_use") push(conv, { role: "tool", text: toolLine(b.name, b.input) });
        }
      } else if (m.type === "result") {
        conv.status = "idle";
        if (m.subtype !== "success") push(conv, { role: "error", text: m.result || `Berhenti: ${m.subtype}` });
        changed();
      } else if (m.type === "control_request" && m.request?.subtype === "can_use_tool") {
        const id = randomUUID();
        const a = {
          id, convId: conv.id, agent: conv.agent, folderLabel: conv.folderLabel, tool: m.request.tool_name,
          detail: toolLine(m.request.tool_name, m.request.input, 400), at: Date.now(),
        };
        const timer = setTimeout(() => decide(id, false, "Tidak dijawab 10 menit"), APPROVAL_MS);
        a.resolve = (allow, note) => {
          clearTimeout(timer);
          send({
            type: "control_response",
            response: {
              subtype: "success", request_id: m.request_id,
              response: allow ? { behavior: "allow", updatedInput: m.request.input } : { behavior: "deny", message: note || "Ditolak pemilik lewat office" },
            },
          });
          push(conv, { role: "system", text: `${allow ? "✓ Diizinkan" : "✕ Ditolak"}: ${a.detail}` });
        };
        approvals.set(id, a);
        conv.status = "waiting";
        changed();
      }
    });
    p.stderr.on("data", () => {});
    p.on("exit", () => {
      conv.proc = null;
      conv.send = null;
      if (conv.status !== "idle") conv.status = "idle";
      for (const a of approvals.values()) if (a.convId === conv.id) approvals.delete(a.id);
      changed();
    });
  }

  function decide(id, allow, note) {
    const a = approvals.get(id);
    if (!a) return false;
    approvals.delete(id);
    a.resolve(allow, note);
    const conv = convs.get(a.convId);
    if (conv && conv.status === "waiting") conv.status = "working";
    changed();
    return true;
  }

  function send({ convId, agent, agentName, folder, folderLabel, text }) {
    let conv = convId ? convs.get(convId) : null;
    if (!conv) {
      conv = {
        id: randomUUID(), agent, agentName: agentName || agent, folder, folderLabel: folderLabel || folder,
        claudeAgent: agentFile(agent, folder), sessionId: null, messages: [], status: "idle", proc: null, send: null,
        createdAt: Date.now(), updatedAt: Date.now(), idleTimer: null,
      };
      convs.set(conv.id, conv);
    }
    if (!conv.proc) start(conv);
    push(conv, { role: "user", text });
    conv.status = "working";
    conv.send({ type: "user", message: { role: "user", content: text } });
    clearTimeout(conv.idleTimer);
    conv.idleTimer = setTimeout(() => stopProc(conv), IDLE_MS);
    return conv.id;
  }

  function stopProc(conv) {
    if (!conv?.proc) return;
    try {
      conv.proc.stdin.end();
    } catch {
      /* abaikan */
    }
    setTimeout(() => conv.proc?.kill("SIGTERM"), 3000).unref();
  }

  function interrupt(convId) {
    const conv = convs.get(convId);
    if (!conv?.proc) return false;
    conv.send?.({ type: "control_request", request_id: randomUUID(), request: { subtype: "interrupt" } });
    push(conv, { role: "system", text: "⏹ Dihentikan pemilik" });
    return true;
  }

  function close(convId) {
    const conv = convs.get(convId);
    if (!conv) return false;
    stopProc(conv);
    convs.delete(convId);
    changed();
    return true;
  }

  function snapshot() {
    return {
      convs: [...convs.values()].map((c) => ({
        id: c.id, agent: c.agent, agentName: c.agentName, folderLabel: c.folderLabel, claudeAgent: c.claudeAgent,
        status: c.status, running: !!c.proc, messages: c.messages, updatedAt: c.updatedAt,
      })),
      approvals: [...approvals.values()].map(({ resolve, ...a }) => a),
    };
  }

  function shutdown() {
    for (const c of convs.values()) stopProc(c);
  }

  return { send, decide, interrupt, close, snapshot, shutdown };
}

function short(p) {
  return typeof p === "string" ? p.split("/").filter(Boolean).slice(-2).join("/") : "";
}

/** Ringkasan satu baris pemakaian alat (untuk chat & kartu izin). Lokal saja, tidak dikirim ke mana pun. */
function toolLine(name, input = {}, n = 160) {
  let t = name;
  if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].includes(name)) t = `${name} ${short(input.file_path || input.notebook_path)}`;
  else if (name === "Bash") t = `Bash: ${input.description ? `${input.description} — ` : ""}${input.command ?? ""}`;
  else if (name === "WebFetch") t = `WebFetch ${input.url ?? ""}`;
  else if (name === "WebSearch") t = `WebSearch ${input.query ?? ""}`;
  else if (name === "Task" || name === "Agent") t = `Delegasi ke ${input.subagent_type ?? "agent"}: ${input.description ?? ""}`;
  else if (name?.startsWith("mcp__")) t = `${name.replace(/^mcp__/, "").replace(/__/, " › ")} ${JSON.stringify(input).slice(0, 120)}`;
  t = t.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}
