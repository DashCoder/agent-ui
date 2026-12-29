import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { SwarmBoard, SwarmGoal, SwarmGoalIn, SwarmModelStats, SwarmRun, SwarmStatus, SwarmStep, SwarmStepIn } from '../api/types';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { avatarFor } from '../lib/avatar';

/** The tab's name, in one place (rename it here). */
export const SWARM_NAME = 'Swarm';

const LABEL: Record<SwarmStatus, string> = {
  idle: 'To do', queued: 'Queued', running: 'Running', review: 'Check it', approval: 'Needs approval',
  done: 'Done', failed: 'Failed', stopped: 'Stopped',
};
const BUSY: SwarmStatus[] = ['queued', 'running'];
const NEW_GOAL_STEPS = ['Research', 'Build UI', 'Preview and LLM as a judge', 'Commit', 'Deploy'];

/** The tabs on the start page: the agents to chat with, and the Swarm board. */
export function HomeTabs({ on }: { on: 'agents' | 'swarm' }) {
  return (
    <nav className="home-tabs" aria-label="Views">
      <Link to="/" className={`home-tabs__tab ${on === 'agents' ? 'is-on' : ''}`} aria-current={on === 'agents' ? 'page' : undefined}>Agents</Link>
      <Link to="/swarm" className={`home-tabs__tab ${on === 'swarm' ? 'is-on' : ''}`} aria-current={on === 'swarm' ? 'page' : undefined}>{SWARM_NAME}</Link>
    </nav>
  );
}

export function StatusIcon({ status }: { status: SwarmStatus }) {
  if (BUSY.includes(status)) return <span className={`sw-spin ${status === 'queued' ? 'sw-spin--queued' : ''}`} role="img" aria-label={LABEL[status]} />;
  const icons: Partial<Record<SwarmStatus, string>> = { done: '✓', review: '✋', approval: '✋', failed: '!', stopped: '■' };
  const icon = icons[status] ?? '';
  return <span className={`sw-icon is-${status}`} role="img" aria-label={LABEL[status]}>{icon}</span>;
}

/** /swarm: run many agents in parallel, a row per goal, its steps left to right (like a Jira board). */
export function SwarmPage() {
  const { config } = useSiteConfig();
  const [who, setWho] = useState<'loading' | 'admin' | 'guest'>('loading');
  useEffect(() => {
    api.me().then((r) => setWho(r.user?.role === 'admin' ? 'admin' : 'guest')).catch(() => setWho('guest'));
  }, []);
  return (
    <div className="home">
      <header className="home__head">
        <span className="home__brand">{config.brand.name}</span>
        <HomeTabs on="swarm" />
        <Link to="/admin" className="home__admin">Admin →</Link>
      </header>
      <main className="sw">
        <div className="sw__intro">
          <h1>{SWARM_NAME}</h1>
          <p className="home__sub">Many agents working in parallel. Each row is a goal; its steps run left to right,
            each by an agent. See at a glance what's running, what's done and what needs you.</p>
        </div>
        {who === 'guest' && (
          <p className="sw-note">The agents here can build and change things, so only the admin can run them.{' '}
            <Link to="/login?next=/swarm">Sign in to the admin →</Link></p>
        )}
        {who === 'admin' && <Board />}
      </main>
    </div>
  );
}

type Open = { kind: 'goal'; id: string | null } | { kind: 'step'; goal: string; id: string | null };

