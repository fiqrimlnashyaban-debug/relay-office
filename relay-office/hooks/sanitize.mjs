// Menyaring input hook Claude Code menjadi event kecil yang aman (tanpa isi file, tanpa env, tanpa token).
// Yang diteruskan: nama event, id sesi, nama sub-agent, nama alat, ringkasan pendek (nama file / deskripsi perintah),
// potongan prompt maks 140 karakter, deskripsi tugas delegasi maks 140, baris pertama error maks 160, nama folder kerja.

const EVENTS = new Set([
  "SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest",
  "Notification", "SubagentStart", "SubagentStop", "Stop", "StopFailure", "SessionEnd",
]);

function repoRoot(p) {
  const i = p.indexOf("/.claude/worktrees/");
  return i > 0 ? p.slice(0, i) : p;
}

const id = (v, n = 80) => (typeof v === "string" ? v.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, n) : null);
const name = (v, n = 60) => (typeof v === "string" ? v.replace(/[^a-zA-Z0-9:_ .-]/g, "").slice(0, n) : null);

/** Satu baris, tanpa kontrol, dipotong; pola mirip rahasia disamarkan. */
export function clip(v, n) {
  if (typeof v !== "string") return null;
  let t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/(sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}/g, "•••")
    .replace(/\b(password|passwd|token|secret|api[_-]?key)\s*[=:]\s*\S+/gi, "$1=•••")
    .replace(/[A-Za-z0-9+/_-]{40,}/g, "•••");
  return t.length > n ? `${t.slice(0, n - 1)}…` : t || null;
}

function shortPath(p) {
  if (typeof p !== "string") return null;
  const parts = p.split(/[\\/]/).filter(Boolean);
  return clip(parts.slice(-2).join("/"), 60);
}

function detailFor(tool, input) {
  if (!input || typeof input !== "object") return null;
  switch (tool) {
    case "Read": case "Edit": case "Write": case "MultiEdit": case "NotebookEdit":
      return shortPath(input.file_path || input.notebook_path);
    case "Grep": case "Glob":
      return clip(input.pattern, 40);
    case "Bash": {
      if (input.description) return clip(input.description, 60);
      const first = typeof input.command === "string" ? input.command.trim().split(/\s+/).slice(0, 2).join(" ") : null;
      return clip(first, 30);
    }
    case "WebFetch":
      try { return new URL(input.url).hostname; } catch { return null; }
    case "WebSearch":
      return clip(input.query, 60);
    case "Task": case "Agent":
      return name(input.subagent_type, 60);
    case "Skill":
      return name(input.skill || input.command, 40);
    default:
      return null;
  }
}

export function sanitizeHookPayload(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const event = typeof input.hook_event_name === "string" ? input.hook_event_name : null;
  if (!event || !EVENTS.has(event)) return null;
  const tool = name(input.tool_name, 60);
  const ti = input.tool_input && typeof input.tool_input === "object" ? input.tool_input : null;
  const out = {
    event,
    sessionId: id(input.session_id) || "unknown",
    agentType: name(input.agent_type, 60),
    agentId: id(input.agent_id),
    tool,
    toolUseId: id(input.tool_use_id),
    detail: event === "PreToolUse" || event === "PostToolUseFailure" ? detailFor(tool, ti) : null,
    prompt: event === "UserPromptSubmit" ? clip(input.prompt, 140) : null,
    task: (tool === "Task" || tool === "Agent") && event === "PreToolUse" && ti
      ? { to: name(ti.subagent_type, 60) || "agent", text: clip(ti.description || ti.prompt, 140) || "tugas" }
      : null,
    error: event === "PostToolUseFailure" || event === "StopFailure"
      ? clip(typeof input.error === "string" ? input.error.split("\n")[0] : null, 160)
      : null,
    // nama folder (worktree -> repo induknya) + path lengkap untuk pemetaan folder -> tim (hanya ke server lokal)
    folder: typeof input.cwd === "string" ? name(repoRoot(input.cwd).split(/[\\/]/).filter(Boolean).pop(), 60) : null,
    folderPath: typeof input.cwd === "string" ? input.cwd.replace(/[\u0000-\u001f]/g, "").slice(0, 300) : null,
    at: Date.now(),
  };
  return out;
}
