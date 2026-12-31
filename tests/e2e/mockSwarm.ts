/** In-memory fake of agent-api's Swarm board (routers/swarm.py), for the UI tests. A step that's run is "running"
 * until the board has been read twice, then it ends: done, or waits for review/approval like the real one. */
const TEMPLATES = [
  { title: 'Research', kind: 'agent', prompt: 'Research what this goal needs.' },
  { title: 'Build UI', kind: 'agent', prompt: 'Build the user interface as one HTML page.' },
  { title: 'Preview and LLM as a judge', kind: 'judge', prompt: 'Compare the latest result with the main goal.' },
  { title: 'Success metrics', kind: 'agent', prompt: 'Define 3 to 5 success metrics.' },
  { title: 'Commit', kind: 'agent', prompt: 'Commit the work and open a pull request.', review: true },
  { title: 'Deploy', kind: 'agent', prompt: 'Deploy to the preview environment.', review: true },
];
let n = 0;
const sid = () => `s${++n}`;

function step(title: string, extra: any = {}) {
  const t = TEMPLATES.find((x) => x.title === title) ?? { title, kind: 'agent', prompt: '' };
  return { id: sid(), title: t.title, prompt: t.prompt, agent: '', kind: t.kind, review: !!(t as any).review, status: 'idle', output: '',
           progress: [], error: null, approval: null, verdict: null, feedback: '', runs: 0, startedAt: null, finishedAt: null, ...extra };
}
const slug = (t: string, lower = false) => { const s = t.replace(/[^A-Za-z0-9._]+/g, '-').replace(/^[-.]+|[-.]+$/g, ''); return lower ? s.toLowerCase() : s; };
function goal(title: string, steps: string[], order: number, extra: any = {}) {
  return { id: sid(), title, description: '', prompt: '', resources: [], archived: false, order, seed: true, auto: false, until: null, iteration: 1,
           createdAt: 0, steps: steps.map((s) => step(s)),
           code: { owner: '', repo: slug(title), branch: `swarm/${slug(title, true)}`, create: true },
           model: { provider: '', model: '' }, ...extra };
}

export function newSwarm() {
  return {
    ticks: new Map<string, number>(),
    lastRun: null as any,
    lastIterate: null as any,
    lastGoal: null as any,
    lastFix: null as any,
    lastGoalRun: null as any,
    branchFile: '' as string,
    fullOutputs: {} as Record<string, string>,
    settings: { provider: '', model: '', owner: 'DashCoder', agent: 'inagenticai' } as any,
    keys: {} as Record<string, string>,
    runs: [] as any[],
    goals: [
      goal('HL7 v2 Practise quiz', ['Research', 'Build UI', 'Preview and LLM as a judge', 'Commit', 'Deploy'], 0,
           { description: 'A practice quiz for HL7 v2 messages.', prompt: 'Create a 20-question quiz.' }),
      goal('Chapter of story with AI endings', ['Research', 'Preview and LLM as a judge'], 1),
    ] as any[],
  };
}
export type Swarm = ReturnType<typeof newSwarm>;

