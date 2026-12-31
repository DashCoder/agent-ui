import { expect, test } from '@playwright/test';
import { mockApi } from './mockApi';

test('the start page has an Agents tab and a Swarm tab; Swarm asks visitors to sign in', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  const tabs = page.getByRole('navigation', { name: 'Views' });
  await expect(tabs.getByRole('link', { name: 'Agents' })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'Swarm' }).click();
  await expect(page).toHaveURL(/\/swarm$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Swarm' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in to the admin →' })).toHaveAttribute('href', '/login?next=/swarm');
});

test('Swarm shows the two starter goals as rows of steps, and runs a goal with a spinner then done', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const lanes = page.locator('.sw-lane');
  await expect(lanes).toHaveCount(2);
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(hl7.getByText('Main goal')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Goal: Chapter of story with AI endings' })).toBeVisible();
  const steps = hl7.getByRole('list', { name: 'Steps of HL7 v2 Practise quiz' });
  await expect(steps.getByRole('button', { name: 'Research: To do' })).toBeVisible();

  await hl7.getByRole('button', { name: '▶ Run goal' }).click();
  await expect(steps.getByRole('button', { name: 'Research: Running' }).getByRole('img', { name: 'Running' })).toBeVisible();
  await expect(hl7.getByRole('button', { name: '■ Stop' })).toBeVisible();
  await expect(steps.getByRole('button', { name: 'Research: Done' }).getByRole('img', { name: 'Done' })).toBeVisible({ timeout: 10_000 });
  expect(state.swarm.goals[0].auto).toBe(true);
});

test('Run all goals starts every goal in parallel; a judge below 4 waits for you and can be accepted', async ({ page }) => {
  await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  await page.getByRole('button', { name: '▶ Run all goals' }).click();
  await expect(page.getByRole('list', { name: 'Summary' })).toContainText('2 running');
  await expect(page.getByRole('list', { name: 'Summary' })).toContainText('2 done', { timeout: 10_000 });

  const story = page.getByRole('region', { name: 'Goal: Chapter of story with AI endings' });
  await story.getByRole('button', { name: 'Preview and LLM as a judge: To do' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: '▶ Run this step' }).click();
  await expect(dlg.getByText('Check the result.')).toBeVisible({ timeout: 10_000 });
  await expect(dlg.getByText('Score 3/5')).toBeVisible();
  await expect(dlg.getByText('Covers ORU')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Summary' })).toContainText('1 waiting for you');
  await dlg.getByRole('button', { name: "Accept — it's done" }).click();
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(story.getByRole('button', { name: 'Preview and LLM as a judge: Done' })).toBeVisible();
});

test('a step can be added from a template or custom, edited, previewed and re-run with feedback', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await hl7.getByRole('button', { name: '+ Add step' }).click();
  await hl7.getByRole('menuitem', { name: 'Success metrics' }).click();
  await expect(hl7.getByRole('button', { name: 'Success metrics: To do' })).toBeVisible();

  await hl7.getByRole('button', { name: '+ Add step' }).click();
  await hl7.getByRole('menuitem', { name: 'Custom step…' }).click();
  const dlg = page.getByRole('dialog', { name: 'New step' });
  await dlg.getByLabel('Name').fill('Build Database Schema');
  await dlg.getByLabel('Done by').selectOption({ label: 'Kai' });
  await dlg.getByLabel('What this step should do').fill('Tables for questions and answers');
  await dlg.getByRole('button', { name: 'Add step' }).click();
  await expect(dlg).toBeHidden();
  const card = hl7.getByRole('button', { name: 'Build Database Schema: To do' });
  await expect(card).toContainText('Kai');

  await card.click();
  const sd = page.getByRole('dialog');
  await sd.getByRole('button', { name: '▶ Run this step' }).click();
  await expect(sd.getByRole('button', { name: '👁 Preview the page' })).toBeVisible({ timeout: 10_000 });
  await sd.getByRole('button', { name: '👁 Preview the page' }).click();
  const frame = sd.frameLocator('iframe[title="Preview of Build Database Schema"]');
  await expect(frame.getByRole('heading', { name: 'Quiz for Build Database Schema' })).toBeVisible();
  await sd.getByRole('button', { name: '⛶ Full screen' }).click();
  const full = page.getByRole('dialog', { name: 'Full-screen preview of Build Database Schema' });
  await expect(full.frameLocator('iframe').getByRole('heading', { name: 'Quiz for Build Database Schema' })).toBeVisible();
  const box = await full.locator('iframe').boundingBox();
  expect(box!.height).toBeGreaterThan(page.viewportSize()!.height - 120);         // fills the window
  await full.getByRole('button', { name: 'Phone' }).click();
  await expect(full.locator('iframe')).toHaveAttribute('style', /390px/);
  await page.keyboard.press('Escape');                                            // closes the full screen only
  await expect(full).toBeHidden();
  await expect(sd).toBeVisible();
  await sd.getByLabel("Changes you'd like (optional)").fill('Add an index on topic');
  await sd.getByRole('button', { name: '▶ Run again with my changes' }).click();
  await expect.poll(() => state.swarm.lastRun).toEqual({ step: 'Build Database Schema', feedback: 'Add an index on topic' });
  await expect(sd.getByText('Changed: Add an index on topic')).toBeVisible({ timeout: 10_000 });

  await sd.getByRole('button', { name: '← Move left' }).click();
  await expect.poll(() => state.swarm.goals[0].steps.map((s: any) => s.title).slice(-2)).toEqual(['Build Database Schema', 'Success metrics']);
});

