import { create } from 'zustand'
import type { Vec2 } from '../world/nav.ts'
import type { LiveState, LiveConfig } from '../live/reducer.ts'

export interface ChatMsg { at: number; role: 'user' | 'agent' | 'tool' | 'system' | 'error'; text: string }
export interface ChatConv { id: string; agent: string; agentName: string; folderLabel: string; claudeAgent: string | null; status: string; running: boolean; messages: ChatMsg[]; updatedAt: number }
export interface Approval { id: string; convId: string; agent: string; folderLabel: string; tool: string; detail: string; at: number }
export interface AutoItem { title: string; format: string; status: string; label: string; due: string | null; error: string | null }
export interface Automation {
  at: number; dashboard: string; bridge: string; n8n: string; counts: Record<string, number>
  needsOwner: AutoItem[]; failed: AutoItem[]; next: AutoItem[]; youtube: { by: Record<string, number>; ready: string[] } | null; dbError?: string
}

export interface AgentStatus { pose: string; mode: string; target: string; path: Vec2[]; kind?: string }

interface State {
  debug: boolean
  focus: string | null
  mode: 'overview' | 'walk'
  setMode: (m: 'overview' | 'walk') => void
  time: 'day' | 'sunset' | 'night' | 'auto'
  setTime: (t: 'day' | 'sunset' | 'night' | 'auto') => void
  walkThird: boolean
  setWalkThird: (v: boolean) => void
  walkLocked: boolean
  setWalkLocked: (v: boolean) => void
  setFocus: (room: string | null) => void
  agents: Record<string, AgentStatus>
  setDebug: (v: boolean) => void
  setAgent: (id: string, s: AgentStatus) => void
  /** data live: 'live' = dari server hook, 'sim' = simulasi di browser */
  liveMode: 'live' | 'sim'
  setLiveMode: (m: 'live' | 'sim') => void
  liveStatus: 'connecting' | 'connected' | 'offline' | 'sim'
  live: LiveState | null
  liveCfg: LiveConfig | null
  setLive: (live: LiveState | null, cfg?: LiveConfig | null, status?: State['liveStatus']) => void
  terminal: string | null
  setTerminal: (id: string | null) => void
  near: string | null
  setNear: (id: string | null) => void
  cinema: boolean
  setCinema: (v: boolean) => void
  panels: boolean
  setPanels: (v: boolean) => void
  chat: { convs: ChatConv[]; approvals: Approval[] } | null
  automation: Automation | null
  /** folder kerja dari riwayat Claude Code (tanpa path lengkap) + pemetaan folder -> agent */
  folders: { id: string; label: string; hint: string; lastUsed: number }[]
  folderAgents: Record<string, string>
  setExtras: (chat: State['chat'], automation: Automation | null, folders?: State['folders'], folderAgents?: Record<string, string>) => void
  /** panel kanan: buka tab chat (mis. dari layar agent) dengan agent terpilih */
  chatFocus: { agent?: string; convId?: string; n: number } | null
  openChat: (f: { agent?: string; convId?: string }) => void
}

export const useOffice = create<State>((set) => ({
  debug: new URLSearchParams(location.search).has('debug'),
  agents: {},
  focus: null,
  mode: 'overview',
  setMode: (mode) => set({ mode }),
  time: 'sunset',
  setTime: (time) => set({ time }),
  walkThird: false,
  setWalkThird: (walkThird) => set({ walkThird }),
  walkLocked: false,
  setWalkLocked: (walkLocked) => set({ walkLocked }),
  setFocus: (focus) => set({ focus }),
  setDebug: (debug) => set({ debug }),
  setAgent: (id, s) => set((st) => ({ agents: { ...st.agents, [id]: s } })),
  liveMode: new URLSearchParams(location.search).get('live') === 'sim' ? 'sim' : 'live',
  setLiveMode: (liveMode) => set({ liveMode }),
  liveStatus: 'connecting',
  live: null,
  liveCfg: null,
  setLive: (live, cfg, status) => set((st) => ({ live, liveCfg: cfg === undefined ? st.liveCfg : cfg, liveStatus: status ?? st.liveStatus })),
  terminal: null,
  setTerminal: (terminal) => set({ terminal }),
  near: null,
  setNear: (near) => set({ near }),
  cinema: false,
  setCinema: (cinema) => set({ cinema }),
  panels: true,
  setPanels: (panels) => set({ panels }),
  chat: null,
  automation: null,
  folders: [],
  folderAgents: {},
  setExtras: (chat, automation, folders, folderAgents) => set((st) => ({ chat, automation, folders: folders ?? st.folders, folderAgents: folderAgents ?? st.folderAgents })),
  chatFocus: null,
  openChat: (f) => set((st) => ({ chatFocus: { ...f, n: (st.chatFocus?.n ?? 0) + 1 }, panels: true, terminal: null, mode: 'overview' })),
}))