function view(s: Swarm) {
  for (const [id, left] of s.ticks) {                // running steps finish after a couple of reads
    const st = s.goals.flatMap((g) => g.steps).find((x: any) => x.id === id);
    if (!st) { s.ticks.delete(id); continue; }
    if (left > 0) { s.ticks.set(id, left - 1); if (st.status === 'queued') st.status = 'running'; continue; }
    s.ticks.delete(id);
    const g = s.goals.find((x) => x.steps.includes(st));
    if (/install/.test(st.prompt)) {
      Object.assign(st, { status: 'approval', approval: { runId: 'r1', prompt: 'Allow the assistant to: install it' } });
    } else if (st.kind === 'judge') {
      const good = (g?.iteration ?? 1) > 1;
      Object.assign(st, { status: good ? 'done' : 'review', output: `Score ${good ? 5 : 3}/5`, verdict: { score: good ? 5 : 3, pass: good,
        summary: good ? 'Does what the goal asks.' : 'Misses ORU.', judge: 'claude',
        checks: good ? [{ criterion: 'Covers ORU', ok: true, note: 'Has ORU questions' }] : [
          { criterion: 'Covers ORU', ok: false, note: 'No ORU questions', fix: 'Add 4 questions about ORU^R01 results' },
          { criterion: 'Explanations', ok: false, note: 'Too short', fix: 'Explain each answer in two sentences' },
          { criterion: 'Works on phones', ok: true, note: 'Fits a phone' }] } });
      if (g && g.until === st.id) { g.auto = false; g.until = null; }
    } else {
      Object.assign(st, { status: st.review ? 'review' : 'done', progress: [],
        output: `Here's the page:\n\`\`\`html\n<h1>Quiz for ${st.title}</h1>\n\`\`\`\n${st.feedback ? `Changed: ${st.feedback}` : ''}` });
    }
  }
  for (const g of s.goals) for (const st of g.steps) {
    if (['done', 'review', 'approval', 'failed'].includes(st.status) && st._logged !== st.runs && st.runs) {
      st._logged = st.runs;
      s.runs.unshift({ id: `run${s.runs.length + 1}`, ts: 1798550000 + s.runs.length * 60, goal_id: g.id, goal: g.title, step: st.title,
        kind: st.kind, agent: st.kind === 'judge' ? 'LLM judge' : 'Builder', model: st.kind === 'judge' ? 'claude-sonnet' : 'qwen3.6',
        iteration: g.iteration, run: st.runs, status: st.status, seconds: 12, output_chars: st.output.length,
        score: st.verdict?.score ?? null, feedback: st.feedback, error: null, output: st.output,
        tokens_in: 2400, tokens_out: 310, cost: st.kind === 'judge' ? 0.0081 : 0, cost_estimated: st.kind === 'judge' ? 1 : 0 });
    }
  }
  const goals = [...s.goals].sort((a, b) => a.order - b.order);
  const steps = goals.filter((g) => !g.archived).flatMap((g) => g.steps);
  const count = (...st: string[]) => steps.filter((x: any) => st.includes(x.status)).length;
  const presets = [
    { id: 'claude', label: 'Claude Sonnet 5.5', short: 'Claude', provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5', note: 'All-rounder', ready: true },
    { id: 'openai', label: 'OpenAI GPT-6.1 Terra', short: 'GPT-6.1', provider: 'openrouter', model: 'openai/gpt-6.1-terra', note: 'Mid-tier', ready: true },
    { id: 'google', label: 'Google Gemini 4 Argon', short: 'Gemini 4', provider: 'openrouter', model: 'google/gemini-4-argon', note: 'Flagship', ready: true },
    { id: 'kimi', label: 'Kimi K3.1 Pro', short: 'Kimi', provider: 'openrouter', model: 'moonshotai/kimi-k3.1-pro', note: 'Long coding tasks', ready: true },
    { id: 'local', label: 'Ollama: qwen3.6:35b-a3b (local)', short: 'Ollama', provider: 'ollama', model: 'qwen3.6:35b-a3b', note: 'Free and private', ready: true }];
  const hint = (k: string) => `…${k.slice(-4)}`;
  for (const g of goals) {
    const own = g.model?.provider ? { ...g.model, from: 'goal' } : s.settings.provider ? { provider: s.settings.provider, model: s.settings.model, from: 'board' }
      : { provider: 'ollama', model: 'qwen3.6:35b-a3b', from: 'chat' };
    g.uses = { model: own, label: `${own.model}`, key: s.keys[g.id] ? 'goal' : null, keyHint: s.keys[g.id] ? hint(s.keys[g.id]) : '',
               github: s.keys[`gh:${g.id}`] ? { login: 'inagenticai', hint: hint(s.keys[`gh:${g.id}`]) } : null };
  }
  return { goals: goals.filter((g) => !g.archived), archived: goals.filter((g) => g.archived), templates: TEMPLATES, maxParallel: 8,
           github: { owner: s.settings.owner, agent: s.settings.agent, protected: ['agent-api', 'agent-ui', 'inagentic-server'] },
           settings: { ...s.settings, chatModel: 'qwen3.6:35b-a3b (local, Ollama)', canChooseModel: true, presets,
                       suggestions: { ollama: ['qwen3.6:35b-a3b', 'qwen3:14b'], openrouter: ['anthropic/claude-haiku-5.5', 'z-ai/glm-5.3'] },
                       key: s.keys._board ? { source: 'board', hint: hint(s.keys._board) } : { source: 'server', hint: '…er01' } },
           agents: [{ id: '', name: 'Builder', hint: '' }, { id: 'kpi', name: 'Kai', hint: 'Tracks KPIs' }],
           counts: { running: count('running'), queued: count('queued'), waiting: count('review', 'approval'), done: count('done'), failed: count('failed') } };
}

export function swarmRoute(s: Swarm, path: string, method: string, body: any): [number, unknown] | null {
  if (!path.startsWith('/api/admin/swarm')) return null;
  const rest = path.slice('/api/admin/swarm'.length);
  const parts = rest.split('/').filter(Boolean);       // goals/:g/steps/:s/action
  const g = parts[0] === 'goals' && parts[1] ? s.goals.find((x) => x.id === parts[1]) : undefined;
  const st = g && parts[2] === 'steps' && parts[3] ? g.steps.find((x: any) => x.id === parts[3]) : undefined;
  const order = () => Math.max(-1, ...s.goals.map((x) => x.order)) + 1;
  const run = (x: any) => {
    const t = Date.now() / 1000;
    Object.assign(x, { status: 'running', output: '', progress: ['Reading the goal…'], verdict: null, runs: x.runs + 1, startedAt: t,
      activity: { model: 'qwen3.6:35b-a3b (Local model (Ollama))', phase: 'reading', chars: 0, lastAt: t, rounds: 1, cost: 0, free: true },
      log: [{ t, text: 'Started: agent using qwen3.6:35b-a3b' }, { t, text: 'Round 1: the model reads 41,000 characters (≈10,250 tokens)' }] });
    s.ticks.set(x.id, 1);
  };
  const ok = (): [number, unknown] => [200, view(s)];

  if (rest === '' && method === 'GET') return ok();
  if (rest === '/help') return [200, { prompt: `Make “${body.title}”: 20 questions, with explanations [check].`, model: 'claude-haiku' }];
  if (rest.startsWith('/runs')) {
    if (parts[1]) return [200, s.runs.find((r) => r.id === parts[1])];
    const models = Object.values(s.runs.reduce((acc: any, r) => {
      const k = r.model + r.kind; acc[k] ??= { model: r.model, kind: r.kind, runs: 0, finished: 0, failed: 0, avg_seconds: 12, avg_score: null, avg_chars: 50, scores: [] };
      acc[k].runs++; if (['done', 'review'].includes(r.status)) acc[k].finished++; if (r.score) acc[k].scores.push(r.score);
      acc[k].avg_score = acc[k].scores.length ? acc[k].scores.reduce((a: number, b: number) => a + b, 0) / acc[k].scores.length : null;
      acc[k].total_cost = (acc[k].total_cost ?? 0) + (r.cost ?? 0); acc[k].cost_estimated = r.cost_estimated;
      return acc; }, {})).map(({ scores, ...m }: any) => m);
    return [200, { runs: s.runs.map(({ output, ...r }) => r), models, totalCost: s.runs.reduce((a, r) => a + (r.cost ?? 0), 0), totalEstimated: s.runs.some((r) => r.cost_estimated) }];
  }
  if (rest === '/settings') { s.settings = body; return ok(); }
  if (rest === '/key') {
    if (body.key && !body.key.startsWith('sk-or-')) return [400, { detail: 'An OpenRouter key starts with sk-or- (openrouter.ai → Keys).' }];
    const who = body.goal ?? '_board';
    if (body.key) s.keys[who] = body.key; else delete s.keys[who];
    return ok();
  }
  if (rest === '/github-token') {
    if (body.token && !/^(github_pat_|ghp_)/.test(body.token)) return [400, { detail: 'A GitHub token starts with github_pat_ (fine-grained) or ghp_ (classic).' }];
    if (body.token) s.keys[`gh:${body.goal}`] = body.token; else delete s.keys[`gh:${body.goal}`];
    return ok();
  }
  if (rest === '/run-all') {
    let started = 0;
    for (const x of s.goals.filter((y) => !y.archived)) {
      const nx = x.steps.find((y: any) => y.status !== 'done');
      if (nx && nx.status === 'idle') { x.auto = true; run(nx); started++; }
    }
    return [200, { ...view(s), started }];
  }
  if (rest === '/goals' && method === 'POST') {
    s.goals.push(goal(body.title, body.steps ?? [], order(), { description: body.description, prompt: body.prompt, resources: body.resources, seed: false,
      ...(body.code ? { code: body.code } : {}) }));
    s.lastGoal = body;
    return ok();
  }
  if (!g) return [404, { detail: 'No such goal' }];
  if (parts[2] === 'file') {
    const page = s.branchFile;
    return page ? [200, { repo: 'DashCoder/service-primer', ref: 'swarm/complete-service-primer', path: 'index.html', content: page }]
      : [404, { detail: 'index.html isn\'t in DashCoder/service-primer yet.' }];
  }
  if (parts.length === 2 && method === 'PUT') { Object.assign(g, body); s.lastGoal = body; return ok(); }
  if (parts.length === 2 && method === 'DELETE') { s.goals.splice(s.goals.indexOf(g), 1); return ok(); }
  if (parts[2] === 'archive') { g.archived = true; return ok(); }
  if (parts[2] === 'restore') { Object.assign(g, { archived: false, order: order() }); return ok(); }
  if (parts[2] === 'run') {
    s.lastGoalRun = body?.start ?? 'next';
    if (body?.start === 'start') { g.steps.forEach((y: any) => Object.assign(y, { status: 'idle', output: '', verdict: null, facts: {} })); g.iteration += 1; }
    let nx = g.steps.find((y: any) => y.status !== 'done');
    if (nx?.status === 'review' && body?.start === 'continue') { nx.status = 'done'; nx = g.steps.find((y: any) => y.status !== 'done'); }
    if (nx && ['review', 'approval'].includes(nx.status)) return [409, { detail: `“${nx.title}” is waiting for you first` }];
    if (nx) { g.auto = true; run(nx); }
    return ok();
  }
  if (parts[2] === 'stop') { g.auto = false; g.steps.forEach((y: any) => { if (['running', 'queued'].includes(y.status)) y.status = 'stopped'; }); return ok(); }
  if (parts[2] === 'steps' && parts.length === 3) { g.steps.push(step(body.title, body)); return ok(); }
  if (!st) return [404, { detail: 'No such step' }];
  if (parts[4] === 'output') return [200, { text: s.fullOutputs[st.id] ?? st.output }];
  if (parts.length === 4 && method === 'PUT') { Object.assign(st, body); return ok(); }
  if (parts.length === 4 && method === 'DELETE') { g.steps.splice(g.steps.indexOf(st), 1); return ok(); }
  const action = parts[4];
  if (action === 'run') { st.feedback = body.feedback ?? ''; s.lastRun = { step: st.title, feedback: st.feedback }; run(st); return ok(); }
  if (action === 'stop') { st.status = 'stopped'; return ok(); }
  if (action === 'reset') { Object.assign(st, { status: 'idle', output: '', verdict: null }); return ok(); }
  if (action === 'accept') { st.status = 'done'; return ok(); }
  if (action === 'approve') { Object.assign(st, { status: body.approve ? 'done' : 'failed', approval: null, output: 'Done (mock): installed' }); return ok(); }
  if (action === 'iterate') {
    s.lastIterate = body;
    const j = g.steps.indexOf(st);
    const target = g.steps.find((x: any) => x.id === body.target);
    g.steps.slice(g.steps.indexOf(target) + 1, j + 1).forEach((x: any) => { x.status = 'idle'; });
    g.iteration += 1; g.auto = true; g.until = st.id;
    target.feedback = body.fixes.join('\n'); run(target);
    // the mock runs the rest of the iteration straight after the fix
    const chain = g.steps.slice(g.steps.indexOf(target) + 1, j + 1);
    chain.forEach((x: any, k: number) => { x.status = 'queued'; s.ticks.set(x.id, 2 + k); x.runs += 1; });
    return ok();
  }
  if (action === 'fix') {
    s.lastFix = { step: st.title, ...body };
    g.iteration += 1; g.auto = true; g.until = body.until ?? st.id;
    st.feedback = body.feedback; run(st);
    return ok();
  }
  if (action === 'move') {
    const i = g.steps.indexOf(st); const j = Math.max(0, Math.min(g.steps.length - 1, i + body.by));
    g.steps.splice(j, 0, g.steps.splice(i, 1)[0]); return ok();
  }
  return [404, { detail: `Not mocked: ${method} ${path}` }];
}
