import type { AvatarConfig } from '../api/types';

/** What an agent's chat shows and says: its own picture and clips and its own voice where set, else the default's.
 * Autoplay, read-aloud and the live avatar switch are always the site's. */
export function avatarFor(avatar: AvatarConfig, agent?: string): AvatarConfig {
  const own = agent ? avatar.agents?.[agent] : undefined;
  if (!own) return avatar;
  const face = !!(own.posterUrl || own.idleVideos?.length || own.talkVideos?.length);
  return { ...avatar, voice: own.voice || avatar.voice,
           ...(face ? { posterUrl: own.posterUrl || avatar.posterUrl, idleVideos: own.idleVideos ?? [],
                        talkVideos: own.talkVideos ?? [] } : {}) };
}
