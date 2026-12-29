/** In-memory fake of agent-api's Swarm board (routers/swarm.py), for the UI tests. A step that's run is "running"
 * until the board has been read twice, then it ends: done, or waits for review/approval like the real one. */
const TEMPLATES = [
  { title: 'Research', kind: 'agent', prompt: 'Research what this goal needs.' },
  { title: 'Build UI', kind: 'agent', prompt: 'Build the user interface as one HTML page.' },
  { title: 'Preview and LLM as a judge', kind: 'judge', prompt: 'Compare the latest result with the main goal.' },
  { title: 'Success metrics', kind: 'agent', prompt: 'Define 3 to 5 success metrics.' },
];
let n = 0;
const sid = () => `s${++n}`;

function step(title: string, extra: any = {}) {
  const t = TEMPLATES.find((x) => x.title === title) ?? { title, kind: 'agent', prompt: '' };
  return { id: sid(), title: t.title, prompt: t.prompt, agent: '', kind: t.kind, review: false, status: 'idle', output: '',
           progress: [], error: null, approval: null, verdict: null, feedback: '', runs: 0, startedAt: null, finishedAt: null, ...extra };
}
function goal(title: string, steps: string[], order: number, extra: any = {}) {
  return { id: sid(), title, description: '', prompt: '', resources: [], archived: false, order, seed: true, auto: false,
           createdAt: 0, steps: steps.map((s) => step(s)), ...extra };
}

export function newSwarm() {
  return {
    ticks: new Map<string, number>(),
    lastRun: null as any,
    goals: [
      goal('HL7 v2 Practise quiz', ['Research', 'Build UI', 'Preview and LLM as a judge'], 0,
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
    if (/install/.test(st.prompt)) {
      Object.assign(st, { status: 'approval', approval: { runId: 'r1', prompt: 'Allow the assistant to: install it' } });
    } else if (st.kind === 'judge') {
      Object.assign(st, { status: 'review', output: 'Score 3/5', verdict: { score: 3, pass: false, summary: 'Misses ORU.', judge: 'claude',
        checks: [{ criterion: 'Covers ORU', ok: false, note: 'No ORU questions' }] } });
    } else {
      Object.assign(st, { status: st.review ? 'review' : 'done', progress: [],
        output: `Here's the page:\n\`\`\`html\n<h1>Quiz for ${st.title}</h1>\n\`\`\`\n${st.feedback ? `Changed: ${st.feedback}` : ''}` });
    }
  }
  const goals = [...s.goals].sort((a, b) => a.order - b.order);
  const steps = goals.filter((g) => !g.archived).flatMap((g) => g.steps);
  const count = (...st: string[]) => steps.filter((x: any) => st.includes(x.status)).length;
  return { goals: goals.filter((g) => !g.archived), archived: goals.filter((g) => g.archived), templates: TEMPLATES, maxParallel: 8,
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
  const run = (x: any) => { Object.assign(x, { status: 'running', output: '', progress: ['Reading the goal…'], verdict: null, runs: x.runs + 1 }); s.ticks.set(x.id, 1); };
  const ok = (): [number, unknown] => [200, view(s)];

  if (rest === '' && method === 'GET') return ok();
  if (rest === '/help') return [200, { prompt: `Make “${body.title}”: 20 questions, with explanations [check].`, model: 'claude-haiku' }];
  if (rest === '/run-all') {
    let started = 0;
    for (const x of s.goals.filter((y) => !y.archived)) {
      const nx = x.steps.find((y: any) => y.status !== 'done');
      if (nx && nx.status === 'idle') { x.auto = true; run(nx); started++; }
    }
    return [200, { ...view(s), started }];
  }
  if (rest === '/goals' && method === 'POST') {
    s.goals.push(goal(body.title, body.steps ?? [], order(), { description: body.description, prompt: body.prompt, resources: body.resources, seed: false }));
    return ok();
  }
  if (!g) return [404, { detail: 'No such goal' }];
  if (parts.length === 2 && method === 'PUT') { Object.assign(g, body); return ok(); }
  if (parts.length === 2 && method === 'DELETE') { s.goals.splice(s.goals.indexOf(g), 1); return ok(); }
  if (parts[2] === 'archive') { g.archived = true; return ok(); }
  if (parts[2] === 'restore') { Object.assign(g, { archived: false, order: order() }); return ok(); }
  if (parts[2] === 'run') { const nx = g.steps.find((y: any) => y.status !== 'done'); if (nx) { g.auto = true; run(nx); } return ok(); }
  if (parts[2] === 'stop') { g.auto = false; g.steps.forEach((y: any) => { if (['running', 'queued'].includes(y.status)) y.status = 'stopped'; }); return ok(); }
  if (parts[2] === 'steps' && parts.length === 3) { g.steps.push(step(body.title, body)); return ok(); }
  if (!st) return [404, { detail: 'No such step' }];
  if (parts.length === 4 && method === 'PUT') { Object.assign(st, body); return ok(); }
  if (parts.length === 4 && method === 'DELETE') { g.steps.splice(g.steps.indexOf(st), 1); return ok(); }
  const action = parts[4];
  if (action === 'run') { st.feedback = body.feedback ?? ''; s.lastRun = { step: st.title, feedback: st.feedback }; run(st); return ok(); }
  if (action === 'stop') { st.status = 'stopped'; return ok(); }
  if (action === 'reset') { Object.assign(st, { status: 'idle', output: '', verdict: null }); return ok(); }
  if (action === 'accept') { st.status = 'done'; return ok(); }
  if (action === 'approve') { Object.assign(st, { status: body.approve ? 'done' : 'failed', approval: null, output: 'Done (mock): installed' }); return ok(); }
  if (action === 'move') {
    const i = g.steps.indexOf(st); const j = Math.max(0, Math.min(g.steps.length - 1, i + body.by));
    g.steps.splice(j, 0, g.steps.splice(i, 1)[0]); return ok();
  }
  return [404, { detail: `Not mocked: ${method} ${path}` }];
}