test('an agent asking for approval shows ✋ and can be approved', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  state.swarm.goals[0].steps[0].prompt = 'install the quiz';
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await hl7.getByRole('button', { name: 'Research: To do' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: '▶ Run this step' }).click();
  await expect(dlg.getByText('The agent asks for your OK:')).toBeVisible({ timeout: 10_000 });
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(hl7.getByRole('button', { name: 'Research: Needs approval' }).getByRole('img', { name: 'Needs approval' })).toHaveText('✋');
  await hl7.getByRole('button', { name: 'Research: Needs approval' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Done (mock): installed')).toBeVisible();
});

test('goals: edit with the prompt helper, add a new one, archive and bring back under the others', async ({ page }) => {
  await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  await page.getByRole('button', { name: 'Edit main goal: HL7 v2 Practise quiz' }).click();
  let dlg = page.getByRole('dialog', { name: 'Main goal' });
  await expect(dlg.getByLabel('Label')).toHaveValue('HL7 v2 Practise quiz');
  await dlg.getByRole('button', { name: '✨ Help me write the prompt' }).click();
  await expect(dlg.getByLabel('Suggested prompt')).toContainText('20 questions');
  await dlg.getByRole('button', { name: 'Use this prompt' }).click();
  await expect(dlg.getByLabel('Prompt', { exact: true })).toHaveValue(/20 questions, with explanations/);
  await dlg.getByLabel(/Linked resources/).fill('https://hl7.org\n');
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' })).toContainText('1 link');

  await page.getByRole('button', { name: '+ New goal' }).click();
  dlg = page.getByRole('dialog', { name: 'New goal' });
  await dlg.getByLabel('Label').fill('Landing page');
  await dlg.getByRole('button', { name: 'Add goal' }).click();
  const titles = page.locator('.sw-goal__title');
  await expect(titles).toHaveText(['HL7 v2 Practise quiz', 'Chapter of story with AI endings', 'Landing page']);
  await expect(page.getByRole('region', { name: 'Goal: Landing page' }).getByRole('button', { name: /^Build UI/ })).toBeVisible();

  await page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' }).getByRole('button', { name: 'Archive' }).click();
  await expect(titles).toHaveText(['Chapter of story with AI endings', 'Landing page']);
  await page.getByText('Archived goals (1)').click();
  await page.getByRole('button', { name: 'Bring back' }).click();
  await expect(titles).toHaveText(['Chapter of story with AI endings', 'Landing page', 'HL7 v2 Practise quiz']);
});

test('a judge with issues: pick all or some fixes, then run the next iteration and see the new score', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  const steps = hl7.getByRole('list', { name: 'Steps of HL7 v2 Practise quiz' });
  await expect(steps.getByRole('button', { name: /^Commit: / })).toBeVisible();          // Commit and Deploy after the judge
  await expect(steps.getByRole('button', { name: /^Deploy: / })).toBeVisible();
  await steps.getByRole('button', { name: 'Preview and LLM as a judge: To do' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: '▶ Run this step' }).click();
  const iter = dlg.getByRole('region', { name: 'Next iteration' });
  await expect(iter).toBeVisible({ timeout: 10_000 });
  const fixes = iter.getByRole('list', { name: 'Suggested fixes' }).getByRole('checkbox');
  await expect(fixes).toHaveCount(2);
  await expect(fixes.nth(0)).toBeChecked();
  await expect(iter.getByText('Add 4 questions about ORU^R01 results')).toBeVisible();
  await iter.getByRole('button', { name: 'Select none' }).click();
  await expect(iter.getByRole('button', { name: /▶ Fix 0 issues/ })).toBeDisabled();
  await iter.getByRole('button', { name: 'Select all' }).click();
  await fixes.nth(1).uncheck();
  await iter.getByLabel(/Anything else to fix/).fill('Use NHS colours');
  await expect(iter.getByLabel('Step that fixes them')).toHaveValue(state.swarm.goals[0].steps[1].id);   // Build UI
  await iter.getByRole('button', { name: '▶ Fix 2 issues and judge again' }).click();
  await expect.poll(() => state.swarm.lastIterate).toEqual({ fixes: ['Add 4 questions about ORU^R01 results', 'Use NHS colours'],
                                            target: state.swarm.goals[0].steps[1].id });
  await expect(dlg.getByText('Score 5/5')).toBeVisible({ timeout: 15_000 });
  await expect(dlg.getByText('(iteration 2)')).toBeVisible();
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(hl7).toContainText('iteration 2');
});

