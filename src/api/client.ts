import type {
  Approval, AuditEvent, ChatMessage, Dashboard, HermesInfo, KnowledgeItem, SavedReply, SiteConfig, SiteSettings,
  StreamEvent, User, Conversation, ConversationMessage, Usage, PluginList, PluginCheck, PluginJob, ModelsOverview, ModelChoice, HermesModel,
  OptionsList, EvalRun, EvalSetup, SwarmBoard, SwarmGoalIn, SwarmStepIn, SwarmRun, SwarmModelStats,
} from './types';

/** Base URL of agent-api. Empty = same origin (Vite dev proxy or Caddy in production). */
const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

export class ApiError extends Error {
  /** e.g. "sign_in" (chat needs a signed-in, trusted person) or "not_trusted" */
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const res = await fetch(BASE + path, { ...init, headers, credentials: 'include' });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      message = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail ?? body);
    } catch { /* keep statusText */ }
    throw new ApiError(res.status, message);
  }
  return res.json() as Promise<T>;
}

export const json = (body: unknown) => JSON.stringify(body);

/** Parses a text/event-stream body and calls onEvent for each JSON event. */
export async function readEventStream(body: ReadableStream<Uint8Array>, onEvent: (e: StreamEvent) => void) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let idx;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (data) {
        try { onEvent(JSON.parse(data) as StreamEvent); } catch { /* ignore malformed */ }
      }
    }
  }
}