function Board() {
  const [board, setBoard] = useState<SwarmBoard | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const timer = useRef<number>();

  const load = useCallback(async () => {
    try { setBoard(await api.swarm()); } catch (e) { setError((e as Error).message); }
  }, []);
  const busy = !!board && board.counts.running + board.counts.queued > 0;
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {          // poll quickly while agents work, slowly otherwise
    timer.current = window.setTimeout(() => { void load(); }, busy ? 1500 : 8000);
    return () => window.clearTimeout(timer.current);
  }, [board, busy, load]);

  const act = async (fn: () => Promise<SwarmBoard>) => {
    setError('');
    try { setBoard(await fn()); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  if (!board) return error ? <p className="sw-error" role="alert">{error}</p> : <p className="sw-note">Loading…</p>;

  const goal = open && (open.kind === 'goal' ? open.id : open.goal);
  const g = goal ? [...board.goals, ...board.archived].find((x) => x.id === goal) : undefined;
  const st = open?.kind === 'step' && open.id ? g?.steps.find((x) => x.id === open.id) : undefined;
  const c = board.counts;

  return (
    <>
      <div className="sw-bar">
        <ul className="sw-counts" aria-label="Summary">
          <li className="is-running"><StatusIcon status="running" /> {c.running} running</li>
          {c.queued > 0 && <li><StatusIcon status="queued" /> {c.queued} queued</li>}
          <li className={c.waiting ? 'is-waiting' : ''}><StatusIcon status="review" /> {c.waiting} waiting for you</li>
          <li><StatusIcon status="done" /> {c.done} done</li>
          {c.failed > 0 && <li><StatusIcon status="failed" /> {c.failed} failed</li>}
          <li className="sw-counts__max">Up to {board.maxParallel} at once</li>
        </ul>
        <div className="sw-bar__actions">
          <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost('/run-all'))}>▶ Run all goals</button>
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => setOpen({ kind: 'goal', id: null })}>+ New goal</button>
        </div>
      </div>
      {error && <p className="sw-error" role="alert">{error}</p>}

      <div className="sw-lanes">
        {board.goals.map((x) => (
          <Lane key={x.id} goal={x} board={board} act={act}
                onGoal={() => setOpen({ kind: 'goal', id: x.id })}
                onStep={(id) => setOpen({ kind: 'step', goal: x.id, id })} />
        ))}
        <button type="button" className="sw-newgoal" onClick={() => setOpen({ kind: 'goal', id: null })}>
          + Add another goal
        </button>
      </div>

      <details className="sw-archive">
        <summary>Archived goals ({board.archived.length})</summary>
        {board.archived.length === 0 ? <p className="sw-note">Nothing archived. Archive a goal to put it away; bring it back any time.</p> : (
          <ul>
            {board.archived.map((x) => (
              <li key={x.id}>
                <span><b>{x.title}</b> · {x.steps.length} steps</span>
                <span className="sw-archive__acts">
                  <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`/goals/${x.id}/restore`))}>Bring back</button>
                  <button type="button" className="sw-btn sw-btn--quiet" onClick={() => {
                    if (window.confirm(`Delete “${x.title}” for good?`)) void act(() => api.swarmDeleteGoal(x.id));
                  }}>Delete</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>

      <RunLog board={board} />

      {open?.kind === 'goal' && (
        <GoalDialog goal={open.id ? g : undefined} templates={board.templates.map((t) => t.title)}
                    onClose={() => setOpen(null)} onSave={async (body) => {
                      if (await act(() => (open.id ? api.swarmEditGoal(open.id, body) : api.swarmAddGoal(body)))) setOpen(null);
                    }} />
      )}
      {open?.kind === 'step' && g && (open.id === null || st) && (
        <StepDialog goal={g} step={st} board={board} act={act} error={error} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

function Lane({ goal, board, act, onGoal, onStep }: {
  goal: SwarmGoal; board: SwarmBoard; act: (fn: () => Promise<SwarmBoard>) => Promise<boolean>;
  onGoal: () => void; onStep: (id: string | null) => void;
}) {
  const { config } = useSiteConfig();
  const [adding, setAdding] = useState(false);
  const running = goal.steps.some((s) => BUSY.includes(s.status));
  const done = goal.steps.filter((s) => s.status === 'done').length;
  const agent = (id: string) => board.agents.find((a) => a.id === id)?.name ?? id;
  return (
    <section className="sw-lane" aria-label={`Goal: ${goal.title}`}>
      <div className="sw-goal">
        <button type="button" className="sw-goal__open" onClick={onGoal} aria-label={`Edit main goal: ${goal.title}`}>
          <span className="sw-goal__kicker">Main goal</span>
          <span className="sw-goal__title">{goal.title}</span>
          {goal.description && <span className="sw-goal__desc">{goal.description}</span>}
          <span className="sw-goal__meta">
            <span className="sw-meter" aria-hidden="true"><span style={{ width: `${goal.steps.length ? (100 * done) / goal.steps.length : 0}%` }} /></span>
            {done}/{goal.steps.length} done{(goal.iteration ?? 1) > 1 ? ` · iteration ${goal.iteration}` : ''}
            {goal.resources.length ? ` · ${goal.resources.length} link${goal.resources.length > 1 ? 's' : ''}` : ''}
          </span>
          {goal.auto && !running && goal.steps.some((x) => x.status === 'review' || x.status === 'approval') && (
            <span className="sw-goal__paused">✋ Paused: waiting for you</span>
          )}
        </button>
        <div className="sw-goal__actions">
          {running || goal.auto
            ? <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`/goals/${goal.id}/stop`))}>■ Stop</button>
            : <button type="button" className="sw-btn sw-btn--primary" onClick={() => act(() => api.swarmPost(`/goals/${goal.id}/run`))}>▶ Run goal</button>}
          <button type="button" className="sw-btn sw-btn--quiet" onClick={() => act(() => api.swarmPost(`/goals/${goal.id}/archive`))}>Archive</button>
        </div>
      </div>
      <ol className="sw-steps" aria-label={`Steps of ${goal.title}`}>
        {goal.steps.map((s, i) => (
          <li key={s.id} className={`sw-card is-${s.status}`}>
            <button type="button" className="sw-card__btn" onClick={() => onStep(s.id)} aria-label={`${s.title}: ${LABEL[s.status]}`}>
              <span className="sw-card__top">
                <span className="sw-card__key">Step {i + 1}</span>
                <StatusIcon status={s.status} />
              </span>
              <span className="sw-card__title">{s.title}</span>
              {s.status === 'running' && s.progress.length > 0 && <span className="sw-card__now">{s.progress[s.progress.length - 1]}</span>}
              {s.status === 'approval' && <span className="sw-card__now">The agent asks for your OK</span>}
              {s.verdict && <span className="sw-card__now">Judge: {s.verdict.score}/5</span>}
              <span className="sw-card__foot">
                <span className="sw-card__who">
                  <img src={avatarFor(config.avatar, s.agent || undefined).posterUrl} alt="" />
                  {s.kind === 'judge' ? 'LLM judge' : agent(s.agent)}
                </span>
                <span className={`sw-lozenge is-${s.status}`}>{LABEL[s.status]}</span>
              </span>
            </button>
          </li>
        ))}
        <li className="sw-add">
          <button type="button" className="sw-add__btn" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>+ Add step</button>
          {adding && (
            <div className="sw-add__menu" role="menu">
              {board.templates.map((t) => (
                <button key={t.title} type="button" role="menuitem" onClick={async () => {
                  setAdding(false);
                  await act(() => api.swarmAddStep(goal.id, { title: t.title, prompt: t.prompt, agent: '', kind: t.kind, review: false }));
                }}>{t.title}{t.kind === 'judge' ? ' ⚖' : ''}</button>
              ))}
              <button type="button" role="menuitem" className="sw-add__custom" onClick={() => { setAdding(false); onStep(null); }}>Custom step…</button>
            </div>
          )}
        </li>
      </ol>
    </section>
  );
}

function Dialog({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="sw-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sw-dialog ${wide ? 'sw-dialog--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="sw-dialog-title" tabIndex={-1} ref={ref}>
        <div className="sw-dialog__head">
          <h2 id="sw-dialog-title">{title}</h2>
          <button type="button" className="sw-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function GoalDialog({ goal, templates, onClose, onSave }: {
  goal?: SwarmGoal; templates: string[]; onClose: () => void; onSave: (g: SwarmGoalIn) => Promise<void>;
}) {
  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [prompt, setPrompt] = useState(goal?.prompt ?? '');
  const [resources, setResources] = useState((goal?.resources ?? []).join('\n'));
  const [steps, setSteps] = useState<string[]>(NEW_GOAL_STEPS);
  const [help, setHelp] = useState<{ state: 'idle' | 'busy' | 'error'; text?: string; model?: string }>({ state: 'idle' });
  const links = () => resources.split('\n').map((r) => r.trim()).filter(Boolean);

  const ask = async () => {
    setHelp({ state: 'busy' });
    try {
      const r = await api.swarmHelp({ title, description, prompt, resources: links() });
      setHelp({ state: 'idle', text: r.prompt, model: r.model });
    } catch (e) { setHelp({ state: 'error', text: (e as Error).message }); }
  };
  return (
    <Dialog title={goal ? 'Main goal' : 'New goal'} onClose={onClose} wide>
      <form className="sw-form" onSubmit={(e) => {
        e.preventDefault();
        void onSave({ title, description, prompt, resources: links(), ...(goal ? {} : { steps }) });
      }}>
        <label>Label<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="e.g. HL7 v2 Practise quiz" /></label>
        <label>Description<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who it's for and why, in a sentence or two" /></label>
        <label>Prompt
          <textarea rows={7} aria-label="Prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)}
                    placeholder="What the agents should make, what must be in it, and what good looks like" />
        </label>
        <div className="sw-help">
          <button type="button" className="sw-btn" onClick={ask} disabled={help.state === 'busy' || !(title || description || prompt).trim()}>
            {help.state === 'busy' ? 'Writing…' : '✨ Help me write the prompt'}
          </button>
          <span className="sw-note">An agent turns your label, description and links into a detailed prompt. You choose whether to use it.</span>
        </div>
        {help.state === 'error' && <p className="sw-error" role="alert">{help.text}</p>}
        {help.state === 'idle' && help.text && (
          <div className="sw-suggest" aria-label="Suggested prompt">
            <pre>{help.text}</pre>
            <div className="sw-suggest__acts">
              <button type="button" className="sw-btn sw-btn--primary" onClick={() => { setPrompt(help.text!); setHelp({ state: 'idle' }); }}>Use this prompt</button>
              <button type="button" className="sw-btn sw-btn--quiet" onClick={() => setHelp({ state: 'idle' })}>Keep mine</button>
              <span className="sw-note">by {help.model}. Check anything marked [check].</span>
            </div>
          </div>
        )}
        <label>Linked resources — one link or file path per line
          <textarea rows={3} value={resources} onChange={(e) => setResources(e.target.value)} placeholder="https://…" />
        </label>
        {!goal && (
          <fieldset className="sw-pick">
            <legend>Steps to start with (add more on the board)</legend>
            {templates.map((t) => (
              <label key={t}><input type="checkbox" checked={steps.includes(t)}
                onChange={(e) => setSteps(e.target.checked ? templates.filter((x) => x === t || steps.includes(x)) : steps.filter((x) => x !== t))} /> {t}</label>
            ))}
          </fieldset>
        )}
        <div className="sw-form__acts">
          <button type="submit" className="sw-btn sw-btn--primary">{goal ? 'Save' : 'Add goal'}</button>
          <button type="button" className="sw-btn sw-btn--quiet" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

/** The last ```html block in a result: shown as a live preview (sandboxed, no access to this site). */
export function htmlPreview(text: string): string | null {
  const all = [...text.matchAll(/```html\s*\n([\s\S]*?)```/gi)];
  return all.length ? all[all.length - 1][1] : null;
}

function StepDialog({ goal, step, board, act, error, onClose }: {
  goal: SwarmGoal; step?: SwarmStep; board: SwarmBoard; error: string;
  act: (fn: () => Promise<SwarmBoard>) => Promise<boolean>; onClose: () => void;
}) {
  const { config } = useSiteConfig();
  const [form, setForm] = useState<SwarmStepIn>({
    title: step?.title ?? '', prompt: step?.prompt ?? '', agent: step?.agent ?? '', kind: step?.kind ?? 'agent', review: step?.review ?? false,
  });
  const [feedback, setFeedback] = useState('');
  const [preview, setPreview] = useState(false);
  const base = step ? `/goals/${goal.id}/steps/${step.id}` : '';
  const busy = !!step && BUSY.includes(step.status);
  const changed = !step || (['title', 'prompt', 'agent', 'kind', 'review'] as const).some((k) => form[k] !== step[k]);
  const html = step ? htmlPreview(step.output) : null;
  const i = step ? goal.steps.indexOf(step) : -1;

  return (
    <Dialog wide onClose={onClose} title={step
      ? <><StatusIcon status={step.status} /> {step.title} <span className={`sw-lozenge is-${step.status}`}>{LABEL[step.status]}</span></>
      : 'New step'}>
      <p className="sw-note">Goal: <b>{goal.title}</b>{step ? ` · step ${i + 1} of ${goal.steps.length}` : ''}{step?.runs ? ` · run ${step.runs} time${step.runs > 1 ? 's' : ''}` : ''}</p>
      {error && <p className="sw-error" role="alert">{error}</p>}

      {step?.status === 'approval' && step.approval && (
        <div className="sw-ask sw-ask--approval">
          <p><b>✋ The agent asks for your OK:</b> {step.approval.prompt}</p>
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => act(() => api.swarmPost(`${base}/approve`, { approve: true }))}>Approve</button>
          <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`${base}/approve`, { approve: false }))}>Decline</button>
        </div>
      )}
      {step?.status === 'review' && (
        <div className="sw-ask">
          <p><b>✋ Check the result.</b> {step.verdict && !step.verdict.pass ? 'The judge scored it below 4/5. ' : ''}Accept it, or ask for changes below.</p>
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => act(() => api.swarmPost(`${base}/accept`))}>Accept — it's done</button>
        </div>
      )}

      {step && (step.output || step.progress.length > 0 || step.error) && (
        <section className="sw-result" aria-label="Result">
          {step.error && <p className="sw-error">{step.error}</p>}
          {busy && step.progress.length > 0 && <ul className="sw-progress">{step.progress.map((p, n) => <li key={n}>{p}</li>)}</ul>}
          {step.verdict ? (
            <div className="sw-verdict">
              <p><b>Score {step.verdict.score}/5</b>{(goal.iteration ?? 1) > 1 ? ` (iteration ${goal.iteration})` : ''} — {step.verdict.summary}</p>
              {step.verdict.checks.some((c) => c.ok) && (
                <ul aria-label="What's good">{step.verdict.checks.filter((c) => c.ok).map((c) => <li key={c.criterion} className="ok">✓ <b>{c.criterion}</b>: {c.note}</li>)}</ul>
              )}
              <p className="sw-note">Judged by {step.verdict.judge}</p>
            </div>
          ) : step.output && (
            <>
              {html && (
                <div className="sw-preview-bar">
                  <button type="button" className="sw-btn" aria-pressed={preview} onClick={() => setPreview((v) => !v)}>{preview ? 'Show the text' : '👁 Preview the page'}</button>
                </div>
              )}
              {preview && html
                ? <iframe className="sw-preview" title={`Preview of ${step.title}`} sandbox="allow-scripts" srcDoc={html} />
                : <pre className="sw-output">{step.output}</pre>}
            </>
          )}
        </section>
      )}

      {step?.verdict && !busy && <NextIteration key={step.runs} goal={goal} step={step} act={act} />}

      {step && !busy && step.status !== 'idle' && step.kind !== 'judge' && (
        <div className="sw-redo">
          <label>Changes you'd like (optional)
            <textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="e.g. Make the questions harder and add ORU examples" />
          </label>
        </div>
      )}

      <div className="sw-runbar">
        {step && (busy
          ? <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`${base}/stop`))}>■ Stop</button>
          : <button type="button" className="sw-btn sw-btn--primary" disabled={changed} title={changed ? 'Save your changes first' : undefined}
                    onClick={async () => { if (await act(() => api.swarmPost(`${base}/run`, { feedback }))) { setFeedback(''); setPreview(false); } }}>
              {step.status === 'idle' ? '▶ Run this step' : feedback.trim() ? '▶ Run again with my changes' : '▶ Run again'}
            </button>)}
        {step && !busy && step.status !== 'idle' && (
          <button type="button" className="sw-btn sw-btn--quiet" onClick={() => act(() => api.swarmPost(`${base}/reset`))}>Reset</button>
        )}
      </div>

      <form className="sw-form sw-form--step" onSubmit={async (e) => {
        e.preventDefault();
        const ok = await act(() => (step ? api.swarmEditStep(goal.id, step.id, form) : api.swarmAddStep(goal.id, form)));
        if (ok && !step) onClose();
      }}>
        <h3>Step settings</h3>
        <fieldset disabled={busy}>
          <label>Name<input value={form.title} required maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <div className="sw-form__row">
            <label>Done by
              <select value={form.kind === 'judge' ? '__judge' : form.agent}
                      onChange={(e) => setForm(e.target.value === '__judge' ? { ...form, kind: 'judge', agent: '' } : { ...form, kind: 'agent', agent: e.target.value })}>
                {board.agents.map((a) => <option key={a.id} value={a.id}>{a.name}{a.id ? '' : ' (can use every agent)'}</option>)}
                <option value="__judge">LLM as a judge (compares the work with the main goal)</option>
              </select>
            </label>
            {form.kind === 'agent' && (
              <img className="sw-form__pic" src={avatarFor(config.avatar, form.agent || undefined).posterUrl} alt="" />
            )}
          </div>
          <label>{form.kind === 'judge' ? 'What to check' : 'What this step should do'}
            <textarea rows={5} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })}
                      placeholder="The agent also gets the main goal and the earlier steps' results." />
          </label>
          <label className="sw-check"><input type="checkbox" checked={form.review} onChange={(e) => setForm({ ...form, review: e.target.checked })} />
            Check it before it's done (the goal waits for you after this step)</label>
        </fieldset>
        <div className="sw-form__acts">
          <button type="submit" className="sw-btn sw-btn--primary" disabled={busy || !changed}>{step ? 'Save changes' : 'Add step'}</button>
          {step && <>
            <button type="button" className="sw-btn sw-btn--quiet" disabled={i === 0} onClick={() => act(() => api.swarmPost(`${base}/move`, { by: -1 }))}>← Move left</button>
            <button type="button" className="sw-btn sw-btn--quiet" disabled={i === goal.steps.length - 1} onClick={() => act(() => api.swarmPost(`${base}/move`, { by: 1 }))}>Move right →</button>
            <button type="button" className="sw-btn sw-btn--danger" onClick={async () => {
              if (window.confirm(`Remove the step “${step.title}”?`) && await act(() => api.swarmRemoveStep(goal.id, step.id))) onClose();
            }}>Remove step</button>
          </>}
        </div>
      </form>
    </Dialog>
  );
}