test('the run log keeps every run and compares models', async ({ page }) => {
  await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const story = page.getByRole('region', { name: 'Goal: Chapter of story with AI endings' });
  await story.getByRole('button', { name: '▶ Run goal' }).click();
  await expect(story.getByRole('button', { name: 'Research: Done' })).toBeVisible({ timeout: 10_000 });
  await page.getByText('Run log — every run, for comparing models').click();
  const models = page.getByRole('table', { name: 'How each model did' });
  await expect(models).toContainText('qwen3.6');
  const runs = page.getByRole('table', { name: 'Runs' });
  await expect(runs.getByRole('row')).toHaveCount(2, { timeout: 10_000 });          // header + one run
  await runs.getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog', { name: 'Research · run 1' })).toContainText("Here's the page");
});

test('text boxes stay dark and readable, also while a step runs', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const st = state.swarm.goals[0].steps[0];
  st.status = 'running';
  state.swarm.ticks.set(st.id, 999);
  await page.goto('/swarm');
  await page.getByRole('button', { name: 'Research: Running' }).click();
  for (const box of [page.getByLabel('Name'), page.getByLabel('What this step should do')]) {
    await expect(box).toBeDisabled();
    expect(await box.evaluate((el) => getComputedStyle(el).webkitTextFillColor)).toBe('rgb(23, 43, 77)');
  }
});

