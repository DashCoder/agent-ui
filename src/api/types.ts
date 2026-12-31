export interface SiteConfig {
  brand: { name: string; adminTitle: string; landingUrl: string; consoleName?: string };
  assistant: { name: string; greeting: string; learnByDefault: boolean };
  avatar: AvatarConfig;
  quickReplies: string[];
  /** Chat without Hermes: the models the chat box can pick ("local", and "openrouter" when there's a key). */
  chatModels?: ChatModel[];
  /** Installed agents, with what they suggest for the chat. */
  plugins?: { name: string; version: string; agentName?: string; quickReplies?: string[]; assistantHint?: string;
    /** Ticket keys of these projects (INA-21) become links: url has {key} in it. */
    ticketLinks?: TicketLinks }[];
}

export interface AvatarConfig {
  posterUrl: string;
  idleVideos: string[];
  talkVideos: string[];
  speakReplies: boolean;
  /** Clips play (muted) as soon as the page opens; the play button adds the voice. Default true. */
  autoplay?: boolean;
  /** Microsoft Edge neural voice, e.g. en-GB-RyanNeural. */
  voice?: string;
  /** Admin switch and face for the optional live Simli avatar. */
  simliEnabled?: boolean;
  simliFaceId?: string;
  /** Trinity-2 stream shape. */
  simliFormat?: 'square' | 'portrait' | 'landscape';
  /** Admin only: an agent's own face ID, e.g. { builder: '…' }. */
  simliFaces?: Record<string, string>;
  /** An agent's own face (picture and clips), by plugin name. Missing or empty: the site's face. */
  agents?: Record<string, { posterUrl: string; idleVideos: string[]; talkVideos: string[]; voice?: string }>;
  /** Public: agents that have their own live face. */
  simliAgents?: string[];
  /** Set by the server: true when Simli is configured, so visitors may switch it on. */
  simliAvailable?: boolean;
}

/** Full settings document (admin only) — SiteConfig plus private sections. */
export interface SiteSettings extends SiteConfig {
  business: { services: string; booking: string; rates: string; areas: string };
  phone: { number: string; script: string };
  calendar: { provider: string; connected: boolean };
}

export type Role = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: Role;
  text: string;
  created_at: number;
}

export interface SavedReply {
  id: string;
  text: string;
  created_at: number;
}

export interface Approval {
  runId: string;
  prompt: string;
}

/** Events streamed by POST /api/chat/sessions/:id/stream */
export type StreamEvent =
  | { type: 'start'; userMessage: ChatMessage }
  | { type: 'delta'; text: string }
  | { type: 'progress'; label: string }
  | { type: 'approval'; runId: string; prompt: string }
  | { type: 'error'; message: string }
  | { type: 'done'; message: ChatMessage | null };

export interface AgentStatus {
  mode: 'mock' | 'hermes';
  reachable: boolean;
  authorized?: boolean;
  models?: string[];
  url?: string;
  error?: string;
}

