import { useEffect, useState, type FormEvent } from 'react';
import type { AvatarConfig } from '../../api/types';
import { AvatarPanel } from '../../components/AvatarPanel';
import { useSpeech } from '../../hooks/useSpeech';
import { PageHeader } from './AdminLayout';
import { ClipHelp, ClipUpload } from './AvatarClips';
import { api } from '../../api/client';
import { ALL, useAgent } from './agents';
import { lines, useSettings } from './useSettings';

/** Microsoft Edge neural voices (free). Any other "xx-XX-NameNeural" voice also works. */
export const VOICES: { id: string; label: string }[] = [
  { id: 'en-GB-RyanNeural', label: 'Ryan – British, male' },
  { id: 'en-GB-ThomasNeural', label: 'Thomas – British, male' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia – British, female' },
  { id: 'en-GB-LibbyNeural', label: 'Libby – British, female' },
  { id: 'en-US-AndrewNeural', label: 'Andrew – American, male' },
  { id: 'en-US-AvaNeural', label: 'Ava – American, female' },
  { id: 'en-IE-ConnorNeural', label: 'Connor – Irish, male' },
  { id: 'sv-SE-MattiasNeural', label: 'Mattias – Swedish, male' },
  { id: 'sv-SE-SofieNeural', label: 'Sofie – Swedish, female' },
];

export function AvatarSettings() {
  const { settings, save, status, error } = useSettings();
  // The agent picked in the left menu's Agent dropdown: "All agents" edits the default face and voice; an agent edits
  // its own (or keeps the default).
  const { agent } = useAgent();
  const who = agent.id === ALL ? '' : agent.id;
  const whoName = who ? agent.name : undefined;
  const [form, setForm] = useState({ posterUrl: '', idle: '', talk: '', speakReplies: false, autoplay: true,
    voice: 'en-GB-RyanNeural', agentVoice: '', agentFace: '',
    simliEnabled: false, simliFaceId: '', simliFormat: 'square' as NonNullable<AvatarConfig['simliFormat']> });
  const site = settings?.avatar;
  const voiceHeard = who ? form.agentVoice : form.voice;
  const speech = useSpeech(voiceHeard);
  const [previewTalking, setPreviewTalking] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);
  const [posterMsg, setPosterMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const uploadPoster = async (file: File) => {
    setPosterBusy(true); setPosterMsg(null);
    try {
      const r = await api.avatarPoster(file, who);
      setForm((f) => ({ ...f, posterUrl: r.posterUrl }));
      setPosterMsg({ text: '✓ Picture saved.' });
    } catch (e) { setPosterMsg({ text: (e as Error).message, error: true }); } finally { setPosterBusy(false); }
  };

  useEffect(() => {
    if (!settings) return;
    const a = settings.avatar;
    // An agent's own values where it has them, else the default's (prefilled, so there's nothing to choose)
    const own = who ? a.agents?.[who] : undefined;
    const ownFace = !!own && !!(own.posterUrl || own.idleVideos?.length || own.talkVideos?.length);
    const f = ownFace ? { posterUrl: own!.posterUrl || a.posterUrl, idleVideos: own!.idleVideos ?? [], talkVideos: own!.talkVideos ?? [] } : a;
    const voice = a.voice || 'en-GB-RyanNeural';
    setForm({ posterUrl: f.posterUrl, idle: f.idleVideos.join('\n'), talk: f.talkVideos.join('\n'),
              speakReplies: a.speakReplies, autoplay: a.autoplay !== false, voice,
              agentVoice: own?.voice || voice, agentFace: who ? a.simliFaces?.[who] || a.simliFaceId || '' : '',
              simliEnabled: !!a.simliEnabled, simliFaceId: a.simliFaceId ?? '', simliFormat: a.simliFormat ?? 'square' });
    setPosterMsg(null);
  }, [settings, who]);

  const preview: AvatarConfig = {
    posterUrl: form.posterUrl, idleVideos: lines(form.idle), talkVideos: lines(form.talk),
    speakReplies: form.speakReplies, autoplay: form.autoplay, voice: voiceHeard, simliEnabled: form.simliEnabled,
    simliFaceId: form.simliFaceId.trim(), simliFormat: form.simliFormat };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (who) {
      // Only what differs from the default is the agent's own, so a later change to the default still reaches it
      const same = (x: string[], y: string[] = []) => x.join('\n') === y.join('\n');
      const sameFace = form.posterUrl.trim() === (site?.posterUrl ?? '') && same(lines(form.idle), site?.idleVideos)
        && same(lines(form.talk), site?.talkVideos);
      const face = sameFace ? { posterUrl: '', idleVideos: [], talkVideos: [] }
        : { posterUrl: form.posterUrl.trim(), idleVideos: lines(form.idle), talkVideos: lines(form.talk) };
      const voice = form.agentVoice === (site?.voice || 'en-GB-RyanNeural') ? '' : form.agentVoice;
      const faceId = form.agentFace.trim() === (site?.simliFaceId ?? '') ? '' : form.agentFace.trim();
      void save({ avatar: { agents: { [who]: { ...face, voice } }, simliFaces: { [who]: faceId } } });
      return;
    }
    const { voice: _v, ...rest } = preview;
    void save({ avatar: { ...rest, voice: form.voice } });
  };

  return (
    <>
      <PageHeader title={whoName ? `Avatar · ${whoName}` : 'Avatar'}
                  subtitle={whoName ? `${whoName}'s face and voice, filled in from the default until you change them. Pick another agent in the Agent menu on the left.`
                    : 'The default face and voice, for every agent without its own. Pick an agent in the Agent menu on the left to give it its own.'}
                  actions={<ClipHelp label="Help: make your 3 avatar videos" align="right" />} />
      <div className="two-col">
        <form className="panel form" onSubmit={submit}>
          <div className="field">
            <label htmlFor="poster-url">Picture (poster image URL)</label>
            <div className="poster-row">
              {form.posterUrl && <img className="poster-row__thumb" src={form.posterUrl} alt="" />}
              <input id="poster-url" value={form.posterUrl} onChange={(e) => setForm({ ...form, posterUrl: e.target.value })} />
              <label className={`btn poster-row__upload ${posterBusy ? 'is-busy' : ''}`}>
                {posterBusy ? 'Uploading…' : 'Upload image'}
                <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload a picture" disabled={posterBusy}
                       onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPoster(f); e.target.value = ''; }} />
              </label>
            </div>
            <span className="muted small">Shown before the clips load, and as the face when there are none. A JPG, PNG or WebP
              photo (up to 15 MB) is cropped to a square around the face and saved straight away.</span>
            {posterMsg && <span className={posterMsg.error ? 'form-error' : 'muted small'} role={posterMsg.error ? 'alert' : 'status'}>{posterMsg.text}</span>}
          </div>
          <div className="clip-help-row"><span className="muted small">Clips are short looping videos of the face.</span>{' '}
            <ClipHelp /></div>
          <label className="field"><span>Idle (listening) clips — one URL per line</span>
            <textarea rows={3} value={form.idle} onChange={(e) => setForm({ ...form, idle: e.target.value })}
                      placeholder="/avatar/idle_1.mp4" />
          </label>
          <label className="field"><span>Talking clips — one URL per line</span>
            <textarea rows={3} value={form.talk} onChange={(e) => setForm({ ...form, talk: e.target.value })}
                      placeholder="/avatar/talk_1.mp4" />
          </label>
          <p className="muted small">Uploaded clips are added to these lists and saved by themselves: you don't need to
            type anything. To stop using a clip, delete its line and press Save. You can also list any HTTPS video URL.</p>

          {who ? (
            <label className="field"><span>{whoName}'s voice</span>
              <select value={form.agentVoice} aria-label="Voice" onChange={(e) => setForm({ ...form, agentVoice: e.target.value })}>
                {!VOICES.some((v) => v.id === form.agentVoice) && <option value={form.agentVoice}>{form.agentVoice}</option>}
                {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </label>
          ) : <>
            <label className="check">
              <input type="checkbox" checked={form.autoplay}
                     onChange={(e) => setForm({ ...form, autoplay: e.target.checked })} />
              Play the clips as soon as the page opens (without sound; the play button adds the voice)
            </label>
            <label className="check">
              <input type="checkbox" checked={form.speakReplies}
                     onChange={(e) => setForm({ ...form, speakReplies: e.target.checked })} />
              Read replies aloud when the visitor presses play
            </label>
            <label className="field"><span>Voice</span>
              <select value={form.voice} onChange={(e) => setForm({ ...form, voice: e.target.value })}>
                {!VOICES.some((v) => v.id === form.voice) && <option value={form.voice}>{form.voice}</option>}
                {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </label>
          </>}
          <button type="button" className="btn" onClick={() => void speech.speak(
            `Hi, I'm ${whoName ?? settings?.assistant.name ?? 'your assistant'}. This is how I sound when I read replies aloud.`)}>
            {speech.speaking ? 'Playing…' : '▶ Test voice'}
          </button>

          {who ? (
            <label className="field"><span>{whoName}'s live avatar: Simli face ID (optional)</span>
              <input value={form.agentFace} aria-label={`${whoName}'s Simli face ID`}
                     placeholder="e.g. a face ID from app.simli.com"
                     onChange={(e) => setForm({ ...form, agentFace: e.target.value })} />
              <span className="muted small">The live lip-synced avatar is switched on, and its shape set, under All agents.</span>
            </label>
          ) : (
            <fieldset className="field">
              <span>Live avatar (Simli, optional)</span>
              <label className="check">
                <input type="checkbox" checked={form.simliEnabled}
                       onChange={(e) => setForm({ ...form, simliEnabled: e.target.checked })} />
                Let visitors switch on a live lip-synced avatar
              </label>
              <label className="field"><span>Simli face ID (default, for every agent without its own)</span>
                <input value={form.simliFaceId} placeholder="e.g. a face ID from app.simli.com"
                       onChange={(e) => setForm({ ...form, simliFaceId: e.target.value })} />
              </label>
              <label className="field"><span>Shape of the live video (Trinity-2 faces)</span>
                <select value={form.simliFormat} aria-label="Shape of the live video"
                        onChange={(e) => setForm({ ...form, simliFormat: e.target.value as typeof form.simliFormat })}>
                  <option value="square">Square, 768 × 768 (fits the round picture)</option>
                  <option value="portrait">Portrait, 576 × 1024</option>
                  <option value="landscape">Landscape, 1024 × 576</option>
                </select>
              </label>
              <span className="muted small">Also needs the Simli API key on Settings &amp; keys. Sessions are capped per day
                (<code>SIMLI_DAILY_SESSIONS</code>) to control cost. Each agent's own face ID is on its Avatar page.</span>
            </fieldset>
          )}
          <FormFooter status={status} error={error} />
        </form>
        <div className="stack">
        <div className="panel">
          <h2 className="panel__title">Preview{whoName ? ` · ${whoName}` : ''}</h2>
          <AvatarPanel avatar={preview} talking={previewTalking} compact />
          <label className="check" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={previewTalking} onChange={(e) => setPreviewTalking(e.target.checked)} />
            Preview talking state
          </label>
        </div>
        <ClipUpload agent={who} agentName={whoName} onAdded={(r) => setForm((f) => {
          const key = r.kind === 'idle' ? 'idle' : 'talk';
          const list = lines(f[key]);
          return { ...f, [key]: (list.includes(r.url) ? list : [...list, r.url]).join('\n'),
                   posterUrl: r.posterUrl ?? f.posterUrl };
        })} />
        </div>
      </div>
    </>
  );
}

export function FormFooter({ status, error, label = 'Save' }: { status: string | null; error: string | null; label?: string }) {
  return (
    <div className="form__footer">
      {error && <span className="form-error" role="alert">{error}</span>}
      {status && <span className="muted" role="status">{status}</span>}
      <button type="submit" className="btn btn--dark">{label}</button>
    </div>
  );
}