test('a running step has a Log button: what it is doing, tokens, and a warning with Stop when it looks stuck', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const st = state.swarm.goals[0].steps[1];                                   // Build UI
  const t = Date.now() / 1000;
  Object.assign(st, { status: 'running', startedAt: t - 900, output: '<!doctype html><h1>Quiz',
    activity: { model: 'qwen3.6:35b-a3b (Local model (Ollama))', phase: 'writing', chars: 23, tokensIn: 10250, tokensOut: 6, rounds: 1, lastAt: t - 400, cost: 0, free: true },
    log: [{ t: t - 900, text: 'Started: agent using qwen3.6:35b-a3b' }, { t: t - 410, text: 'First words after 8m 10s: it has read the task and is writing' }] });
  state.swarm.ticks.set(st.id, 999);
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(hl7.getByRole('button', { name: 'Build UI: Running' })).toContainText('Writing · 23 characters');
  await hl7.getByRole('button', { name: 'Log of Build UI' }).click();
  const pop = page.getByRole('dialog', { name: 'What Build UI is doing' });
  await expect(pop).toContainText('Running for15m');
  await expect(pop).toContainText('10,250 in · 6 out');
  await expect(pop).toContainText('First words after 8m 10s');
  await expect(pop).toContainText('Local model: no token costs');
  await expect(pop).toContainText('Cost so farFree (local)');
  await expect(pop.getByRole('status')).toContainText('Nothing new for 6m');
  await expect(pop.locator('.sw-live__tail')).toContainText('<h1>Quiz');
  await pop.getByRole('button', { name: '■ Stop it' }).click();
  await expect(hl7.getByRole('button', { name: 'Build UI: Stopped' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
});

test('every step shows its cost: real from OpenRouter, ≈ estimated otherwise; goals and the board add it up', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const [research, ui] = state.swarm.goals[0].steps;
  Object.assign(research, { status: 'done', runs: 1, output: 'Brief', log: [{ t: 1, text: 'Ended' }],
    activity: { model: 'anthropic/claude-haiku-5.5 (OpenRouter)', cost: 0.0123, costEstimated: false, free: false, tokensIn: 2000, tokensOut: 400 } });
  Object.assign(ui, { status: 'done', runs: 1, output: 'Page', log: [{ t: 1, text: 'Ended' }],
    activity: { model: 'anthropic/claude-sonnet-5.5 (OpenRouter)', cost: 0.0457, costEstimated: true, free: false, tokensIn: 9000, tokensOut: 3000 } });
  state.swarm.goals[0].spent = { cost: 0.058, estimated: true };
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(hl7.getByRole('button', { name: 'Research: Done' })).toContainText('US$0.012');
  await expect(hl7.getByRole('button', { name: 'Build UI: Done' })).toContainText('≈ US$0.046');
  await expect(hl7).toContainText('≈ US$0.058 spent');
  await hl7.getByRole('button', { name: 'Log of Build UI' }).click();
  const pop = page.getByRole('dialog', { name: 'What Build UI is doing' });
  await expect(pop).toContainText('Cost≈ US$0.046');
  await expect(pop).toContainText('≈ is an estimate');
  await page.keyboard.press('Escape');
  await hl7.getByRole('button', { name: 'Preview and LLM as a judge: To do' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '▶ Run this step' }).click();
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Next iteration' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByText('Run log — every run, for comparing models').click();
  await expect(page.getByRole('table', { name: 'Runs' })).toContainText('2,400 / 310');
  await expect(page.getByRole('table', { name: 'Runs' })).toContainText('≈ US$0.0081');
  await expect(page.getByText(/Total:/)).toContainText('≈ US$0.0081');
});

test('before accepting a Commit, it shows the branch, pull request and files — or warns that it is missing', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const commit = state.swarm.goals[0].steps.find((s: any) => s.title === 'Commit');
  Object.assign(commit, { status: 'review', runs: 1, output: 'Committed.', log: [{ t: 1, text: 'Ended' }],
    facts: { repo: 'DashCoder/hl7-quiz', branch: 'swarm/hl7-v2-practise-quiz', commit: '3f9c2ab',
             pr: 'https://github.com/DashCoder/hl7-quiz/pull/12', files: ['index.html', 'schema.sql'] } });
  const deploy = state.swarm.goals[0].steps.find((s: any) => s.title === 'Deploy');
  Object.assign(deploy, { status: 'review', runs: 1, output: 'Deployed somewhere.', log: [{ t: 1, text: 'Ended' }], facts: {} });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(hl7.getByRole('button', { name: 'Commit: Check it' })).toContainText('⎇ swarm/hl7-v2-practise-quiz');
  await hl7.getByRole('button', { name: 'Commit: Check it' }).click();
  const card = page.getByRole('region', { name: "What you're approving" });
  await expect(card).toContainText('Branchswarm/hl7-v2-practise-quiz');
  await expect(card).toContainText('Commit3f9c2ab');
  await expect(card.getByRole('link', { name: /github.com\/DashCoder\/hl7-quiz\/pull\/12/ })).toHaveAttribute('target', '_blank');
  await expect(card).toContainText('Files (2)');
  await expect(card).toContainText("doesn't merge anything");
  await page.getByRole('button', { name: 'Accept the commit on swarm/hl7-v2-practise-quiz' }).click();
  await expect(hl7.getByRole('button', { name: 'Commit: Done' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  await hl7.getByRole('button', { name: 'Deploy: Check it' }).click();
  const warn = page.getByRole('region', { name: "What you're approving" }).getByRole('alert');
  await expect(warn).toContainText("didn't say the address or which environment");
  await warn.getByRole('button', { name: 'Ask it to say exactly what it did' }).click();
  await expect.poll(() => state.swarm.lastRun?.step).toBe('Deploy');
  expect(state.swarm.lastRun.feedback).toContain("Don't change or redo anything");
});

test('the newest page is easy to preview: on the goal, on the step tile, and from later steps; plus the live site', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const g = state.swarm.goals[0];
  const ui = g.steps.find((s: any) => s.title === 'Build UI');
  // no code fence: Hermes often replies with the page as it is
  Object.assign(ui, { status: 'done', runs: 1, output: 'Here is the page.\n<!doctype html><html><body><h1>Quiz v3</h1></body></html>\nDone.' });
  const deploy = g.steps.find((s: any) => s.title === 'Deploy');
  Object.assign(deploy, { status: 'done', runs: 1, output: 'Deployed.', facts: { url: 'https://quiz.staging.example', environment: 'staging' } });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(hl7.getByRole('link', { name: '🔗 Live site' })).toHaveAttribute('href', 'https://quiz.staging.example');

  await hl7.getByRole('button', { name: '👁 Preview' }).click();
  let full = page.getByRole('dialog', { name: 'Full-screen preview of HL7 v2 Practise quiz — Build UI' });
  await expect(full.frameLocator('iframe').getByRole('heading', { name: 'Quiz v3' })).toBeVisible();
  await page.keyboard.press('Escape');

  await hl7.getByRole('button', { name: 'Preview the page from Build UI' }).click();
  await expect(page.getByRole('dialog', { name: /Full-screen preview/ }).frameLocator('iframe').getByRole('heading', { name: 'Quiz v3' })).toBeVisible();
  await page.keyboard.press('Escape');

  await hl7.getByRole('button', { name: /^Commit: / }).click();                       // a later step still offers it
  const dlg = page.getByRole('dialog', { name: /Commit/ });
  await dlg.getByRole('button', { name: '👁 Preview the page from “Build UI”' }).click();
  full = page.getByRole('dialog', { name: 'Full-screen preview of Build UI' });
  await expect(full.frameLocator('iframe').getByRole('heading', { name: 'Quiz v3' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg.getByRole('link', { name: '🔗 Open the deployed site ↗' })).toBeVisible();
});

test('each goal has its own repository: the Commit step says which repo and branch it will create', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(hl7).toContainText('⎇ DashCoder/HL7-v2-Practise-quiz');
  await expect(hl7.getByRole('button', { name: 'Commit: To do' })).toContainText('Will create ⎇ swarm/hl7-v2-practise-quiz');
  await hl7.getByRole('button', { name: 'Commit: To do' }).click();
  const plan = page.getByRole('region', { name: 'What it will do' });
  await expect(plan).toContainText('RepositoryDashCoder/HL7-v2-Practise-quiz — created as a private repository');
  await expect(plan).toContainText('Branch it createsswarm/hl7-v2-practise-quiz');
  await expect(plan).toContainText("It doesn't merge");
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // a commit that used another branch is flagged
  const commit = state.swarm.goals[0].steps.find((s: any) => s.title === 'Commit');
  Object.assign(commit, { status: 'review', runs: 1, output: 'ok', log: [{ t: 1, text: 'x' }],
    facts: { repo: 'DashCoder/agent-ui', branch: 'quiz', pr: 'https://github.com/DashCoder/agent-ui/pull/9' } });
  await page.reload();
  await page.getByRole('button', { name: 'Commit: Check it' }).click();
  await expect(page.getByRole('region', { name: "What you're approving" })).toContainText(
    "It didn't do what was planned: it used branch quiz instead of swarm/hl7-v2-practise-quiz and repository DashCoder/agent-ui");
});

test('new goal: the repository follows the title; making it yourself shows how to give the agent access', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  await page.getByRole('button', { name: '+ New goal' }).click();
  const dlg = page.getByRole('dialog', { name: 'New goal' });
  await dlg.getByLabel('Label').fill('Landing page for FileDone');
  await expect(dlg.getByLabel('Repository', { exact: true })).toHaveValue('Landing-page-for-FileDone');
  await expect(dlg.getByLabel('Branch it creates')).toHaveValue('swarm/landing-page-for-filedone');
  await expect(dlg.getByText('The agent will use DashCoder/Landing-page-for-FileDone (creating it if needed) and create the branch swarm/landing-page-for-filedone.')).toBeVisible();
  await dlg.getByLabel('Repository', { exact: true }).fill('agent-ui');
  await expect(dlg.getByRole('alert')).toContainText("agent-ui is this app's own code");
  await dlg.getByLabel('Repository', { exact: true }).fill('filedone-landing');
  await dlg.getByLabel("Create it as a private repository if it doesn't exist").uncheck();
  const access = dlg.getByText('Give the agent access to your repository');
  await expect(access).toBeVisible();
  await expect(dlg).toContainText('Settings → Collaborators and teams → Add people');
  await expect(dlg).toContainText('add inagenticai with the Write role');
  await expect(dlg).toContainText('gh repo view DashCoder/filedone-landing');
  await dlg.getByRole('button', { name: 'Add goal' }).click();
  await expect.poll(() => state.swarm.lastGoal?.code).toEqual({ owner: '', repo: 'filedone-landing', branch: 'swarm/landing-page-for-filedone', create: false });
});

test('from any preview you can describe an issue, pick who fixes it, and stop or run again up to the current stage', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const g = state.swarm.goals[0];
  const ui = g.steps.find((s: any) => s.title === 'Build UI');
  Object.assign(ui, { status: 'done', runs: 1, output: '```html\n<button>ertical bar (|)</button>\n```' });
  const judge = g.steps.find((s: any) => s.kind === 'judge');
  Object.assign(judge, { status: 'done', runs: 1, output: 'Score 4/5', verdict: { score: 4, pass: true, summary: 'ok', judge: 'x', checks: [] } });
  const commit = g.steps.find((s: any) => s.title === 'Commit');
  Object.assign(commit, { status: 'review', runs: 1, output: 'ok', facts: { branch: 'swarm/hl7-v2-practise-quiz', pr: 'https://github.com/a/b/pull/1' } });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await hl7.getByRole('button', { name: 'Commit: Check it' }).click();
  const dlg = page.getByRole('dialog', { name: /Commit/ });
  await dlg.getByRole('button', { name: '✎ Report an issue to fix' }).click();
  const full = page.getByRole('dialog', { name: 'Full-screen preview of Build UI' });
  await expect(full.frameLocator('iframe').getByRole('button', { name: 'ertical bar (|)' })).toBeVisible();
  const box = full.getByRole('complementary', { name: 'Report an issue' });
  await expect(box.getByLabel('Who fixes it')).toHaveValue(ui.id);
  await expect(box).toContainText('Run the steps after it again, up to “Commit” (Preview and LLM as a judge → Commit)');
  await expect(box.getByRole('button', { name: '▶ Fix it' })).toBeDisabled();
  await box.getByLabel('Describe the problem you see').fill('Answer buttons drop the first letter: “ertical bar (|)” should be “Vertical bar (|)”');
  await box.getByLabel(/Run the steps after it again/).check();
  await box.getByRole('button', { name: '▶ Fix it and run up to “Commit”' }).click();
  await expect(full).toBeHidden();
  await expect.poll(() => state.swarm.lastFix).toEqual({ step: 'Build UI', until: commit.id,
    feedback: 'Answer buttons drop the first letter: “ertical bar (|)” should be “Vertical bar (|)”' });
  await expect(dlg).toBeVisible();

  // from the goal's Preview: stop afterwards so I can check again
  await dlg.getByRole('button', { name: 'Close' }).click();
  state.swarm.ticks.clear();
  Object.assign(ui, { status: 'done', output: '```html\n<button>omma (,)</button>\n```' });
  g.auto = false;
  await page.reload();
  await hl7.getByRole('button', { name: '👁 Preview' }).click();
  const full2 = page.getByRole('dialog', { name: /Full-screen preview of HL7 v2 Practise quiz/ });
  await full2.getByRole('button', { name: '✎ Report an issue' }).click();
  await full2.getByLabel('Describe the problem you see').fill('Comma shows as “omma (,)”');
  await full2.getByRole('button', { name: '▶ Fix it' }).click();
  await expect.poll(() => state.swarm.lastFix).toEqual({ step: 'Build UI', feedback: 'Comma shows as “omma (,)”' });
});

test('model, OpenRouter key and GitHub are visible from the start and easy to change', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const bar = page.getByRole('region', { name: 'Board settings' });
  await expect(bar).toContainText("Model qwen3.6:35b-a3b — Chat's model");
  await expect(bar).toContainText("OpenRouter key The server's key …er01");
  await expect(bar).toContainText('GitHub DashCoder · pushes as inagenticai');
  await bar.getByRole('button', { name: '⚙ Change' }).click();
  const dlg = page.getByRole('dialog', { name: 'Board settings' });
  await dlg.getByLabel('Model', { exact: true }).selectOption({ label: 'Claude Sonnet 5.5 — anthropic/claude-sonnet-5.5' });
  await dlg.getByLabel('New key for the Swarm board').fill('nope');
  await dlg.getByRole('button', { name: 'Check and save key' }).click();
  await expect(page.getByRole('alert').first()).toContainText('starts with sk-or-');
  await dlg.getByLabel('New key for the Swarm board').fill('sk-or-v1-boardboard02');
  await dlg.getByRole('button', { name: 'Check and save key' }).click();
  await expect(dlg.getByRole('status')).toContainText('saved');
  await dlg.getByLabel('Account or organisation for new repositories').fill('acme');
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dlg).toBeHidden();
  expect(state.swarm.settings).toEqual({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5', owner: 'acme', agent: 'inagenticai' });
  await expect(bar).toContainText('anthropic/claude-sonnet-5.5 (OpenRouter)');
  await expect(bar).toContainText("The board's own key …rd02");

  // a goal's own key (e.g. a client's)
  await page.getByRole('button', { name: 'Edit main goal: Chapter of story with AI endings' }).click();
  const gd = page.getByRole('dialog', { name: 'Main goal' });
  await gd.getByLabel('OpenRouter key for this goal').fill('sk-or-v1-clientclient3');
  await gd.getByRole('button', { name: 'Save key' }).click();
  await gd.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('region', { name: 'Goal: Chapter of story with AI endings' })).toContainText('🔑 own key …ent3');
});