export const api = {
  config: () => request<SiteConfig>('/api/config'),

  // chat
  createSession: (agent?: string) => request<{ id: string; messages: ChatMessage[] }>('/api/chat/sessions',
    { method: 'POST', ...(agent ? { body: json({ agent }) } : {}) }),
  deleteMessage: (sessionId: string, id: string) =>
    request<{ removed: string[] }>(`/api/chat/sessions/${sessionId}/messages/${id}`, { method: 'DELETE' }),
  messages: (sessionId: string) => request<{ messages: ChatMessage[] }>(`/api/chat/sessions/${sessionId}/messages`),
  async stream(sessionId: string, body: { text: string; learn: boolean; attachments: string[]; agent?: string;
                                          model?: 'local' | 'openrouter' },
               onEvent: (e: StreamEvent) => void, signal?: AbortSignal) {
    const res = await fetch(`${BASE}/api/chat/sessions/${sessionId}/stream`, {
      method: 'POST', credentials: 'include', signal,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: json(body),
    });
    if (!res.ok || !res.body) {
      let message = `Chat failed (${res.status})`;
      let code: string | undefined;
      try {
        const detail = (await res.json()).detail;
        if (typeof detail === 'string') message = detail;
        else if (detail?.message) { message = detail.message; code = detail.code; }
      } catch { /* keep the generic message */ }
      throw new ApiError(res.status, message, code);
    }
    await readEventStream(res.body, onEvent);
  },
  approve: (approval: Approval, approve: boolean, sessionId: string) =>
    request<{ status: string; message: string | null; savedMessage?: ChatMessage }>(
      `/api/chat/runs/${approval.runId}/approval`, { method: 'POST', body: json({ approve, sessionId }) }),
  upload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ id: string; filename: string; size: number }>('/api/chat/uploads', { method: 'POST', body: form });
  },

  /** Upload a video to become an avatar clip; onProgress gets 0–100 while it uploads, then the server makes the loop. */
  avatarClip: (file: File, opts: { kind: 'idle' | 'talk'; shape: 'square' | 'wide' | 'tall'; skip: number; agent?: string },
               onProgress?: (pct: number) => void) =>
    new Promise<{ url: string; kind: 'idle' | 'talk'; seconds: number; posterUrl: string | null }>((resolve, reject) => {
      const form = new FormData();
      form.append('file', file);
      form.append('kind', opts.kind);
      form.append('shape', opts.shape);
      form.append('skip', String(opts.skip));
      if (opts.agent) form.append('agent', opts.agent);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', BASE + '/api/admin/avatar/clips');
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => {
        let body: { detail?: unknown } & Record<string, unknown> = {};
        try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as never);
        else reject(new ApiError(xhr.status, typeof body.detail === 'string' ? body.detail : xhr.statusText || 'Upload failed'));
      };
      xhr.onerror = () => reject(new ApiError(0, "Couldn't reach the server"));
      xhr.send(form);
    }),

  // saved replies + save my work
  savedReplies: () => request<{ items: SavedReply[] }>('/api/saved-replies'),
  saveReply: (text: string) => request<SavedReply>('/api/saved-replies', { method: 'POST', body: json({ text }) }),
  deleteReply: (id: string) => request<{ ok: true }>(`/api/saved-replies/${id}`, { method: 'DELETE' }),
  saveWorkStart: (email: string) =>
    request<{ sent: boolean; devCode?: string }>('/api/save-work/start', { method: 'POST', body: json({ email }) }),
  saveWorkVerify: (email: string, code: string) =>
    request<{ email: string }>('/api/save-work/verify', { method: 'POST', body: json({ email, code }) }),

  // auth
  me: () => request<{ user: User | null; email: string | null }>('/api/auth/me'),
  login: (username: string, password: string) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: json({ username, password }) }),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  // admin
  dashboard: () => request<Dashboard>('/api/admin/dashboard'),
  settings: () => request<SiteSettings>('/api/admin/settings'),
  updateSettings: (patch: Partial<Record<keyof SiteSettings, unknown>>) =>
    request<SiteSettings>('/api/admin/settings', { method: 'PUT', body: json(patch) }),
  knowledge: () => request<{ items: KnowledgeItem[] }>('/api/admin/knowledge'),
  addKnowledge: (kind: KnowledgeItem['kind'], value: string) =>
    request<KnowledgeItem>('/api/admin/knowledge', { method: 'POST', body: json({ kind, value }) }),
  deleteKnowledge: (id: string) => request<{ ok: true }>(`/api/admin/knowledge/${id}`, { method: 'DELETE' }),
  hermes: () => request<HermesInfo>('/api/admin/hermes'),

  auditLog: () => request<{ items: AuditEvent[] }>('/api/admin/audit'),
  activity: (agent = 'all', limit = 200) =>
    request<{ items: AuditEvent[] }>(`/api/admin/activity?agent=${encodeURIComponent(agent)}&limit=${limit}`),
  conversations: (q: { offset?: number; limit?: number; since?: number; until?: number } = {}) =>
    request<{ items: Conversation[]; hasMore: boolean }>(`/api/admin/conversations?${new URLSearchParams(
      Object.entries(q).filter(([, v]) => v !== undefined && v !== 0).map(([k, v]) => [k, String(v)]))}`),
  conversation: (id: string) => request<{ messages: ConversationMessage[] }>(`/api/admin/conversations/${id}`),
  usage: (agent = 'all') => request<Usage>(`/api/admin/usage?agent=${encodeURIComponent(agent)}`),
  models: () => request<ModelsOverview>('/api/admin/models'),
  openrouterTraces: () => request<{ mode: 'relay' | 'push' | null; received: number; lastAt: number | null;
    lastPull: number | null; lastError: string | null; intervalS: number | null }>('/api/admin/openrouter-traces'),
  saveModel: (agent: string, provider: string, model: string) =>
    request<{ current?: ModelChoice; label?: string; ok?: boolean; steps?: string[]; error?: string; hermes?: HermesModel }>(
      `/api/admin/models/${encodeURIComponent(agent)}`, { method: 'PUT', body: json({ provider, model }) }),
  testModel: (agent: string) =>
    request<{ ok: boolean; reply?: string; ms?: number; error?: string }>(`/api/admin/models/${encodeURIComponent(agent)}/test`, { method: 'POST' }),
  plugins: () => request<PluginList>('/api/admin/plugins'),
  options: () => request<OptionsList>('/api/admin/options'),
  saveOptions: (values: Record<string, string>, remove: string[] = []) =>
    request<OptionsList>('/api/admin/options', { method: 'PUT', body: json({ values, remove }) }),
  testOption: (test: string, values: Record<string, string>) =>
    request<{ ok: boolean; message: string }>('/api/admin/options/test', { method: 'POST', body: json({ test, values }) }),
  changePassword: (current: string, next: string) =>
    request<{ ok: boolean }>('/api/admin/password', { method: 'POST', body: json({ current, new: next }) }),
  checkPlugin: (url: string, ref: string) =>
    request<PluginCheck>('/api/admin/plugins/check', { method: 'POST', body: json({ url, ref }) }),
  installPlugin: (checkId: string, settings: Record<string, string>) =>
    request<PluginJob>('/api/admin/plugins/install', { method: 'POST', body: json({ checkId, settings }) }),
  togglePlugin: (key: string, enabled: boolean) =>
    request<PluginJob>(`/api/admin/plugins/${encodeURIComponent(key)}/toggle`, { method: 'POST', body: json({ enabled }) }),
  removePlugin: (key: string) =>
    request<PluginJob>(`/api/admin/plugins/${encodeURIComponent(key)}/remove`, { method: 'POST' }),
  updatePlugin: (key: string) => request<PluginJob>(`/api/admin/plugins/${encodeURIComponent(key)}/update`, { method: 'POST' }),
  avatarPoster: (file: File, agent = '') => {
    const form = new FormData();
    form.append('file', file);
    if (agent) form.append('agent', agent);
    return request<{ posterUrl: string }>('/api/admin/avatar/poster', { method: 'POST', body: form });
  },
  evalSetup: (plugin: string) => request<EvalSetup>(`/api/admin/evals/${encodeURIComponent(plugin)}`),
  saveEval: (plugin: string, prompt: string, criteria: string) =>
    request<EvalSetup>(`/api/admin/evals/${encodeURIComponent(plugin)}`, { method: 'PUT', body: json({ prompt, criteria }) }),
  resetEval: (plugin: string) => request<EvalSetup>(`/api/admin/evals/${encodeURIComponent(plugin)}`, { method: 'DELETE' }),
  runEval: (plugin: string, prompt: string, criteria: string) =>
    request<EvalRun>(`/api/admin/evals/${encodeURIComponent(plugin)}/run`, { method: 'POST', body: json({ prompt, criteria }) }),
  evalRun: (id: string) => request<EvalRun>(`/api/admin/evals/runs/${encodeURIComponent(id)}`),
  // Swarm board
  swarm: () => request<SwarmBoard>('/api/admin/swarm'),
  swarmPost: (path: string, body?: unknown) =>
    request<SwarmBoard>(`/api/admin/swarm${path}`, { method: 'POST', ...(body === undefined ? {} : { body: json(body) }) }),
  swarmAddGoal: (g: SwarmGoalIn) => request<SwarmBoard>('/api/admin/swarm/goals', { method: 'POST', body: json(g) }),
  swarmEditGoal: (id: string, g: SwarmGoalIn) =>
    request<SwarmBoard>(`/api/admin/swarm/goals/${id}`, { method: 'PUT', body: json(g) }),
  swarmDeleteGoal: (id: string) => request<SwarmBoard>(`/api/admin/swarm/goals/${id}`, { method: 'DELETE' }),
  swarmAddStep: (goal: string, st: SwarmStepIn) =>
    request<SwarmBoard>(`/api/admin/swarm/goals/${goal}/steps`, { method: 'POST', body: json(st) }),
  swarmEditStep: (goal: string, id: string, st: SwarmStepIn) =>
    request<SwarmBoard>(`/api/admin/swarm/goals/${goal}/steps/${id}`, { method: 'PUT', body: json(st) }),
  swarmRemoveStep: (goal: string, id: string) =>
    request<SwarmBoard>(`/api/admin/swarm/goals/${goal}/steps/${id}`, { method: 'DELETE' }),
  swarmSettings: (s: { provider: string; model: string; owner: string; agent: string }) =>
    request<SwarmBoard>('/api/admin/swarm/settings', { method: 'PUT', body: json(s) }),
  swarmKey: (key: string, goal?: string) =>
    request<SwarmBoard>('/api/admin/swarm/key', { method: 'PUT', body: json({ key, goal }) }),
  swarmGithubToken: (token: string, goal: string) =>
    request<SwarmBoard>('/api/admin/swarm/github-token', { method: 'PUT', body: json({ token, goal }) }),
  swarmOutput: (goal: string, step: string) => request<{ text: string }>(`/api/admin/swarm/goals/${goal}/steps/${step}/output`),
  swarmFile: (goal: string, path = 'index.html') =>
    request<{ content?: string; entries?: { name: string; type: string }[]; repo: string; ref: string; path: string }>(
      `/api/admin/swarm/goals/${goal}/file?path=${encodeURIComponent(path)}`),
  swarmRuns: (goal = '') =>
    request<{ runs: SwarmRun[]; models: SwarmModelStats[]; totalCost?: number | null; totalEstimated?: boolean }>(`/api/admin/swarm/runs?goal=${encodeURIComponent(goal)}`),
  swarmRun: (id: string) => request<SwarmRun>(`/api/admin/swarm/runs/${encodeURIComponent(id)}`),
  swarmHelp: (g: Omit<SwarmGoalIn, 'steps'>) =>
    request<{ prompt: string; model: string }>('/api/admin/swarm/help', { method: 'POST', body: json(g) }),
  pluginJob: (id: string) => request<PluginJob>(`/api/admin/plugins/jobs/${encodeURIComponent(id)}`),

  simliToken: (agent?: string) => request<{ sessionToken: string; maxSessionSeconds: number }>('/api/simli/token',
    { method: 'POST', body: json({ agent: agent ?? null }) }),

  /** Natural voice (MP3) from agent-api. Returns null when there is nothing to say. */
  async tts(text: string, voice?: string): Promise<Blob | null> {
    const res = await fetch(BASE + '/api/tts', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: json({ text, voice }),
    });
    if (res.status === 204) return null;
    if (!res.ok) throw new ApiError(res.status, res.statusText);
    return res.blob();
  },
};
