import type { AvatarConfig } from '../api/types';

/** The face an agent's chat shows: its own (picture and/or clips) when it has one, else the site's.
 * Voice, autoplay and the live avatar settings are always the site's. */
export function avatarFor(avatar: AvatarConfig, agent?: string): AvatarConfig {
  const own = agent ? avatar.agents?.[agent] : undefined;
  if (!own || !(own.posterUrl || own.idleVideos?.length || own.talkVideos?.length)) return avatar;
  return { ...avatar, posterUrl: own.posterUrl || avatar.posterUrl, idleVideos: own.idleVideos ?? [],
           talkVideos: own.talkVideos ?? [] };
}

export const hasOwnFace = (avatar: AvatarConfig, agent: string) => avatarFor(avatar, agent) !== avatar;