test('one click to switch between Claude, OpenAI, Gemini, Kimi and Ollama, run with Claude and preview each run', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  const hl7 = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  const pick = hl7.getByRole('group', { name: 'Model for HL7 v2 Practise quiz' });
  await expect(pick.getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'true');
  await expect(pick.getByRole('button')).toHaveText(['Default', 'Claude', 'GPT-6.1', 'Gemini 4', 'Kimi', 'Ollama', 'Other…']);
  for (const [name, model] of [['OpenAI GPT-6.1 Terra', 'openai/gpt-6.1-terra'], ['Google Gemini 4 Argon', 'google/gemini-4-argon'],
                               ['Kimi K3.1 Pro', 'moonshotai/kimi-k3.1-pro'], ['Ollama: qwen3.6:35b-a3b (local)', 'qwen3.6:35b-a3b']]) {
    await pick.getByRole('button', { name }).click();
    await expect(pick.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    expect(state.swarm.goals[0].model.model).toBe(model);
  }

  // in the Build UI step: run with Claude in one click
  await hl7.getByRole('button', { name: 'Build UI: To do' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('group', { name: 'Run with a model' }).getByRole('button', { name: 'Run with Claude Sonnet 5.5' }).click();
  await expect.poll(() => state.swarm.goals[0].model.model).toBe('anthropic/claude-sonnet-5.5');
  await expect(dlg.getByRole('button', { name: '👁 Preview the page' })).toBeVisible({ timeout: 10_000 });
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(pick.getByRole('button', { name: 'Claude Sonnet 5.5' })).toHaveAttribute('aria-pressed', 'true');

  // the run log keeps each run's page to compare
  await page.getByText('Run log — every run, for comparing models').click();
  await page.getByRole('table', { name: 'Runs' }).getByRole('button', { name: 'View' }).first().click();
  await page.getByRole('button', { name: "👁 Preview this run's page" }).click();
  await expect(page.getByRole('dialog', { name: /Full-screen preview of Build UI · run 1/ }).frameLocator('iframe')
    .getByRole('heading', { name: 'Quiz for Build UI' })).toBeVisible();
});

test('a goal can have its own GitHub token (simple text box), shown on its tile, never shown again', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  await page.getByRole('button', { name: 'Edit main goal: HL7 v2 Practise quiz' }).click();
  const dlg = page.getByRole('dialog', { name: 'Main goal' });
  const box = dlg.getByLabel('GitHub token for this goal');
  await expect(box).toHaveAttribute('type', 'password');
  await box.fill('nope');
  await dlg.getByRole('button', { name: 'Check and save token' }).click();
  await expect(page.getByRole('alert').first()).toContainText('starts with github_pat_');
  await box.fill('github_pat_goaltoken1234567890ab');
  await dlg.getByRole('button', { name: 'Check and save token' }).click();
  await expect(dlg.getByRole('status')).toContainText('Signed in as inagenticai');
  await expect(box).toHaveValue('');
  await expect(dlg.getByText('Which token, and what it allows')).toBeVisible();
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' })).toContainText('🐙 GitHub: inagenticai');
  expect(state.swarm.keys[`gh:${state.swarm.goals[0].id}`]).toBe('github_pat_goaltoken1234567890ab');
});

test('Run goal with a step waiting offers: accept and continue, open it, or run again from the start', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const story = state.swarm.goals[1];
  Object.assign(story.steps[0], { status: 'done', runs: 1, output: 'Brief' });
  Object.assign(story.steps[1], { status: 'review', runs: 1, output: 'Score 3/5', verdict: { score: 3, pass: false, summary: 'x', judge: 'j', checks: [] } });
  await page.goto('/swarm');
  const lane = page.getByRole('region', { name: 'Goal: Chapter of story with AI endings' });
  await lane.getByRole('button', { name: '▶ Run goal' }).click();
  let dlg = page.getByRole('dialog', { name: 'Run “Chapter of story with AI endings”' });
  await expect(dlg).toContainText('“Preview and LLM as a judge” is waiting for you to check its result');
  await dlg.getByRole('button', { name: 'Open “Preview and LLM as a judge”' }).click();
  await expect(page.getByRole('dialog', { name: /Preview and LLM as a judge/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await lane.getByRole('button', { name: '↻ Run again…' }).click();
  dlg = page.getByRole('dialog', { name: 'Run “Chapter of story with AI endings”' });
  await dlg.getByRole('button', { name: '↻ Run again from the start' }).click();
  await expect.poll(() => state.swarm.lastGoalRun).toBe('start');
  await expect(lane.getByRole('button', { name: 'Research: Running' })).toBeVisible();
});

test('a step shows clearly that it has started and is running', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  await page.goto('/swarm');
  await page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' }).getByRole('button', { name: 'Research: To do' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: '▶ Run this step' }).click();
  const banner = dlg.getByRole('status', { name: 'This step is running' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/Starting…|Running now/);
  await expect(banner.getByRole('button', { name: '■ Stop' })).toBeVisible();
  state.swarm.ticks.set(state.swarm.goals[0].steps[0].id, 999);
});

test('previews work for long results, from GitHub, and explain when there is no page', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const g = state.swarm.goals[0];
  const ui = g.steps.find((s: any) => s.title === 'Build UI');
  const full = '```html\n<!doctype html><html><body><h1>Service Primer</h1>' + '<p>x</p>'.repeat(8000) + '</body></html>\n```';
  // the board only has the start and end of a long result
  Object.assign(ui, { status: 'done', runs: 1, outputSize: full.length,
    output: full.slice(0, 20000) + '\n\n…(characters not shown here: open the whole result)…\n\n' + full.slice(-18000) });
  state.swarm.fullOutputs[ui.id] = full;
  state.swarm.keys[`gh:${g.id}`] = 'github_pat_goaltoken1234567890ab';
  g.git = { repo: 'DashCoder/service-primer', branch: 'swarm/complete-service-primer' };
  state.swarm.branchFile = '<!doctype html><h1>From the branch</h1>';
  await page.goto('/swarm');
  const lane = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await lane.getByRole('button', { name: '👁 Preview' }).click();
  let fullp = page.getByRole('dialog', { name: /Full-screen preview of HL7 v2 Practise quiz — Build UI/ });
  await expect(fullp.frameLocator('iframe').getByRole('heading', { name: 'Service Primer' })).toBeVisible();
  await page.keyboard.press('Escape');
  await lane.getByRole('button', { name: '👁 From GitHub' }).click();
  fullp = page.getByRole('dialog', { name: /Full-screen preview of .*index.html on swarm\/complete-service-primer/ });
  await expect(fullp.frameLocator('iframe').getByRole('heading', { name: 'From the branch' })).toBeVisible();
  await page.keyboard.press('Escape');

  // the step: whole result on request; and a hint when a build step has no page
  await lane.getByRole('button', { name: 'Build UI: Done' }).click();
  const dlg = page.getByRole('dialog', { name: /Build UI/ });
  await dlg.getByRole('button', { name: /Show the whole result/ }).click();
  await expect(dlg.locator('.sw-output')).not.toContainText('not shown here');
  await dlg.getByRole('button', { name: 'Close' }).click();
  Object.assign(ui, { output: 'I updated index.html and server.mjs.', outputSize: 36 });
  await page.reload();
  await page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' }).getByRole('button', { name: 'Build UI: Done' }).click();
  await expect(page.getByText("No page to preview in this result")).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: '👁 Preview index.html from GitHub' })).toBeVisible();
});

test('with a GitHub token the goal can always preview its branch; the judge explains when no step made a page', async ({ page }) => {
  const state = await mockApi(page, { loggedIn: true });
  const g = state.swarm.goals[0];
  Object.assign(g.steps[0], { status: 'done', runs: 1, output: 'Brief' });
  Object.assign(g.steps[1], { status: 'done', runs: 1, output: 'I updated index.html.' });
  await page.goto('/swarm');
  const lane = page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' });
  await expect(lane.getByRole('button', { name: '👁 No page yet' })).toBeDisabled();
  await lane.getByRole('button', { name: 'Preview and LLM as a judge: To do' }).click();
  await expect(page.getByText('No page to preview yet: none of the steps before this one returned a page.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  state.swarm.keys[`gh:${g.id}`] = 'github_pat_goaltoken1234567890ab';
  state.swarm.branchFile = '<!doctype html><h1>Main branch page</h1>';
  await page.reload();
  await page.getByRole('region', { name: 'Goal: HL7 v2 Practise quiz' }).getByRole('button', { name: '👁 From GitHub' }).click();
  await expect(page.getByRole('dialog', { name: /Full-screen preview/ }).frameLocator('iframe').getByRole('heading', { name: 'Main branch page' })).toBeVisible();
});
