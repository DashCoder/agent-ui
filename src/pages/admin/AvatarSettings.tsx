import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AvatarConfig } from '../../api/types';
import { AvatarPanel } from '../../components/AvatarPanel';
import { useSiteConfig } from '../../hooks/useSiteConfig';
import { useSpeech } from '../../hooks/useSpeech';
import { PageHeader } from './AdminLayout';
import { ClipHelp, ClipUpload } from './AvatarClips';
import { api } from '../../api/client';
import { hasOwnFace } from '../../lib/avatar';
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
  const [params, setParams] = useSearchParams();
  const who = params.get('for') ?? '';                      // '' = the site's face; else one agent's own face
  const [form, setForm] = useState({ posterUrl: '', idle: '', talk: '', useOwn: false, speakReplies: false, autoplay: true,
    voice: 'en-GB-RyanNeural',
    simliEnabled: false, simliFaceId: '', simliFormat: 'square' as NonNullable<AvatarConfig['simliFormat']>,
    simliFaces: {} as Record<string, string> });
  const { config } = useSiteConfig();
  const agents = (config.plugins ?? []).filter((p) => p.agentName);
  const whoName = agents.find((a) => a.name === who)?.agentName;
  const speech = useSpeech(form.voice);
  const [previewTalking, setPreviewTalking] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);
  const [posterMsg, setPosterMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const uploadPoster = async (file: File) => {
    setPosterBusy(true); setPosterMsg(null);
    try {
      const r = await api.avatarPoster(file, who);
      setForm((f) => ({ ...f, posterUrl: r.posterUrl, useOwn: true }));
      setPosterMsg({ text: '✓ Picture saved.' });
    } catch (e) { setPosterMsg({ text: (e as Error).message, error: true }); } finally { setPosterBusy(false); }
  };

  useEffect(() => {
    if (!settings) return;
    const a = settings.avatar;
    const own = who ? a.agents?.[who] : undefined;
    const useOwn = !!own && !!(own.posterUrl || own.idleVideos?.length || own.talkVideos?.length);
    const f = who ? (own ?? { posterUrl: '', idleVideos: [], talkVideos: [] }) : a;
    setForm({ posterUrl: f.posterUrl, idle: f.idleVideos.join('\n'), talk: f.talkVideos.join('\n'), useOwn,
              speakReplies: a.speakReplies, autoplay: a.autoplay !== false, voice: a.voice || 'en-GB-RyanNeural',
              simliEnabled: !!a.simliEnabled, simliFaceId: a.simliFaceId ?? '', simliFormat: a.simliFormat ?? 'square',
              simliFaces: { ...(a.simliFaces ?? {}) } });
  }, [settings, who]);

  const site = settings?.avatar;
  const faceShown = !who || form.useOwn;     // an agent without its own face shows the site's
  const preview: AvatarConfig = { posterUrl: !who ? form.posterUrl : faceShown ? form.posterUrl || (site?.posterUrl ?? '') : site?.posterUrl ?? '',
                                  idleVideos: faceShown ? lines(form.idle) : site?.idleVideos ?? [],
                                  talkVideos: faceShown ? lines(form.talk) : site?.talkVideos ?? [], speakReplies: form.speakReplies, autoplay: form.autoplay,
                                  voice: form.voice, simliEnabled: form.simliEnabled,
                                  simliFaceId: form.simliFaceId.trim(), simliFormat: form.simliFormat,
                                  simliFaces: Object.fromEntries(Object.entries(form.simliFaces).map(([k, v]) => [k, v.trim()])) };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (who) {
      const own = form.useOwn ? { posterUrl: form.posterUrl.trim(), idleVideos: lines(form.idle), talkVideos: lines(form.talk) }
        : { posterUrl: '', idleVideos: [], talkVideos: [] };
      void save({ avatar: { agents: { [who]: own } } });
      return;
    }
    void save({ avatar: preview });
  };

  return (
    <>
      <PageHeader title="Avatar" subtitle="The face visitors see. Use looping clips of a real presenter for a professional look."
                  actions={<ClipHelp label="Help: make your 3 avatar videos" align="right" />} />
      {agents.length > 0 && (
        <nav className="face-for" aria-label="Whose avatar">
          <span className="muted small">Avatar for</span>
          {[{ id: '', label: 'All agents (default)' }, ...agents.map((a) => ({ id: a.name, label: a.agentName! }))].map((x) => (
            <button key={x.id || 'default'} type="button" className={`btn ${who === x.id ? 'btn--dark' : 'btn--ghost'}`}
                    aria-pressed={who === x.id} onClick={() => setParams(x.id ? { for: x.id } : {})}>
              {x.label}{x.id && hasOwnFace(settings?.avatar ?? config.avatar, x.id) ? ' ●' : ''}</button>
          ))}
        </nav>
      )}
      <div className="two-col">
        <form className="panel form" onSubmit={submit}>
          {who && (
            <div className="face-own">
              <label className="check">
                <input type="radio" name="face" checked={!form.useOwn} onChange={() => setForm({ ...form, useOwn: false })} />
                {whoName} uses the default avatar
              </label>
              <label className="check">
                <input type="radio" name="face" checked={form.useOwn} onChange={() => setForm({ ...form, useOwn: true })} />
                {whoName} has its own picture and videos
              </label>
              <p className="muted small" style={{ margin: 0 }}>Voice and the live avatar are shared: change them under
                {' '}<button type="button" className="link-btn" onClick={() => setParams({})}>All agents (default)</button>.</p>
            </div>
          )}
          {faceShown && <>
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
          </>}
          {!who && <>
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
          <button type="button" className="btn" onClick={() => void speech.speak(
            `Hi, I'm ${settings?.assistant.name ?? 'your assistant'}. This is how I sound when I read replies aloud.`)}>
            {speech.speaking ? 'Playing…' : '▶ Test voice'}
          </button>
          <fieldset className="field">
            <span>Live avatar (Simli, optional)</span>
            <label className="check">
              <input type="checkbox" checked={form.simliEnabled}
                     onChange={(e) => setForm({ ...form, simliEnabled: e.target.checked })} />
              Let visitors switch on a live lip-synced avatar
            </label>
            <label className="field"><span>Simli face ID (the site's assistant)</span>
              <input value={form.simliFaceId} placeholder="e.g. a face ID from app.simli.com"
                     onChange={(e) => setForm({ ...form, simliFaceId: e.target.value })} />
            </label>
            {agents.map((p) => (
              <label key={p.name} className="field"><span>{p.agentName}'s own face ID (optional)</span>
                <input value={form.simliFaces[p.name] ?? ''} placeholder={`Empty: ${p.agentName} uses the face above`}
                       aria-label={`${p.agentName}'s Simli face ID`}
                       onChange={(e) => setForm({ ...form, simliFaces: { ...form.simliFaces, [p.name]: e.target.value } })} />
              </label>
            ))}
            <label className="field"><span>Shape of the live video (Trinity-2 faces)</span>
              <select value={form.simliFormat} aria-label="Shape of the live video"
                      onChange={(e) => setForm({ ...form, simliFormat: e.target.value as typeof form.simliFormat })}>
                <option value="square">Square, 768 × 768 (fits the round picture)</option>
                <option value="portrait">Portrait, 576 × 1024</option>
                <option value="landscape">Landscape, 1024 × 576</option>
              </select>
            </label>
            <span className="muted small">Also needs <code>SIMLI_API_KEY</code> in agent-api's <code>.env</code>.
              Sessions are capped per day (<code>SIMLI_DAILY_SESSIONS</code>) to control cost.</span>
          </fieldset>
          </>}
          {faceShown && <p className="muted small">Uploaded clips are added to these lists and saved by themselves: you don't need to
            type anything. To stop using a clip, delete its line and press Save. You can also list any HTTPS video URL.</p>}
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
        {faceShown && <ClipUpload agent={who} agentName={whoName} onAdded={(r) => setForm((f) => {
          const key = r.kind === 'idle' ? 'idle' : 'talk';
          const list = lines(f[key]);
          return { ...f, useOwn: true, [key]: (list.includes(r.url) ? list : [...list, r.url]).join('\n'),
                   posterUrl: r.posterUrl ?? f.posterUrl };
        })} />}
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
