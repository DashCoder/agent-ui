import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { SwarmBoard, SwarmCode, SwarmGoal, SwarmPreset, SwarmSettings, SwarmGoalIn, SwarmModelStats, SwarmRun, SwarmStatus, SwarmStep, SwarmStepIn } from '../api/types';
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
  const [settingsOpen, setSettingsOpen] = useState(false);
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
          {(c.cost ?? 0) > 0 && <li title="All runs on the board so far">{money(c.cost)} spent</li>}
          <li className="sw-counts__max">Up to {board.maxParallel} at once</li>
        </ul>
        <div className="sw-bar__actions">
          <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost('/run-all'))}>▶ Run all goals</button>
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => setOpen({ kind: 'goal', id: null })}>+ New goal</button>
        </div>
      </div>
      {board.settings && <SettingsBar s={board.settings} onOpen={() => setSettingsOpen(true)} />}
      {settingsOpen && board.settings && <SettingsDialog s={board.settings} act={act} onClose={() => setSettingsOpen(false)} />}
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
        <GoalDialog goal={open.id ? g : undefined} templates={board.templates.map((t) => t.title)} github={board.github}
                    settings={board.settings} act={act}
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
  const [show, setShow] = useState(false);
  const [peek, setPeek] = useState<SwarmStep | null>(null);
  const [starting, setStarting] = useState(false);
  const [choice, setChoice] = useState(false);
  const [fromBranch, setFromBranch] = useState(false);
  const first = goal.steps.find((x) => x.status !== 'done');
  const waiting = first && (first.status === 'review' || first.status === 'approval') ? first : undefined;
  const page = latestPage(goal);
  const site = deployedUrl(goal);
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
            {goal.spent?.cost != null && <span className="sw-goal__spent" title="All runs of this goal so far">{money(goal.spent.cost, goal.spent.estimated)} spent</span>}
          </span>
          {goal.code && goal.steps.some(isShip) && (
            <span className="sw-goal__repo" title={`Branch ${goal.code.branch}`}>⎇ {repoName(goal.code, board.github, goal.uses?.github?.login)}</span>
          )}
          {goal.auto && !running && goal.steps.some((x) => x.status === 'review' || x.status === 'approval') && (
            <span className="sw-goal__paused">✋ Paused: waiting for you</span>
          )}
        </button>
        {board.settings && <ModelPick goal={goal} s={board.settings} act={act} onOther={onGoal} />}
        <div className="sw-goal__actions">
          {running || goal.auto
            ? <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`/goals/${goal.id}/stop`))}>■ Stop</button>
            : <button type="button" className="sw-btn sw-btn--primary" disabled={starting} onClick={async () => {
                if (waiting) return setChoice(true);
                setStarting(true);
                await act(() => api.swarmPost(`/goals/${goal.id}/run`));
                setStarting(false);
              }}>{starting ? <><span className="sw-spin sw-spin--light" aria-hidden="true" /> Starting…</> : '▶ Run goal'}</button>}
          {!running && !goal.auto && goal.steps.some((x) => x.status !== 'idle') && (
            <button type="button" className="sw-btn sw-btn--quiet" onClick={() => setChoice(true)}>↻ Run again…</button>
          )}
          {page && <button type="button" className="sw-btn" onClick={() => setShow(true)} title={`The page from “${page.from.title}”`}>👁 Preview</button>}
          {!page && !goal.uses?.github && goal.steps.some((x) => x.status !== 'idle') && (
            <button type="button" className="sw-btn" disabled title="No step has returned a page yet. Run Build UI (it ends its reply with the whole page), or give the goal a GitHub token to preview its branch.">👁 No page yet</button>
          )}
          {goal.uses?.github && (
            <button type="button" className="sw-btn" onClick={() => setFromBranch(true)} title={`index.html on ${branchOf(goal)}, read with the goal's GitHub token`}>👁 From GitHub</button>
          )}
          {site && <a className="sw-btn" href={site} target="_blank" rel="noopener noreferrer" title={site}>🔗 Live site</a>}
          <button type="button" className="sw-btn sw-btn--quiet" onClick={() => act(() => api.swarmPost(`/goals/${goal.id}/archive`))}>Archive</button>
        </div>
        {show && page && <LazyPreview load={() => stepPage(goal, page.from)} title={`${goal.title} — ${page.from.title}`}
                                      onClose={() => setShow(false)} fix={{ goal, from: page.from, act }} />}
        {fromBranch && <LazyPreview load={() => branchPage(goal)} title={`${goal.title} — index.html on ${branchOf(goal) ?? 'the branch'}`}
                                    onClose={() => setFromBranch(false)} fix={page ? { goal, from: page.from, act } : undefined} />}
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
              {s.status === 'running' && <span className="sw-card__now">{nowText(s)}</span>}
              {s.status === 'approval' && <span className="sw-card__now">The agent asks for your OK</span>}
              {s.verdict && <span className="sw-card__now">Judge: {s.verdict.score}/5</span>}
              {!BUSY.includes(s.status) && s.facts?.branch && <span className="sw-card__now" title={`Branch ${s.facts.branch}`}>⎇ {s.facts.branch}</span>}
              {!s.facts?.branch && goal.code && /commit/i.test(s.title) && (
                <span className="sw-card__now" title={`Will create branch ${goal.code.branch} in ${repoName(goal.code, board.github, goal.uses?.github?.login)}`}>Will create ⎇ {goal.code.branch}</span>
              )}
              {!BUSY.includes(s.status) && s.facts?.url && <span className="sw-card__now" title={s.facts.url}>🔗 {s.facts.url.replace(/^https?:\/\//, '')}</span>}
              {s.activity && <span className="sw-card__cost" title="Cost of the latest run (≈ = estimate)">{money(s.activity.cost, s.activity.costEstimated, s.activity.free)}</span>}
              <span className="sw-card__foot">
                <span className="sw-card__who">
                  <img src={avatarFor(config.avatar, s.agent || undefined).posterUrl} alt="" />
                  {s.kind === 'judge' ? 'LLM judge' : agent(s.agent)}
                </span>
                <span className={`sw-lozenge is-${s.status}`}>{LABEL[s.status]}</span>
              </span>
            </button>
            {(s.log?.length ?? 0) > 0 && <LogButton step={s} onStop={() => act(() => api.swarmPost(`/goals/${goal.id}/steps/${s.id}/stop`))} />}
            {!BUSY.includes(s.status) && s.kind === 'agent' && htmlPreview(s.output) && (
              <button type="button" className="sw-card__peek" aria-label={`Preview the page from ${s.title}`} onClick={() => setPeek(s)}>👁</button>
            )}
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
      {choice && (
        <Dialog title={`Run “${goal.title}”`} onClose={() => setChoice(false)}>
          {waiting && <p><b>“{waiting.title}”</b> is waiting for you{waiting.status === 'approval' ? ' to approve what the agent asked' : ' to check its result'}.</p>}
          <div className="sw-choices">
            {waiting?.status === 'review' && (
              <button type="button" className="sw-btn sw-btn--primary" onClick={async () => {
                setChoice(false); await act(() => api.swarmPost(`/goals/${goal.id}/run`, { start: 'continue' }));
              }}>✓ Accept “{waiting.title}” and continue</button>
            )}
            {waiting && <button type="button" className="sw-btn" onClick={() => { setChoice(false); onStep(waiting.id); }}>Open “{waiting.title}”</button>}
            <button type="button" className="sw-btn" onClick={async () => {
              setChoice(false); await act(() => api.swarmPost(`/goals/${goal.id}/run`, { start: 'start' }));
            }}>↻ Run again from the start</button>
          </div>
          <p className="sw-note">“Run again from the start” runs every step again, e.g. after you changed the goal. Earlier runs stay in the Run log.</p>
        </Dialog>
      )}
      {peek && <LazyPreview load={() => stepPage(goal, peek)} title={`${goal.title} — ${peek.title}`} onClose={() => setPeek(null)}
                            fix={{ goal, from: peek, act }} />}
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

function GoalDialog({ goal, templates, github, settings, act, onClose, onSave }: {
  goal?: SwarmGoal; templates: string[]; github?: SwarmBoard['github']; settings?: SwarmSettings; onClose: () => void;
  act?: (fn: () => Promise<SwarmBoard>) => Promise<boolean>; onSave: (g: SwarmGoalIn) => Promise<void>;
}) {
  const [model, setModel] = useState<{ provider: '' | 'ollama' | 'openrouter'; model: string }>(goal?.model ?? { provider: '', model: '' });
  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [prompt, setPrompt] = useState(goal?.prompt ?? '');
  const [resources, setResources] = useState((goal?.resources ?? []).join('\n'));
  const [steps, setSteps] = useState<string[]>(NEW_GOAL_STEPS);
  const [code, setCode] = useState<SwarmCode>(goal?.code ?? defaultCode(goal?.title ?? ''));
  const [codeEdited, setCodeEdited] = useState(!!goal?.code);
  const editCode = (patch: Partial<SwarmCode>) => { setCodeEdited(true); setCode({ ...code, ...patch }); };
  const protectedRepo = (github?.protected ?? ['agent-ui', 'agent-api', 'inagentic-server']).includes(code.repo.toLowerCase());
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
        void onSave({ title, description, prompt, resources: links(), code, model, ...(goal ? {} : { steps }) });
      }}>
        <label>Label<input value={title} onChange={(e) => { setTitle(e.target.value); if (!codeEdited) setCode(defaultCode(e.target.value)); }} required maxLength={120} placeholder="e.g. HL7 v2 Practise quiz" /></label>
        {settings && (
          <fieldset className="sw-code" aria-label="Model and key">
            <legend>Model and key for this goal</legend>
            {settings.canChooseModel ? (
              <>
                <ModelFields value={model} onChange={setModel} s={settings} defaultLabel={`Board default (${defaultModelLabel(settings)})`} />
                {settings.mode === 'hermes' && <p className="sw-note">{HERMES_NOTE}</p>}
              </>
            ) : <p className="sw-note">Agents run through Hermes, which uses its own model (change it on Model &amp; tools).</p>}
            {goal ? <KeyField goal={goal} act={act!} /> : <p className="sw-note">Uses the board's OpenRouter key. After adding the goal you can give it its own.</p>}
          </fieldset>
        )}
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
        <fieldset className="sw-code">
          <legend>Where the code goes</legend>
          <p className="sw-note">Builds go to a repository of their own, never to this app's code. The agent works on the branch and opens a pull request into main for you to review.</p>
          <div className="sw-form__row">
            <label>GitHub account or organisation
              <input value={code.owner} onChange={(e) => editCode({ owner: e.target.value.trim() })}
                     placeholder={goal?.uses?.github?.login || github?.owner || "the agent's own account"} pattern="[A-Za-z0-9_.\-]*" />
            </label>
            <label>Repository
              <input value={code.repo} onChange={(e) => editCode({ repo: e.target.value.trim() })} required pattern="[A-Za-z0-9_.\-]+" />
            </label>
          </div>
          <label>Branch it creates
            <input value={code.branch} onChange={(e) => editCode({ branch: e.target.value.trim() })} required pattern="[A-Za-z0-9_.\/\-]+" />
          </label>
          {protectedRepo && <p className="sw-error" role="alert">{code.repo} is this app's own code: pick a new repository for the build.</p>}
          {['main', 'master'].includes(code.branch) && <p className="sw-error" role="alert">Use a branch for review, not {code.branch}.</p>}
          <label className="sw-check"><input type="checkbox" checked={code.create} onChange={(e) => editCode({ create: e.target.checked })} />
            Create it as a private repository if it doesn't exist</label>
          <p className="sw-plan">The agent will use <b>{repoName(code, github, goal?.uses?.github?.login)}</b>{code.create ? ' (creating it if needed)' : ''} and create the branch <code>{code.branch}</code>.</p>
          {goal && act ? <GithubTokenField goal={goal} code={code} act={act} />
            : <p className="sw-note">After adding the goal you can give it its own GitHub token here.</p>}
          {!goal?.uses?.github && <GiveAccess code={code} github={github} open={!code.create} />}
        </fieldset>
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
  if (!text) return null;
  const fenced = [...text.matchAll(/```[ \t]*(html?|xhtml)?[^\n]*\n([\s\S]*?)(?:```|$)/gi)]
    .filter((m) => m[1] || /<(!doctype html|html[\s>]|body[\s>])/i.test(m[2]))
    .map((m) => m[2].trim())
    .filter((h) => /<[a-z!][\s\S]*>/i.test(h));
  if (fenced.length) return fenced[fenced.length - 1];
  const raw = text.match(/<!doctype html[\s\S]*?(?:<\/html>|$)|<html[\s>][\s\S]*?(?:<\/html>|$)/i);   // a page with no code fence
  return raw ? raw[0] : null;
}

/** The newest page made in a goal (by the steps before `before`, or all of them): what Preview shows. */
export function latestPage(goal: SwarmGoal, before = goal.steps.length): { html: string; from: SwarmStep } | null {
  for (let n = Math.min(before, goal.steps.length) - 1; n >= 0; n--) {
    const s = goal.steps[n];
    const html = s.kind === 'agent' ? htmlPreview(s.output) : null;
    if (html) return { html, from: s };
  }
  return null;
}
const deployedUrl = (goal: SwarmGoal) => [...goal.steps].reverse().map((s) => s.facts?.url).find((u) => !!u && /^https?:\/\//i.test(u));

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
  const [full, setFull] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const base = step ? `/goals/${goal.id}/steps/${step.id}` : '';
  const busy = !!step && BUSY.includes(step.status);
  const [starting, setStarting] = useState(false);
  useEffect(() => { if (busy || error) setStarting(false); }, [busy, error]);
  const now = useNow(busy);
  const changed = !step || (['title', 'prompt', 'agent', 'kind', 'review'] as const).some((k) => form[k] !== step[k]);
  const [fullText, setFullText] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [fromBranch, setFromBranch] = useState(false);
  const cut = !!step && !busy && (step.outputSize ?? 0) > step.output.length;
  useEffect(() => {
    setFullText(null);
    if (cut && step) api.swarmOutput(goal.id, step.id).then((r) => setFullText(r.text)).catch(() => undefined);
  }, [cut, goal.id, step?.id, step?.outputSize]);   // eslint-disable-line react-hooks/exhaustive-deps
  const html = step ? htmlPreview(fullText ?? step.output) : null;
  const i = step ? goal.steps.indexOf(step) : -1;
  const page = html && step ? { html, from: step } : step ? latestPage(goal, i) : null;
  const site = step ? deployedUrl(goal) : undefined;

  return (
    <Dialog wide onClose={onClose} title={step
      ? <><StatusIcon status={step.status} /> {step.title} <span className={`sw-lozenge is-${step.status}`}>{LABEL[step.status]}</span></>
      : 'New step'}>
      <p className="sw-note">Goal: <b>{goal.title}</b>{step ? ` · step ${i + 1} of ${goal.steps.length}` : ''}{step?.runs ? ` · run ${step.runs} time${step.runs > 1 ? 's' : ''}` : ''}</p>
      {error && <p className="sw-error" role="alert">{error}</p>}
      {step && (busy || starting) && (
        <div className="sw-running" role="status" aria-label="This step is running">
          <span className="sw-spin" aria-hidden="true" />
          <div>
            <b>{starting && !busy ? 'Starting…' : step.status === 'queued' ? 'Queued: waiting for a free slot' : 'Running now'}</b>
            {busy && step.startedAt && <span> · for {dur(now - step.startedAt)}</span>}
            {busy && <span className="sw-running__what"> · {nowText(step)}</span>}
            <div className="sw-note">You can close this window: it keeps running, and the tile shows its progress.</div>
          </div>
          {busy && <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`${base}/stop`))}>■ Stop</button>}
        </div>
      )}

      {step?.status === 'approval' && step.approval && (
        <div className="sw-ask sw-ask--approval">
          <p><b>✋ The agent asks for your OK:</b> {step.approval.prompt}</p>
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => act(() => api.swarmPost(`${base}/approve`, { approve: true }))}>Approve</button>
          <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`${base}/approve`, { approve: false }))}>Decline</button>
        </div>
      )}
      {step && goal.code && /commit/i.test(step.title) && !['review', 'approval', 'done'].includes(step.status) && (
        <section className="sw-approving sw-approving--plan" aria-label="What it will do">
          <h3>What it will do</h3>
          <dl>
            <div><dt>Repository</dt><dd>{repoName(goal.code, board.github, goal.uses?.github?.login)}{goal.code.create ? ' — created as a private repository if it doesn\'t exist' : ' — must already exist, with the agent allowed to push'}</dd></div>
            <div><dt>Branch it creates</dt><dd><code>{goal.code.branch}</code> (from main)</dd></div>
            <div><dt>Then</dt><dd>Pushes the branch and opens a pull request into main. It doesn't merge.</dd></div>
          </dl>
          <p className="sw-note">Change these under the Main goal → Where the code goes.</p>
          <GiveAccess code={goal.code} github={board.github} open={!goal.code.create} />
        </section>
      )}
      {step && (step.status === 'review' || step.status === 'approval') && step.kind === 'agent' && (isShip(step) || hasFacts(step)) && (
        <Approving step={step} plan={goal.code} github={board.github} onAsk={() => act(() => api.swarmPost(`${base}/run`, { feedback: ASK_FACTS }))} />
      )}
      {step?.status === 'review' && (
        <div className="sw-ask">
          <p><b>✋ Check the result.</b> {step.verdict && !step.verdict.pass ? 'The judge scored it below 4/5. ' : ''}Accept it, or ask for changes below.</p>
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => act(() => api.swarmPost(`${base}/accept`))}>
            {step.facts?.branch && /commit/i.test(step.title) ? `Accept the commit on ${step.facts.branch}` : "Accept — it's done"}
          </button>
        </div>
      )}

      {step && !busy && (step.log?.length ?? 0) > 0 && (
        <details className="sw-runlog"><summary>Log of this run</summary><LiveLog step={step} tail={false} /></details>
      )}
      {(page || site) && (
        <div className="sw-preview-bar">
          {html && <button type="button" className="sw-btn" aria-pressed={preview} onClick={() => setPreview((v) => !v)}>{preview ? 'Show the text' : '👁 Preview the page'}</button>}
          {page && <button type="button" className="sw-btn" onClick={() => { setFixOpen(false); setFull(true); }}>
            {html ? '⛶ Full screen' : `👁 Preview the page from “${page.from.title}”`}</button>}
          {page && !busy && <button type="button" className="sw-btn" onClick={() => { setFixOpen(true); setFull(true); }}>✎ Report an issue to fix</button>}
          {site && <a className="sw-btn" href={site} target="_blank" rel="noopener noreferrer">🔗 Open the deployed site ↗</a>}
        </div>
      )}
      {full && page && <LazyPreview load={() => (page.from === step ? Promise.resolve(page.html) : stepPage(goal, page.from))}
                                    title={page.from.title} onClose={() => setFull(false)}
                                    fix={{ goal, from: page.from, current: step, act, startOpen: fixOpen }} />}
      {fromBranch && <LazyPreview load={() => branchPage(goal)} title={`index.html on ${branchOf(goal) ?? 'the branch'}`}
                                  onClose={() => setFromBranch(false)} fix={page ? { goal, from: page.from, current: step, act } : undefined} />}
      {step && step.kind === 'judge' && !page && !busy && (
        <p className="sw-hint">No page to preview yet: none of the steps before this one returned a page.
          {goal.uses?.github ? ' Use “👁 Preview index.html from GitHub” to see the page on the goal\'s branch (or main).' : ''}
          {' '}Run Build UI again: it now always ends its reply with the whole page.</p>
      )}
      {step && !busy && step.kind === 'agent' && !page && step.status !== 'idle' && /build|ui|page|site|app|front/i.test(step.title) && (
        <p className="sw-hint">No page to preview in this result: the agent didn't include the page in its reply.
          {goal.uses?.github ? ' If it committed the files, use “👁 Preview index.html from GitHub”.' : ''}
          {' '}To get one, write in “Changes you'd like”: <i>Reply with the whole page in one ```html block.</i></p>
      )}
      {step && goal.uses?.github && (
        <div className="sw-preview-bar"><button type="button" className="sw-btn" onClick={() => setFromBranch(true)}>👁 Preview index.html from GitHub</button></div>
      )}
      {step && (step.output || step.progress.length > 0 || step.error || busy) && (
        <section className="sw-result" aria-label="Result">
          {step.error && <p className="sw-error">{step.error}</p>}
          {busy && <LiveLog step={step} tail={false} onStop={() => act(() => api.swarmPost(`${base}/stop`))} />}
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
              {preview && html
                ? <iframe className="sw-preview" title={`Preview of ${step.title}`} sandbox="allow-scripts" srcDoc={html} />
                : <pre className="sw-output">{showAll && fullText ? fullText : step.output}</pre>}
              {cut && (
                <button type="button" className="sw-btn sw-btn--quiet" onClick={() => setShowAll((v) => !v)} disabled={!fullText}>
                  {showAll ? 'Show the start and end only' : `Show the whole result (${(step.outputSize ?? 0).toLocaleString()} characters)`}</button>
              )}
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

      {step && step.kind === 'agent' && !busy && board.settings?.canChooseModel && !(board.settings.mode === 'hermes' && isShip(step)) && (
        <div className="sw-runwith" role="group" aria-label="Run with a model">
          <span>Run with:</span>
          {board.settings.presets.map((p) => (
            <button key={p.id} type="button" className={`sw-btn ${sameModel(goal, p) ? 'is-on' : ''}`} disabled={!p.ready || changed}
                    title={p.ready ? `${p.note} — ${p.model}` : 'Add an OpenRouter key first (⚙ Board settings)'}
                    onClick={async () => {
                      setStarting(true);
                      if (await act(() => api.swarmEditGoal(goal.id, goalBody(goal, { model: { provider: p.provider, model: p.model } }))))
                        await act(() => api.swarmPost(`${base}/run`, { feedback }));
                    }} aria-label={`Run with ${p.label}`}>▶ {p.short ?? p.label}</button>
          ))}
          <span className="sw-note">Sets this goal's model, then runs the step. Compare the results in the Run log.</span>
        </div>
      )}
      <div className="sw-runbar">
        {step && (busy
          ? <button type="button" className="sw-btn" onClick={() => act(() => api.swarmPost(`${base}/stop`))}>■ Stop</button>
          : <button type="button" className="sw-btn sw-btn--primary" disabled={changed} title={changed ? 'Save your changes first' : undefined}
                    onClick={async () => { setStarting(true); if (await act(() => api.swarmPost(`${base}/run`, { feedback }))) { setFeedback(''); setPreview(false); } else setStarting(false); }}>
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
  const [data, setData] = useState<{ runs: SwarmRun[]; models: SwarmModelStats[]; totalCost?: number | null; totalEstimated?: boolean } | null>(null);
  const [view, setView] = useState<SwarmRun | null>(null);
  const [peek, setPeek] = useState(false);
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
        {data?.totalCost != null && <p className="sw-note">Total: <b>{money(data.totalCost, data.totalEstimated)}</b>{data.totalEstimated ? ' (partly estimated)' : ''}</p>}
        {data && data.models.length > 0 && (
          <div className="sw-table-wrap">
            <table className="sw-table" aria-label="How each model did">
              <thead><tr><th>Model</th><th>Used for</th><th>Runs</th><th>Finished</th><th>Failed</th><th>Avg time</th><th>Avg judge score</th><th>Avg length</th><th>Cost</th></tr></thead>
              <tbody>{data.models.map((m) => (
                <tr key={m.model + m.kind}><td>{m.model}</td><td>{m.kind === 'judge' ? 'Judging' : 'Doing steps'}</td><td>{m.runs}</td>
                  <td>{m.runs ? Math.round((100 * m.finished) / m.runs) : 0}%</td><td>{m.failed}</td><td>{m.avg_seconds}s</td>
                  <td>{m.avg_score ?? '—'}</td><td>{m.avg_chars.toLocaleString()} chars</td>
                  <td>{m.total_cost != null ? money(m.total_cost, !!m.cost_estimated) : '—'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {data && data.runs.length > 0 && (
          <div className="sw-table-wrap">
            <table className="sw-table" aria-label="Runs">
              <thead><tr><th>When</th><th>Goal</th><th>Step</th><th>Agent · model</th><th>Iteration</th><th>Result</th><th>Time</th><th>Tokens in / out</th><th>Cost</th><th>Score</th><th /></tr></thead>
              <tbody>{data.runs.map((r) => (
                <tr key={r.id}><td>{ago(r.ts)}</td><td>{r.goal}</td><td>{r.step}</td><td>{r.agent} · {r.model}</td><td>{r.iteration}</td>
                  <td><span className={`sw-lozenge is-${r.status}`}>{LABEL[r.status] ?? r.status}</span></td><td>{r.seconds}s</td>
                  <td>{r.tokens_in != null ? `${r.tokens_in.toLocaleString()} / ${(r.tokens_out ?? 0).toLocaleString()}` : '—'}</td>
                  <td>{r.cost != null ? money(r.cost, !!r.cost_estimated) : '—'}</td>
                  <td>{r.score ?? '—'}</td>
                  <td><button type="button" className="sw-btn sw-btn--quiet" onClick={() => api.swarmRun(r.id).then(setView)}>View</button></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {view && (
        <Dialog wide title={`${view.step} · run ${view.run}`} onClose={() => setView(null)}>
          <p className="sw-note">{view.goal} · iteration {view.iteration} · {view.agent} · {view.model} · {view.seconds}s · {LABEL[view.status] ?? view.status}
            {view.cost != null ? ` · ${money(view.cost, !!view.cost_estimated)}` : ''}</p>
          {view.feedback && <><h3>Feedback it was given</h3><pre className="sw-output">{view.feedback}</pre></>}
          {view.error && <p className="sw-error">{view.error}</p>}
          <h3>Result</h3>
          {view.output && htmlPreview(view.output) && (
            <div className="sw-preview-bar"><button type="button" className="sw-btn" onClick={() => setPeek(true)}>👁 Preview this run's page</button></div>
          )}
          <pre className="sw-output">{view.output || '(nothing)'}</pre>
        </Dialog>
      )}
      {view && peek && view.output && (
        <FullPreview html={htmlPreview(view.output)!} title={`${view.step} · run ${view.run} · ${view.model}`} onClose={() => setPeek(false)} />
      )}
    </details>
  );
}

/** A clock that ticks every second while something is shown (for "running 4m 12s", "last activity 9s ago"). */
function useNow(on = true) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

const dur = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};
/** US$ with enough digits for small amounts; ≈ when it's an estimate (tokens × list price). */
export function money(cost: number | null | undefined, estimated = false, free = false): string {
  if (free) return 'Free (local)';
  if (cost === null || cost === undefined) return 'Cost unknown';
  const v = cost === 0 ? '0.00' : cost < 0.01 ? cost.toFixed(4) : cost < 1 ? cost.toFixed(3) : cost.toFixed(2);
  return `${estimated ? '≈ ' : ''}US$${v}`;
}
const kchars = (n = 0) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** No news from the model for this long while it writes or uses a tool looks stuck. Reading a long task on a local
 * model is quiet by nature, so it gets longer. */
const STUCK_S = { writing: 120, tool: 180, reading: 600 } as const;

function nowText(s: SwarmStep): string {
  const a = s.activity;
  if (!a) return s.progress[s.progress.length - 1] ?? 'Starting…';
  if (a.phase === 'writing') return `Writing · ${kchars(a.chars)} characters`;
  if (a.phase === 'tool') return s.progress[s.progress.length - 1] ?? 'Using a tool…';
  return 'Reading the task…';
}

function stuck(s: SwarmStep, now: number): number | null {
  const a = s.activity;
  if (s.status !== 'running' || !a?.lastAt) return null;
  const quiet = now - a.lastAt;
  return quiet > STUCK_S[a.phase ?? 'reading'] ? quiet : null;
}

/** What a step is doing, live: counters, a warning if it looks stuck, the log, and the newest output. */
export function LiveLog({ step, onStop, tail: showTail = true }: { step: SwarmStep; onStop?: () => void; tail?: boolean }) {
  const live = BUSY.includes(step.status);
  const now = useNow(live);
  const a = step.activity ?? {};
  const quiet = stuck(step, now);
  const end = step.finishedAt ?? now;
  const tail = step.output.slice(-700);
  return (
    <div className="sw-live" aria-label={`Log of ${step.title}`}>
      <dl className="sw-live__stats">
        <div><dt>Status</dt><dd><StatusIcon status={step.status} /> {LABEL[step.status]}</dd></div>
        {step.startedAt && <div><dt>{live ? 'Running for' : 'Took'}</dt><dd>{dur(end - step.startedAt)}</dd></div>}
        {a.model && <div><dt>Model</dt><dd>{a.model}</dd></div>}
        {live && a.lastAt && <div><dt>Last activity</dt><dd>{dur(now - a.lastAt)} ago</dd></div>}
        <div><dt>Written so far</dt><dd>{(a.chars ?? step.output.length).toLocaleString()} characters (≈{Math.round((a.chars ?? step.output.length) / 4).toLocaleString()} tokens)</dd></div>
        <div><dt>Cost{live ? ' so far' : ''}</dt><dd>{money(a.cost, a.costEstimated, a.free)}</dd></div>
        {(a.tokensIn ?? 0) > 0 && <div><dt>Tokens used{a.tokensEstimated ? ' (≈)' : ''}</dt><dd>{a.tokensIn!.toLocaleString()} in · {(a.tokensOut ?? 0).toLocaleString()} out{a.rounds ? ` · ${a.rounds} round${a.rounds > 1 ? 's' : ''}` : ''}</dd></div>}
      </dl>
      {quiet !== null && (
        <p className="sw-live__warn" role="status">
          ⚠ Nothing new for {dur(quiet)}. It may be stuck{a.phase === 'reading' ? ' (or a slow local model is still reading)' : ''}.
          {onStop && <> <button type="button" className="sw-btn" onClick={onStop}>■ Stop it</button></>}
        </p>
      )}
      {a.free ? <p className="sw-note">Local model: no token costs, but long tasks are slow.</p>
        : a.cost === null ? <p className="sw-note">No price is known for this model, so its cost can't be estimated (add it to PRICES in agent-api's llm.py).</p>
        : a.costEstimated ? <p className="sw-note">≈ is an estimate: tokens × the model's list price{live ? ', plus about 4 characters a token for what it is writing now' : ''}.</p>
        : <p className="sw-note">The cost reported by OpenRouter.</p>}
      <ol className="sw-live__log">
        {(step.log ?? []).map((l, n) => (
          <li key={n}><time>{new Date(l.t * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time> {l.text}</li>
        ))}
      </ol>
      {live && showTail && tail && (<>
        <p className="sw-note">Newest output:</p>
        <pre className="sw-live__tail">{step.output.length > 700 ? '…' : ''}{tail}</pre>
      </>)}
    </div>
  );
}

/** The Log button on a step's tile: a popover with what's going on, updated live. */
function LogButton({ step, onStop }: { step: SwarmStep; onStop: () => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null);
    };
    window.addEventListener('keydown', close);
    window.addEventListener('mousedown', close);
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('mousedown', close); };
  }, [pos]);
  const toggle = () => {
    if (pos) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    const w = Math.min(440, window.innerWidth - 16);
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) });
  };
  const quiet = stuck(step, Date.now() / 1000);
  return (
    <>
      <button type="button" ref={btn} className={`sw-card__log ${quiet !== null ? 'is-warn' : ''}`} aria-expanded={!!pos}
              aria-label={`Log of ${step.title}`} title="What's going on" onClick={toggle}>{quiet !== null ? '⚠ Log' : 'Log'}</button>
      {pos && (
        <div className="sw-pop" role="dialog" aria-label={`What ${step.title} is doing`} ref={pop}
             style={{ top: pos.top, left: pos.left, maxHeight: `calc(100vh - ${pos.top + 12}px)` }}>
          <div className="sw-pop__head"><b>{step.title}</b><button type="button" className="sw-x" aria-label="Close log" onClick={() => setPos(null)}>×</button></div>
          <LiveLog step={step} onStop={BUSY.includes(step.status) ? () => { onStop(); } : undefined} />
        </div>
      )}
    </>
  );
}

const SIZES = { Desktop: '100%', Tablet: '820px', Phone: '390px' } as const;

/** The built page over the whole window, still sandboxed (its scripts can't reach this site or your sign-in). */
interface FixCtx { goal: SwarmGoal; from: SwarmStep; current?: SwarmStep; startOpen?: boolean;
  act: (fn: () => Promise<SwarmBoard>) => Promise<boolean> }

function FullPreview({ html, title, onClose, fix }: { html: string; title: string; onClose: () => void; fix?: FixCtx }) {
  const [size, setSize] = useState<keyof typeof SIZES>('Desktop');
  const [panel, setPanel] = useState(!!fix?.startOpen);
  const [key, setKey] = useState(0);
  const close = useRef<HTMLButtonElement>(null);
  const startOpen = !!fix?.startOpen;
  useEffect(() => {
    if (!startOpen) close.current?.focus();          // with the issue box open, its text box gets the focus
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();          // close only the full screen, not the step under it
      onClose();
    };
    window.addEventListener('keydown', esc, true);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc, true); document.body.style.overflow = ''; };
  }, [onClose, startOpen]);
  return (
    <div className="sw-full" role="dialog" aria-modal="true" aria-label={`Full-screen preview of ${title}`}>
      <div className="sw-full__bar">
        <b className="sw-full__title">{title} · preview</b>
        <div className="sw-full__sizes" role="group" aria-label="Screen size">
          {(Object.keys(SIZES) as (keyof typeof SIZES)[]).map((k) => (
            <button key={k} type="button" className="sw-btn" aria-pressed={size === k} onClick={() => setSize(k)}>{k}</button>
          ))}
        </div>
        <button type="button" className="sw-btn" onClick={() => setKey((n) => n + 1)}>↻ Reload</button>
        {fix && <button type="button" className="sw-btn" aria-pressed={panel} onClick={() => setPanel((v) => !v)}>✎ Report an issue</button>}
        <button type="button" ref={close} className="sw-btn sw-btn--primary" onClick={onClose}>Close (Esc)</button>
      </div>
      <div className={`sw-full__main ${panel && fix ? 'has-panel' : ''}`}>
        <div className="sw-full__stage">
          <iframe key={key} title={`Full-screen preview of ${title}`} sandbox="allow-scripts allow-forms allow-modals"
                  srcDoc={html} style={{ width: SIZES[size] }} />
        </div>
        {panel && fix && <FixPanel fix={fix} onDone={onClose} />}
      </div>
    </div>
  );
}

const isShip = (s: SwarmStep) => /commit|deploy|push|release|merge/i.test(s.title);
const hasFacts = (s: SwarmStep) => Object.keys(s.facts ?? {}).length > 0;
const isLink = (u?: string) => !!u && /^https?:\/\//i.test(u);
export const ASK_FACTS = 'Don\'t change or redo anything. Just say exactly what you already did, ending with these lines: '
  + 'REPO: <owner/name>, BRANCH: <branch name>, COMMIT: <commit id>, PULL REQUEST: <link>, FILES: (one per line), '
  + 'and for a deploy also ENVIRONMENT, URL and ROLLBACK.';

/** Before you accept or approve a Commit/Deploy step: exactly what it did, and a warning if it didn't say. */
function Approving({ step, onAsk, plan, github }: { step: SwarmStep; onAsk: () => void; plan?: SwarmCode; github?: SwarmBoard['github'] }) {
  const f = step.facts ?? {};
  const offPlan: string[] = [];
  if (plan && /commit/i.test(step.title)) {
    if (f.branch && f.branch !== plan.branch) offPlan.push(`branch ${f.branch} instead of ${plan.branch}`);
    if (f.repo && !f.repo.toLowerCase().endsWith(`/${plan.repo.toLowerCase()}`) && f.repo.toLowerCase() !== plan.repo.toLowerCase())
      offPlan.push(`repository ${f.repo} instead of ${repoName(plan, github)}`);
  }
  const deploy = /deploy|release/i.test(step.title);
  const missing = deploy ? (['url', 'environment'] as const).filter((k) => !f[k])
    : (['branch', 'pr'] as const).filter((k) => !f[k]);
  const names: Record<string, string> = { branch: 'which branch', pr: 'the pull request link', url: 'the address', environment: 'which environment' };
  const rows: [string, ReactNode][] = [];
  if (f.repo) rows.push(['Repository', isLink(`https://github.com/${f.repo}`) && /^[\w.-]+\/[\w.-]+$/.test(f.repo)
    ? <a href={`https://github.com/${f.repo}`} target="_blank" rel="noopener noreferrer">{f.repo} ↗</a> : f.repo]);
  if (f.branch) rows.push(['Branch', <code>{f.branch}</code>]);
  if (f.commit) rows.push(['Commit', <code>{f.commit}</code>]);
  if (f.pr) rows.push(['Pull request', isLink(f.pr) ? <a href={f.pr} target="_blank" rel="noopener noreferrer">{f.pr.replace(/^https?:\/\/(www\.)?/, '')} ↗</a> : f.pr]);
  if (f.environment) rows.push(['Environment', f.environment]);
  if (f.url) rows.push(['Address', isLink(f.url) ? <a href={f.url} target="_blank" rel="noopener noreferrer">{f.url} ↗</a> : f.url]);
  if (f.rollback) rows.push(['How to undo it', f.rollback]);
  if (f.files?.length) rows.push([`Files (${f.files.length})`, <ul className="sw-files">{f.files.map((x) => <li key={x}><code>{x}</code></li>)}</ul>]);
  return (
    <section className="sw-approving" aria-label="What you're approving">
      <h3>What you're approving</h3>
      {rows.length > 0 && <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {offPlan.length > 0 && (
        <div className="sw-approving__warn" role="alert"><p>⚠ It didn't do what was planned: it used {offPlan.join(' and ')}. Check before you accept.</p></div>
      )}
      {missing.length > 0 && (
        <div className="sw-approving__warn" role="alert">
          <p>⚠ The agent didn't say {missing.map((k) => names[k]).join(' or ')}. Don't accept until you know what it did.</p>
          <button type="button" className="sw-btn" onClick={onAsk}>Ask it to say exactly what it did</button>
        </div>
      )}
      {!deploy && f.pr && <p className="sw-note">Accepting doesn't merge anything: review and merge the pull request on GitHub.</p>}
    </section>
  );
}

/** Same as agent-api's swarm.slug: “HL7 v2 Practise quiz” → HL7-v2-Practise-quiz. */
export function slug(title: string, lower = false): string {
  const out = title.replace(/[^A-Za-z0-9._]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'swarm-build';
  return lower ? out.toLowerCase() : out;
}
export const defaultCode = (title: string): SwarmCode => ({ owner: '', repo: slug(title), branch: `swarm/${slug(title, true)}`, create: true });
function repoName(code: SwarmCode, github?: SwarmBoard['github'], login?: string): string {
  const owner = code.owner || login || github?.owner;
  return owner ? `${owner}/${code.repo}` : `${code.repo} (on the agent's GitHub account)`;
}

/** How to let the agent push to a repository you made yourself (or let it create one). */
function GiveAccess({ code, github, open }: { code: SwarmCode; github?: SwarmBoard['github']; open: boolean }) {
  const owner = code.owner || github?.owner;
  const full = owner ? `${owner}/${code.repo}` : `<your account>/${code.repo}`;
  const agent = github?.agent;
  const who = agent ? <b>{agent}</b> : <>the agent's GitHub account (on the Mac mini run <code>gh auth status</code> to see it)</>;
  return (
    <details className="sw-access" open={open}>
      <summary>{code.create ? 'How the agent gets access to GitHub' : 'Give the agent access to your repository'}</summary>
      {code.create ? (
        <ol>
          <li>The agent pushes as {who}. To create repositories, its token needs: a classic token with the <code>repo</code> scope, or a fine-grained token with <b>Administration: Read and write</b>, <b>Contents: Read and write</b> and <b>Pull requests: Read and write</b>{owner ? <> on <b>{owner}</b></> : null}.</li>
          <li>If {owner ? <b>{owner}</b> : 'the owner'} is an organisation, the agent's account must be allowed to create repositories there (organisation → Settings → Member privileges).</li>
          <li>Rather make the repository yourself? Untick “Create it…” and follow the steps shown.</li>
        </ol>
      ) : (
        <ol>
          <li>Create <b>{full}</b> on GitHub (github.com/new) with a README, so it has a <code>main</code> branch. You don't need to create the branch <code>{code.branch}</code>: the agent creates it (if it exists already, the agent adds its commits to it).</li>
          <li>In the repository: <b>Settings → Collaborators and teams → Add people</b>, add {who} with the <b>Write</b> role. In an organisation, add it to a team with Write access instead.</li>
          <li>Accept the invitation as that account (its email, or github.com/notifications while signed in as it).</li>
          <li>If the agent uses a fine-grained token: github.com/settings/personal-access-tokens → the token → <b>Repository access</b> → add {code.repo}, with <b>Contents</b> and <b>Pull requests: Read and write</b>.</li>
          <li>Check from the Mac mini: <code>gh repo view {full}</code> should show the repository.</li>
        </ol>
      )}
    </details>
  );
}

/** Next to a preview: describe what's wrong, pick who fixes it, and whether the steps after it run again. */
function FixPanel({ fix, onDone }: { fix: FixCtx; onDone: () => void }) {
  const { goal } = fix;
  const makers = goal.steps.filter((s) => s.kind === 'agent');
  const [who, setWho] = useState(fix.from.id);
  const target = goal.steps.find((s) => s.id === who) ?? fix.from;
  const t = goal.steps.indexOf(target);
  // "up to": the stage you were on, or else the furthest step after the fix that has already run
  const ran = goal.steps.slice(t + 1).filter((s) => s.status !== 'idle');
  const upTo = fix.current && goal.steps.indexOf(fix.current) > t ? fix.current : ran[ran.length - 1];
  const [then, setThen] = useState<'stop' | 'upto'>('stop');
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const busy = goal.steps.some((s) => BUSY.includes(s.status));
  const between = upTo ? goal.steps.slice(t + 1, goal.steps.indexOf(upTo) + 1).map((s) => s.title) : [];
  const send = async () => {
    setSent(true);
    const ok = await fix.act(() => api.swarmPost(`/goals/${goal.id}/steps/${target.id}/fix`,
      { feedback: text.trim(), ...(then === 'upto' && upTo ? { until: upTo.id } : {}) }));
    setSent(false);
    if (ok) onDone();
  };
  return (
    <aside className="sw-fixpanel" aria-label="Report an issue">
      <h3>What needs fixing?</h3>
      <label>Describe the problem you see
        <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} autoFocus
                  placeholder={'e.g. The answer buttons drop the first letter: “ertical bar (|)” instead of “Vertical bar (|)”, “omma (,)” instead of “Comma (,)”.'} />
      </label>
      <label>Who fixes it
        <select value={who} onChange={(e) => setWho(e.target.value)}>
          {makers.map((s) => <option key={s.id} value={s.id}>{s.title}{s.id === fix.from.id ? ' (made this page)' : ''}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>Then</legend>
        <label className="sw-check"><input type="radio" name="then" checked={then === 'stop'} onChange={() => setThen('stop')} />
          Stop, so I can preview it again</label>
        {upTo && (
          <label className="sw-check"><input type="radio" name="then" checked={then === 'upto'} onChange={() => setThen('upto')} />
            Run the steps after it again, up to “{upTo.title}” ({between.join(' → ')})</label>
        )}
      </fieldset>
      {busy && <p className="sw-note">Some steps are still running: wait for them, or stop them first.</p>}
      <button type="button" className="sw-btn sw-btn--primary" disabled={text.trim().length < 3 || busy || sent} onClick={send}>
        ▶ Fix it{then === 'upto' && upTo ? ` and run up to “${upTo.title}”` : ''}
      </button>
      <p className="sw-note">“{target.title}” runs again with your description (and its earlier work). This counts as a new iteration in the run log.</p>
    </aside>
  );
}

/** What PUT /goals/{id} needs, with some fields changed. */
export function goalBody(g: SwarmGoal, patch: Partial<SwarmGoalIn> = {}): SwarmGoalIn {
  return { title: g.title, description: g.description, prompt: g.prompt, resources: g.resources, code: g.code,
           model: g.model ?? { provider: '', model: '' }, ...patch };
}
const HERMES_NOTE = 'With Hermes, the chosen model does the build steps (research, build, review). Commit and Deploy always run on Hermes, because they need its terminal and git.';
const sameModel = (g: SwarmGoal, p: SwarmPreset) => g.model?.provider === p.provider && g.model?.model === p.model;
const where = (provider: string) => (provider === 'ollama' ? 'local' : provider === 'openrouter' ? 'OpenRouter' : provider);
function defaultModelLabel(s: SwarmSettings): string {
  if (s.provider && s.model) return `${s.model} (${where(s.provider)})`;
  return s.chatModel ? `${s.chatModel.replace(/ \(.*\)$/, '')} — Chat's model` : "Hermes' own model";
}
function keyText(s: SwarmSettings): string {
  return s.key.source === 'board' ? `The board's own key ${s.key.hint}` : s.key.source === 'server' ? `The server's key ${s.key.hint}` : 'None yet: add one to use cloud models';
}

/** Always visible at the top: the board's default model, OpenRouter key and GitHub account. */
function SettingsBar({ s, onOpen }: { s: SwarmSettings; onOpen: () => void }) {
  return (
    <section className="sw-setbar" aria-label="Board settings">
      <span><b>Model</b> {s.canChooseModel ? defaultModelLabel(s) : "Hermes' own model"}</span>
      <span className={s.key.source === 'none' ? 'is-warn' : ''}><b>OpenRouter key</b> {keyText(s)}</span>
      <span><b>GitHub</b> {s.owner || "the agent's own account"}{s.agent ? ` · pushes as ${s.agent}` : ''}</span>
      <button type="button" className="sw-btn" onClick={onOpen}>⚙ Change</button>
    </section>
  );
}

function ModelFields({ value, onChange, s, defaultLabel }: {
  value: { provider: '' | 'ollama' | 'openrouter'; model: string }; s: SwarmSettings; defaultLabel: string;
  onChange: (v: { provider: '' | 'ollama' | 'openrouter'; model: string }) => void;
}) {
  const preset = s.presets.find((p) => p.provider === value.provider && p.model === value.model);
  const pick = value.provider === '' ? 'default' : preset ? preset.id : 'other';
  return (
    <div className="sw-modelfields">
      <label>Model
        <select aria-label="Model" value={pick} onChange={(e) => {
          const v = e.target.value;
          const p = s.presets.find((x) => x.id === v);
          onChange(v === 'default' ? { provider: '', model: '' } : p ? { provider: p.provider, model: p.model }
            : { provider: value.provider || 'openrouter', model: preset ? '' : value.model });
        }}>
          <option value="default">{defaultLabel}</option>
          {s.presets.map((p) => <option key={p.id} value={p.id} disabled={!p.ready}>{p.label} — {p.model}{p.ready ? '' : ' (needs an OpenRouter key)'}</option>)}
          <option value="other">Other model…</option>
        </select>
      </label>
      {pick === 'other' && (
        <div className="sw-form__row">
          <label>Runs on
            <select value={value.provider} onChange={(e) => onChange({ ...value, provider: e.target.value as 'ollama' | 'openrouter' })}>
              <option value="openrouter">OpenRouter</option><option value="ollama">This machine (Ollama)</option>
            </select>
          </label>
          <label>Model name
            <input list={`sw-models-${value.provider}`} value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value.trim() })}
                   placeholder={value.provider === 'ollama' ? 'qwen3:14b' : 'provider/model'} required />
            <datalist id={`sw-models-${value.provider}`}>{(s.suggestions[value.provider as 'ollama' | 'openrouter'] ?? []).map((m) => <option key={m} value={m} />)}</datalist>
          </label>
        </div>
      )}
      {preset && <p className="sw-note">{preset.note}.</p>}
    </div>
  );
}

/** A goal's own OpenRouter key (e.g. a client's), or the board's. Never shown again after saving. */
function KeyField({ goal, act }: { goal: SwarmGoal; act: (fn: () => Promise<SwarmBoard>) => Promise<boolean> }) {
  const [key, setKey] = useState('');
  const own = goal.uses?.key === 'goal';
  return (
    <div className="sw-keyfield">
      <label>OpenRouter key for this goal
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())}
               placeholder={own ? `Its own key ${goal.uses?.keyHint} — type a new one to replace it` : "Uses the board's key — or paste this goal's own (sk-or-…)"} />
      </label>
      <div className="sw-form__acts">
        <button type="button" className="sw-btn" disabled={!key} onClick={async () => { if (await act(() => api.swarmKey(key, goal.id))) setKey(''); }}>Save key</button>
        {own && <button type="button" className="sw-btn sw-btn--quiet" onClick={() => act(() => api.swarmKey('', goal.id))}>Use the board's key instead</button>}
      </div>
      <p className="sw-note">Useful to bill a client's work to their own key. It's checked with OpenRouter, stored encrypted and never shown again.</p>
    </div>
  );
}

/** On the goal tile: one click to switch between the suggested models (then run or re-run to compare). */
function ModelPick({ goal, s, act, onOther }: { goal: SwarmGoal; s: SwarmSettings; onOther: () => void;
  act: (fn: () => Promise<SwarmBoard>) => Promise<boolean> }) {
  if (!s.canChooseModel) return <div className="sw-modelpick"><span className="sw-note">Model: Hermes' own</span></div>;
  const own = !!goal.model?.provider;
  const custom = own && !s.presets.some((p) => sameModel(goal, p));
  const set = (m: { provider: '' | 'ollama' | 'openrouter'; model: string }) => act(() => api.swarmEditGoal(goal.id, goalBody(goal, { model: m })));
  return (
    <div className="sw-modelpick" role="group" aria-label={`Model for ${goal.title}`} title={s.mode === 'hermes' ? HERMES_NOTE : undefined}>
      <span className="sw-modelpick__label">Model</span>
      <button type="button" className={`sw-chip ${!own ? 'is-on' : ''}`} aria-pressed={!own} title={defaultModelLabel(s)}
              onClick={() => own && set({ provider: '', model: '' })}>Default</button>
      {s.presets.map((p) => (
        <button key={p.id} type="button" className={`sw-chip ${sameModel(goal, p) ? 'is-on' : ''}`} aria-pressed={sameModel(goal, p)}
                disabled={!p.ready} title={p.ready ? `${p.note} — ${p.model}` : 'Add an OpenRouter key first (⚙ Change, above)'}
                aria-label={p.label} onClick={() => set({ provider: p.provider, model: p.model })}>{p.short ?? p.label}</button>
      ))}
      <button type="button" className={`sw-chip ${custom ? 'is-on' : ''}`} aria-pressed={custom} onClick={onOther}
              title="Pick any model (Main goal → Model and key)">{custom ? goal.model!.model : 'Other…'}</button>
      {goal.uses?.key === 'goal' && <span className="sw-chip sw-chip--key" title="This goal uses its own OpenRouter key">🔑 own key {goal.uses.keyHint}</span>}
      {goal.uses?.github && <span className="sw-chip sw-chip--key" title="This goal has its own GitHub token">🐙 GitHub: {goal.uses.github.login || goal.uses.github.hint}</span>}
    </div>
  );
}

/** ⚙ Board settings: the default model, the board's OpenRouter key, and the GitHub account builds go to. */
function SettingsDialog({ s, act, onClose }: { s: SwarmSettings; onClose: () => void;
  act: (fn: () => Promise<SwarmBoard>) => Promise<boolean> }) {
  const [model, setModel] = useState({ provider: s.provider, model: s.model });
  const [owner, setOwner] = useState(s.owner);
  const [agent, setAgent] = useState(s.agent);
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState('');
  return (
    <Dialog title="Board settings" onClose={onClose} wide>
      <form className="sw-form" onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => api.swarmSettings({ ...model, owner, agent }))) onClose();
      }}>
        <fieldset className="sw-code">
          <legend>Default model for every goal</legend>
          {s.canChooseModel
            ? <ModelFields value={model} onChange={setModel} s={s} defaultLabel={s.chatModel ? `Chat's model (${s.chatModel})` : "Chat's model"} />
            : <p className="sw-note">Agents run through Hermes, which uses its own model (change it on Model &amp; tools).</p>}
          <p className="sw-note">A goal can pick its own model on its tile. The judge always uses the Eval judge model (Model &amp; tools).</p>
          {s.mode === 'hermes' && <p className="sw-note">{HERMES_NOTE}</p>}
        </fieldset>
        <fieldset className="sw-code">
          <legend>OpenRouter key</legend>
          <p className="sw-plan">Now: <b>{keyText(s)}</b></p>
          <label>New key for the Swarm board
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} placeholder="sk-or-v1-…" />
          </label>
          <div className="sw-form__acts">
            <button type="button" className="sw-btn" disabled={!key} onClick={async () => {
              if (await act(() => api.swarmKey(key))) { setKey(''); setSaved('✓ Key checked with OpenRouter and saved.'); }
            }}>Check and save key</button>
            {s.key.source === 'board' && <button type="button" className="sw-btn sw-btn--quiet" onClick={() => act(() => api.swarmKey(''))}>Use the server's key instead</button>}
            {saved && <span className="sw-note" role="status">{saved}</span>}
          </div>
          <p className="sw-note">Used only by this board (no restart). Get one at openrouter.ai → Keys, and set a monthly limit on it. The server-wide key is under Settings &amp; keys.</p>
        </fieldset>
        <fieldset className="sw-code">
          <legend>GitHub</legend>
          <div className="sw-form__row">
            <label>Account or organisation for new repositories
              <input value={owner} onChange={(e) => setOwner(e.target.value.trim())} placeholder="the agent's own account" pattern="[A-Za-z0-9_.\-]*" />
            </label>
            <label>The agent's GitHub account
              <input value={agent} onChange={(e) => setAgent(e.target.value.trim())} placeholder="e.g. my-agent-bot" pattern="[A-Za-z0-9_.\-]*" />
            </label>
          </div>
          <p className="sw-note">Each goal's repository and branch are set under its Main goal → Where the code goes.</p>
        </fieldset>
        <div className="sw-form__acts">
          <button type="submit" className="sw-btn sw-btn--primary">Save</button>
          <button type="button" className="sw-btn sw-btn--quiet" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

/** A goal's own GitHub token: its agents read other repositories and push to the goal's repository with it. */
function GithubTokenField({ goal, code, act }: { goal: SwarmGoal; code: SwarmCode; act: (fn: () => Promise<SwarmBoard>) => Promise<boolean> }) {
  const [token, setToken] = useState('');
  const gh = goal.uses?.github;
  return (
    <div className="sw-keyfield">
      <label>GitHub token for this goal
        <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value.trim())}
               placeholder={gh ? `Signed in as ${gh.login} (${gh.hint}) — paste a new one to replace it` : 'github_pat_… (optional)'} />
      </label>
      <div className="sw-form__acts">
        <button type="button" className="sw-btn" disabled={!token} onClick={async () => { if (await act(() => api.swarmGithubToken(token, goal.id))) setToken(''); }}>
          Check and save token</button>
        {gh && <button type="button" className="sw-btn sw-btn--quiet" onClick={() => act(() => api.swarmGithubToken('', goal.id))}>Remove token</button>}
        {gh && <span className="sw-note" role="status">✓ Signed in as <b>{gh.login}</b></span>}
      </div>
      <details className="sw-access">
        <summary>Which token, and what it allows</summary>
        <ol>
          <li>Make one at github.com/settings/personal-access-tokens → <b>Generate new token</b> (fine-grained).</li>
          <li><b>Repository access:</b> pick <b>{code.repo}</b> and every repository the agents should read code from (or “All repositories”).</li>
          <li><b>Permissions:</b> Contents and Pull requests: <b>Read and write</b> (read-only is enough for repositories they only reference). To let it create {code.repo}, also Administration: Read and write.</li>
          <li>Paste it here. It's checked with GitHub, stored encrypted, and never shown to the agents or the model: they use it through the board's GitHub tools, which can only write to <b>{code.repo}</b> on <code>{code.branch}</code>.</li>
        </ol>
      </details>
    </div>
  );
}

