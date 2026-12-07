import { useLocation, useSearchParams } from 'react-router-dom';
import { AgentHome, chatAgents } from '../components/AgentHome';
import { ChatExperience } from '../components/ChatExperience';
import { useSiteConfig } from '../hooks/useSiteConfig';

/** The visitor pages. / shows a tile per agent (or the chat straight away when there are no agents), /chat is the
 * site's assistant, and /?agent=kpi opens that agent's chat (Kai). */
export function ChatPage() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const { config, loaded } = useSiteConfig();
  const agent = params.get('agent') ?? undefined;
  if (!agent && pathname !== '/chat') {
    if (!loaded) return <div className="chat-page" />;
    if (chatAgents(config).agents.length) return <AgentHome />;
  }
  return (
    <div className="chat-page">
      <ChatExperience key={agent ?? 'main'} agent={agent} />
    </div>
  );
}
