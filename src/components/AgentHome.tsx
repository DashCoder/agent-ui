import { Link } from 'react-router-dom';
import type { SiteConfig } from '../api/types';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { avatarFor } from '../lib/avatar';
import { HomeTabs } from '../pages/SwarmPage';
import { PLUGINS } from '../plugins';

export interface ChatAgent { id: string; name: string; intro: string; examples: string[]; href: string }

/** The agents a visitor can chat with: the site's assistant (it can use every agent) and each installed agent. */
export function chatAgents(config: SiteConfig): { main: ChatAgent; agents: ChatAgent[] } {
  const main: ChatAgent = {
    id: '', name: config.assistant.name, href: '/chat', examples: config.quickReplies.slice(0, 2),
    intro: 'Ask anything. It knows the business and can use every agent below for you.',
  };
  const agents = (config.plugins ?? []).filter((p) => p.agentName).map((p) => {
    const ui = PLUGINS.find((u) => u.agent?.id === p.name || u.id === p.name);
    return { id: p.name, name: p.agentName!, href: `/?agent=${encodeURIComponent(p.name)}`,
             intro: ui?.agent?.description || p.assistantHint || '', examples: (p.quickReplies ?? []).slice(0, 2) };
  });
  return { main, agents };
}

/** One-click links to the other agents (next to the avatar in the chat). */
export function AgentSwitcher({ current }: { current?: string }) {
  const { config } = useSiteConfig();
  const { main, agents } = chatAgents(config);
  if (!agents.length) return null;
  return (
    <nav className="sl-agents" aria-label="Switch agent">
      <Link to="/" className="sl-agents__link" title="All agents">🏠 All</Link>
      {[main, ...agents].map((a) => (
        <Link key={a.id || 'main'} to={a.href} className={`sl-agents__link ${(current ?? '') === a.id ? 'is-on' : ''}`}
              aria-current={(current ?? '') === a.id ? 'page' : undefined} title={a.intro}>{a.name}</Link>
      ))}
    </nav>
  );
}

/** The start page: a tile per agent with what it does and something to ask it. */
export function AgentHome() {
  const { config } = useSiteConfig();
  const { main, agents } = chatAgents(config);
  const tile = (a: ChatAgent, lead = false) => (
    <li key={a.id || 'main'} className={`home-tile ${lead ? 'home-tile--lead' : ''}`}>
      <Link to={a.href} className="home-tile__link" aria-label={`Chat with ${a.name}`}>
        <img className="home-tile__pic" src={avatarFor(config.avatar, a.id || undefined).posterUrl} alt="" />
        <span className="home-tile__body">
          <span className="home-tile__name">{a.name}</span>
          <span className="home-tile__intro">{a.intro}</span>
          {a.examples.length > 0 && (
            <span className="home-tile__ask">{a.examples.map((q) => <span key={q}>“{q}”</span>)}</span>
          )}
        </span>
        <span className="home-tile__go" aria-hidden="true">Chat →</span>
      </Link>
    </li>
  );
  return (
    <div className="home">
      <header className="home__head">
        <span className="home__brand">{config.brand.name}</span>
        <HomeTabs on="agents" />
        <Link to="/admin" className="home__admin">Admin →</Link>
      </header>
      <main className="home__main">
        <h1>Who would you like to talk to?</h1>
        <p className="home__sub">Each agent does one job well. Pick one to start, and switch any time next to its picture.</p>
        <ul className="home__tiles" aria-label="Agents">
          {tile(main, true)}
          {agents.map((a) => tile(a))}
        </ul>
      </main>
    </div>
  );
}
