import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { EvalRun, EvalSetup } from '../../api/types';
import { fmtTime } from './Dashboard';

/** Eval for one agent: ask it a test prompt, then a judge model scores the reply (LLM-as-a-judge). */
export function EvalPanel({ plugin, title, onClose }: { plugin: string; title: string; onClose: () => void }) {
  const [setup, setSetup] = useState<EvalSetup | null>(null);
  const [prompt, setPrompt] = useState('');
  const [criteria, setCriteria] = useState('');
  const [run, setRun] = useState<EvalRun | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const show = (s: EvalSetup) => { setSetup(s); setPrompt(s.prompt); setCriteria(s.criteria); };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ text: (e as Error).message, error: true }); } finally { setBusy(false); }
  };
  useEffect(() => { void act(async () => { const s = await api.evalSetup(plugin); show(s); if (s.running) setRun(s.running); }); }, [plugin]); // eslint-disable-line react-hooks/exhaustive-deps

  // follow a run until the judge has scored it
  const runId = run?.id;
  const running = run?.status === 'running';
  useEffect(() => {
    if (!runId || !running) return;
    const t = setInterval(async () => {
      try {
        const r = await api.evalRun(runId);
        setRun(r);
        if (r.status !== 'running') show(await api.evalSetup(plugin));
      } catch { /* keep polling */ }
    }, 1500);
    return () => clearInterval(t);
  }, [runId, running, plugin]);

  const changed = !!setup && (prompt !== setup.prompt || criteria !== setup.criteria);
  const isDefault = !!setup && prompt === setup.defaults.prompt && criteria === setup.defaults.criteria;
  const start = () => act(async () => setRun(await api.runEval(plugin, prompt, criteria)));
  const save = () => act(async () => { show(await api.saveEval(plugin, prompt, criteria)); setMsg({ text: 'Saved as this agent’s test.' }); });
  const reset = () => act(async () => { show(await api.resetEval(plugin)); setMsg({ text: 'Back to the default test.' }); });

  return (
    <div className="eval" data-testid="eval-panel" role="region" aria-label={`Eval ${title}`}>
      <div className="panel__head">
        <h3 className="panel__title" style={{ fontSize: 15, margin: 0 }}>🧪 Eval {setup?.agent ?? title}</h3>
        <button type="button" className="link-btn" onClick={onClose}>Close</button>
      </div>
      <p className="muted small" style={{ margin: '0 0 10px' }}>Asks the agent the test prompt the way its chat would, with its
        tools and data, then a second model (the judge) scores the reply from 1 to 5 against the criteria.
        {setup && <> Judge: <b>{setup.judge}</b> (<Link to="/admin/model">change on Model &amp; tools</Link>).</>}</p>
      {msg && <p className={msg.error ? 'form-error' : 'muted small'} role={msg.error ? 'alert' : 'status'}>{msg.text}</p>}
      {setup && (
        <>
          <label className="field">Test prompt (what to ask the agent)
            <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Test prompt" />
          </label>
          <details className="eval__criteria">
            <summary>Judge criteria (what a good answer does)</summary>
            <textarea rows={6} value={criteria} onChange={(e) => setCriteria(e.target.value)} aria-label="Judge criteria" />
          </details>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="btn btn--dark" disabled={busy || running || !prompt.trim()} onClick={start}>
              {running ? 'Running…' : '▶ Run eval'}</button>
            <button type="button" className="btn" disabled={busy || !changed || !prompt.trim() || !criteria.trim()} onClick={save}>Save prompt</button>
            <button type="button" className="btn btn--ghost" disabled={busy || (isDefault && !setup.custom)} onClick={reset}>Reset to default</button>
            {setup.custom && <span className="status status--accent">Your own test</span>}
          </div>
        </>
      )}
      {run && <EvalResult run={run} />}
      {setup && setup.results.filter((r) => r.id !== run?.id).length > 0 && (
        <details className="eval__history">
          <summary>Earlier results ({setup.results.filter((r) => r.id !== run?.id).length})</summary>
          <ul className="list">
            {setup.results.filter((r) => r.id !== run?.id).map((r) => (
              <li key={r.id} className="list__item" style={{ display: 'block' }}>
                <Score r={r} /> <span className="muted small">{fmtTime(r.startedAt)} · “{r.prompt.slice(0, 80)}”</span>
                {r.summary && <p className="small" style={{ margin: '4px 0 0' }}>{r.summary}</p>}
              </li>))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Score({ r }: { r: EvalRun }) {
  if (r.status === 'failed') return <span className="status status--bad">Failed</span>;
  if (r.status === 'running') return <span className="status status--accent">Running</span>;
  return <span className={`status status--${r.pass ? 'ok' : 'bad'}`} data-testid="eval-score">{r.score}/5 · {r.pass ? 'Pass' : 'Fail'}</span>;
}

function EvalResult({ run }: { run: EvalRun }) {
  return (
    <div className="panel panel--subtle eval__result" aria-live="polite" data-testid="eval-result">
      <div className="row"><Score r={run} />
        {run.status === 'running' && <span className="muted small">{run.step}</span>}
        {run.agentMs != null && <span className="muted small">Agent answered in {(run.agentMs / 1000).toFixed(1)} s</span>}
      </div>
      {run.error && <p className="form-error" style={{ margin: '8px 0 0' }}>{run.error}</p>}
      {run.summary && <p style={{ margin: '8px 0' }}><b>Judge:</b> {run.summary}</p>}
      {!!run.checks?.length && (
        <ul className="eval__checks">{run.checks.map((c) => (
          <li key={c.criterion}>{c.ok ? '✅' : '❌'} <b>{c.criterion}</b>{c.note && <span className="muted"> — {c.note}</span>}</li>))}
        </ul>
      )}
      {run.reply !== undefined && (
        <details open={run.status === 'done' && !run.pass}>
          <summary>The agent's reply{run.steps?.length ? ` (${run.steps.length} step${run.steps.length === 1 ? '' : 's'})` : ''}</summary>
          {!!run.steps?.length && <p className="muted small" style={{ margin: '6px 0' }}>{run.steps.join(' → ')}</p>}
          {run.agentError && <p className="form-error">{run.agentError}</p>}
          <pre className="eval__reply">{run.reply || '(no reply)'}</pre>
        </details>
      )}
    </div>
  );
}