/** On a judge's screen: pick the issues to fix, who fixes them, and run the next iteration (fix → judge again). */
function NextIteration({ goal, step, act }: {
  goal: SwarmGoal; step: SwarmStep; act: (fn: () => Promise<SwarmBoard>) => Promise<boolean>;
}) {
  const issues = (step.verdict?.checks ?? []).filter((c) => !c.ok);
  const [picked, setPicked] = useState<number[]>(issues.map((_, n) => n));
  const [extra, setExtra] = useState('');
  const j = goal.steps.indexOf(step);
  const makers = goal.steps.slice(0, j).filter((x) => x.kind === 'agent');
  const [target, setTarget] = useState(makers[makers.length - 1]?.id ?? '');
  const t = makers.find((x) => x.id === target);
  const fixes = [...picked.map((n) => issues[n].fix || `${issues[n].criterion}: ${issues[n].note}`),
                 ...extra.split('\n').map((x) => x.trim()).filter(Boolean)];
  const between = t ? goal.steps.slice(goal.steps.indexOf(t) + 1, j).map((x) => x.title) : [];
  if (!makers.length) return null;
  if (!issues.length && step.verdict?.pass) {
    return <p className="sw-note">Nothing to fix. {step.status === 'review' ? 'Accept it, then ' : ''}▶ Run goal goes on to the next steps (e.g. Commit and Deploy).</p>;
  }
  return (
    <section className="sw-iter" aria-label="Next iteration">
      <h3>Next iteration ({(goal.iteration ?? 1) + 1})</h3>
      <ol className="sw-iter__steps">
        <li>
          <div className="sw-iter__head"><b>Pick the fixes</b>
            {issues.length > 1 && <>
              <button type="button" className="sw-btn sw-btn--quiet" onClick={() => setPicked(issues.map((_, n) => n))}>Select all</button>
              <button type="button" className="sw-btn sw-btn--quiet" onClick={() => setPicked([])}>Select none</button>
            </>}
          </div>
          {issues.length > 0 && (
            <ul className="sw-fixes" aria-label="Suggested fixes">
              {issues.map((c, n) => (
                <li key={n}>
                  <label className="sw-check">
                    <input type="checkbox" checked={picked.includes(n)}
                           onChange={(e) => setPicked(e.target.checked ? [...picked, n].sort() : picked.filter((x) => x !== n))} />
                    <span><b>{c.criterion}</b> — {c.fix || c.note}{c.fix && c.note ? <span className="sw-fixes__why"> Why: {c.note}</span> : null}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <label className="sw-iter__extra">Anything else to fix (optional, one per line)
            <textarea rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="e.g. Use NHS colours" />
          </label>
        </li>
        <li>
          <b>Who fixes them</b>
          <select aria-label="Step that fixes them" value={target} onChange={(e) => setTarget(e.target.value)}>
            {makers.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </li>
        <li>
          <b>Run it</b>
          <button type="button" className="sw-btn sw-btn--primary" disabled={!fixes.length || !t}
                  onClick={() => act(() => api.swarmPost(`/goals/${goal.id}/steps/${step.id}/iterate`, { fixes, target }))}>
            ▶ Fix {fixes.length} issue{fixes.length === 1 ? '' : 's'} and judge again
          </button>
          {t && <p className="sw-note">“{t.title}” runs with these fixes{between.length ? `, then ${between.join(', ')}` : ''}, then this judge scores
            it again. The goal stops here so you can check the new score before Commit and Deploy.</p>}
        </li>
      </ol>
    </section>
  );
}

const ago = (ts: number) => new Date(ts * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Every run, kept whether or not the work is ever committed, so you can compare models. */
function RunLog({ board }: { board: SwarmBoard }) {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState('');
  const [data, setData] = useState<{ runs: SwarmRun[]; models: SwarmModelStats[] } | null>(null);
  const [view, setView] = useState<SwarmRun | null>(null);
  const [error, setError] = useState('');
  const c = board.counts;
  const key = `${c.running}-${c.queued}-${c.done}-${c.failed}-${c.waiting}`;
  useEffect(() => {
    if (!open) return;
    api.swarmRuns(goal).then(setData).catch((e) => setError((e as Error).message));
  }, [open, goal, key]);
  const goals = [...board.goals, ...board.archived];
  return (
    <details className="sw-log" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Run log — every run, for comparing models</summary>
      <div className="sw-log__body">
        <label className="sw-log__filter">Goal
          <select value={goal} onChange={(e) => setGoal(e.target.value)}>
            <option value="">All goals</option>
            {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        </label>
        {error && <p className="sw-error">{error}</p>}
        {data && data.runs.length === 0 && <p className="sw-note">No runs yet.</p>}
        {data && data.models.length > 0 && (
          <div className="sw-table-wrap">
            <table className="sw-table" aria-label="How each model did">
              <thead><tr><th>Model</th><th>Used for</th><th>Runs</th><th>Finished</th><th>Failed</th><th>Avg time</th><th>Avg judge score</th><th>Avg length</th></tr></thead>
              <tbody>{data.models.map((m) => (
                <tr key={m.model + m.kind}><td>{m.model}</td><td>{m.kind === 'judge' ? 'Judging' : 'Doing steps'}</td><td>{m.runs}</td>
                  <td>{m.runs ? Math.round((100 * m.finished) / m.runs) : 0}%</td><td>{m.failed}</td><td>{m.avg_seconds}s</td>
                  <td>{m.avg_score ?? '—'}</td><td>{m.avg_chars.toLocaleString()} chars</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {data && data.runs.length > 0 && (
          <div className="sw-table-wrap">
            <table className="sw-table" aria-label="Runs">
              <thead><tr><th>When</th><th>Goal</th><th>Step</th><th>Agent · model</th><th>Iteration</th><th>Result</th><th>Time</th><th>Score</th><th /></tr></thead>
              <tbody>{data.runs.map((r) => (
                <tr key={r.id}><td>{ago(r.ts)}</td><td>{r.goal}</td><td>{r.step}</td><td>{r.agent} · {r.model}</td><td>{r.iteration}</td>
                  <td><span className={`sw-lozenge is-${r.status}`}>{LABEL[r.status] ?? r.status}</span></td><td>{r.seconds}s</td>
                  <td>{r.score ?? '—'}</td>
                  <td><button type="button" className="sw-btn sw-btn--quiet" onClick={() => api.swarmRun(r.id).then(setView)}>View</button></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {view && (
        <Dialog wide title={`${view.step} · run ${view.run}`} onClose={() => setView(null)}>
          <p className="sw-note">{view.goal} · iteration {view.iteration} · {view.agent} · {view.model} · {view.seconds}s · {LABEL[view.status] ?? view.status}</p>
          {view.feedback && <><h3>Feedback it was given</h3><pre className="sw-output">{view.feedback}</pre></>}
          {view.error && <p className="sw-error">{view.error}</p>}
          <h3>Result</h3>
          <pre className="sw-output">{view.output || '(nothing)'}</pre>
        </Dialog>
      )}
    </details>
  );
}