export interface ChecklistItem {
  id: string;
  icon: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

export interface Dashboard {
  checklist: ChecklistItem[];
  stats: { conversations24h: number; messages24h: number; savedReplies: number; knowledgeSources: number };
  agent: AgentStatus;
}

export interface KnowledgeItem {
  id: string;
  kind: 'url' | 'text';
  value: string;
  created_at: number;
}

export interface HermesInfo {
  mode: 'mock' | 'hermes';
  status: AgentStatus;
  skills: { name: string; description: string }[];
  dashboardUrl: string | null;
  /** The model in Hermes' own config ("hermes-agent" is only the API's name). */
  configured?: { model?: string; provider?: string; baseUrl?: string } | null;
}

export interface User {
  username: string;
  role: 'admin';
}

export interface AuditEvent {
  id: string;
  ts: number;
  actor: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
}

export interface Conversation {
  id: string;
  channel: 'chat';
  contact: string;
  startedAt: number;
  lastAt: number;
  messages: number;
  questions: number;
  summary: string | null;
  reply: string | null;
  status: 'answered' | 'no_reply';
}

export interface ConversationMessage { id: string; role: 'user' | 'assistant'; text: string; created_at: number }

export interface UsageCounts { messages: number; conversations: number; actions: number; toolCalls: number;
  modelCalls?: number; cost?: number }

export interface Usage {
  agents: { id: string; today: UsageCounts; month: UsageCounts }[];
  history: ({ month: string } & UsageCounts)[];
  currentMonth: string;
  costTracked: boolean;
}

export interface InstalledPlugin {
  key: string; repo: string; plugin: string; title: string; url: string; ref: string; commit: string;
  builtin: boolean; installed: boolean; enabled: boolean; running: boolean; version: string | null;
}
export interface PluginJob {
  id: string; action: 'add' | 'enable' | 'disable' | 'remove' | 'update'; status: 'queued' | 'running' | 'done' | 'failed';
  name: string; title?: string; url?: string; commit?: string; createdAt: number; finishedAt?: number; exitCode?: number;
  by?: string; log?: string;
}
export interface EvalCheck { criterion: string; ok: boolean; note: string }
export interface EvalRun {
  id: string; plugin: string; status: 'running' | 'done' | 'failed'; step?: string; startedAt: number; finishedAt?: number;
  prompt: string; criteria: string; reply?: string; steps?: string[]; agentError?: string | null; agentMs?: number;
  score?: number; pass?: boolean; summary?: string; checks?: EvalCheck[]; judge?: string; error?: string;
}
export interface EvalSetup {
  plugin: string; agent: string; prompt: string; criteria: string; custom: boolean;
  defaults: { prompt: string; criteria: string }; judge: string; results: EvalRun[]; running: EvalRun | null;
}
export interface PluginList { plugins: InstalledPlugin[]; jobs: PluginJob[]; sources: string[]; installerReady: boolean }
export interface PluginSetting { name: string; label?: string; help?: string; secret?: boolean; required?: boolean }
export interface PluginCheck {
  id: string; url: string; ref: string; commit: string; repo: string; name: string; title: string; version?: string;
  description: string; settings: PluginSetting[]; ui: boolean; python?: string; author: string; date: string;
  message: string; warnings: string[]; update: boolean;
}

export type Provider = 'ollama' | 'openrouter' | 'bedrock';
export interface ModelChoice { provider: string; model: string }
export interface AgentModel {
  id: string; name: string; uses: string; default: ModelChoice; providers: Provider[]; warnings: Record<string, string>;
  current: ModelChoice; label: string;
}
export interface ProviderStatus { ready: boolean; models?: string[]; error?: string | null }
export interface HermesModel {
  current: { model?: string; provider?: string; baseUrl?: string; kind?: string } | null;
  kinds: Record<string, string>; mode: 'mock' | 'hermes'; file: string; label: string | null;
}
export interface ModelsOverview {
  agents: AgentModel[]; providers: Record<string, ProviderStatus>; providerNames: Record<string, string>;
  suggestions: Record<string, string[]>; hermes: HermesModel;
}

export interface TicketLinks { url: string; keys: string[] }

/** Settings & keys: optional settings stored encrypted on this server. Secret values are never sent back. */
export interface OptionItem {
  name: string; label: string; help: string; secret: boolean; placeholder: string; test: string | null;
  set: boolean; source: 'admin' | 'server' | null; pending: boolean; value?: string;
}
export interface OptionGroup { id: string; title: string; items: OptionItem[] }
export interface OptionsList { groups: OptionGroup[]; restarting?: boolean }

export type ChatModel = 'local' | 'openrouter';

/** Swarm board (agent-api routers/swarm.py): goals in rows, each with steps run by agents in parallel. */
export type SwarmStatus = 'idle' | 'queued' | 'running' | 'review' | 'approval' | 'done' | 'failed' | 'stopped';
export interface SwarmVerdict { score: number; pass: boolean; summary: string; judge: string;
  checks: { criterion: string; ok: boolean; note: string; fix?: string }[] }
export interface SwarmStep {
  id: string; title: string; prompt: string; agent: string; kind: 'agent' | 'judge'; review: boolean;
  status: SwarmStatus; output: string; progress: string[]; error: string | null;
  approval: { runId: string; prompt: string } | null; verdict: SwarmVerdict | null; feedback: string; runs: number;
  startedAt: number | null; finishedAt: number | null;
  /** Length of the whole result; the board shows the start and end of long ones (…/output has it all). */
  outputSize?: number;
  /** What's going on right now (the Log button): a line per event, and live counters. */
  log?: { t: number; text: string }[];
  /** What a Commit/Deploy step says it did (read from its reply), shown before you approve it. */
  facts?: { repo?: string; branch?: string; commit?: string; pr?: string; files?: string[]; environment?: string;
            url?: string; rollback?: string };
  activity?: { model?: string; phase?: 'reading' | 'writing' | 'tool'; chars?: number; tokensIn?: number; tokensOut?: number;
               rounds?: number; lastAt?: number; cost?: number | null; costEstimated?: boolean; free?: boolean;
               tokensEstimated?: boolean } | null;
}
export interface SwarmGoal {
  id: string; title: string; description: string; prompt: string; resources: string[]; archived: boolean;
  order: number; seed: boolean; auto: boolean; until?: string | null; iteration?: number; createdAt: number; steps: SwarmStep[];
  spent?: { cost: number | null; estimated: boolean };
  /** What the board's GitHub tools last did for this goal (repository, branch, commit, pull request). */
  git?: { repo?: string; branch?: string; commit?: string; pr?: string };
  /** Where the goal's code goes: its own repository and a branch for review (never this board's own repos). */
  code?: SwarmCode;
  /** The goal's own model ("" = the board's default). */
  model?: { provider: '' | 'ollama' | 'openrouter'; model: string };
  /** What the goal's runs use: the model (and where that choice comes from) and whether it has its own key. */
  uses?: { model: { provider: string; model: string; from: 'goal' | 'board' | 'chat' | 'hermes' }; label: string;
           key: 'goal' | null; keyHint: string; github?: { login: string; hint: string } | null };
}
export interface SwarmTemplate { title: string; prompt: string; kind: 'agent' | 'judge' }
export interface SwarmBoard {
  goals: SwarmGoal[]; archived: SwarmGoal[]; agents: { id: string; name: string; hint: string }[];
  templates: SwarmTemplate[]; maxParallel: number;
  github?: { owner: string; agent: string; protected: string[] };
  settings?: SwarmSettings;
  counts: { running: number; queued: number; waiting: number; done: number; failed: number; cost?: number };
  started?: number;
}
export interface SwarmRun {
  id: string; ts: number; goal_id: string; goal: string; step: string; kind: 'agent' | 'judge'; agent: string; model: string;
  iteration: number; run: number; status: SwarmStatus; seconds: number; output_chars: number; score: number | null;
  feedback: string; error: string | null; output?: string;
  tokens_in?: number | null; tokens_out?: number | null; cost?: number | null; cost_estimated?: number;
}
export interface SwarmModelStats { model: string; kind: 'agent' | 'judge'; runs: number; finished: number; failed: number;
  avg_seconds: number; avg_score: number | null; avg_chars: number; total_cost?: number | null; cost_estimated?: number }
export interface SwarmCode { owner: string; repo: string; branch: string; create: boolean }
export interface SwarmGoalIn { title: string; description: string; prompt: string; resources: string[]; steps?: string[]; code?: SwarmCode;
  model?: { provider: '' | 'ollama' | 'openrouter'; model: string } }
export interface SwarmPreset { id: string; label: string; short?: string; provider: 'ollama' | 'openrouter'; model: string; note: string; ready: boolean }
export interface SwarmSettings { provider: '' | 'ollama' | 'openrouter'; model: string; owner: string; agent: string; chatModel: string;
  canChooseModel: boolean; mode?: string; presets: SwarmPreset[]; suggestions: { ollama: string[]; openrouter: string[] };
  key: { source: 'board' | 'server' | 'none'; hint: string } }
export interface SwarmStepIn { title: string; prompt: string; agent: string; kind: 'agent' | 'judge'; review: boolean }