const truncatedOut = (s: SwarmStep) => (s.outputSize ?? 0) > s.output.length;
/** The page in a step's result, from the whole result when the board only has its start and end. */
export async function stepPage(goal: SwarmGoal, s: SwarmStep): Promise<string> {
  const text = truncatedOut(s) ? (await api.swarmOutput(goal.id, s.id)).text : s.output;
  const html = htmlPreview(text);
  if (!html) throw new Error(`There's no page in “${s.title}”'s result.`);
  return html;
}
const branchOf = (g: SwarmGoal) => g.git?.branch || g.steps.map((s) => s.facts?.branch).find(Boolean) || g.code?.branch;
async function branchPage(goal: SwarmGoal): Promise<string> {
  const r = await api.swarmFile(goal.id, 'index.html');
  if (!r.content) throw new Error(`There's no index.html in ${r.repo}.`);
  return r.content;
}

/** A full-screen preview whose page is loaded first (a long result, or a file from GitHub). */
function LazyPreview({ load, title, onClose, fix }: { load: () => Promise<string>; title: string; onClose: () => void; fix?: FixCtx }) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { load().then(setHtml).catch((e) => setError((e as Error).message)); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (html !== null) return <FullPreview html={html} title={title} onClose={onClose} fix={fix} />;
  return (
    <Dialog title={title} onClose={onClose}>
      {error ? <p className="sw-error" role="alert">{error}</p> : <p className="sw-note"><span className="sw-spin" aria-hidden="true" /> Loading the page…</p>}
    </Dialog>
  );
}
