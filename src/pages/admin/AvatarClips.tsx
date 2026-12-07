import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../api/client';

/** A small "?" style button that opens a panel next to it; closes on Esc or a click outside. */
export function InfoPopover({ label, title, children, align = 'left' }: { label: string; title: string; children: ReactNode;
  align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span className="info-pop" ref={box}>
      <button type="button" className="info-pop__btn" aria-expanded={open} aria-haspopup="dialog"
              onClick={() => setOpen(!open)}>ⓘ {label}</button>
      {open && (
        <div className={`info-pop__panel info-pop__panel--${align}`} role="dialog" aria-label={title}>
          <div className="info-pop__head">
            <strong>{title}</strong>
            <button type="button" className="info-pop__close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          </div>
          {children}
        </div>
      )}
    </span>
  );
}

const BASE = 'Animate this exact photo. Locked-off camera, no zoom, no pan, no cuts. Head and shoulders, face centred in '
  + 'the frame, with space above the head and on both sides. The person stays in the same position, framing, lighting and '
  + 'background throughout.';
const END = 'The last frame returns to the exact pose of the first frame so the clip loops seamlessly. 8 seconds. No audio, '
  + 'no music, no text or subtitles.';

/** The three videos the avatar needs: one to listen, two to talk (so replies don't look repetitive). */
export const VIDEOS = [
  { n: 1, name: 'Listening', kind: 'Idle (listening)',
    text: `${BASE} They are listening attentively: natural blinking, slight breathing, a small occasional nod and a subtle friendly expression. Mouth closed, not speaking. ${END}` },
  { n: 2, name: 'Talking', kind: 'Talking',
    text: `${BASE} They are talking to the viewer in a calm, friendly way: natural mouth movement as if speaking, occasional blinks, small head movements, no hand gestures. Start and end with the mouth closed. ${END}` },
  { n: 3, name: 'Talking, with a smile', kind: 'Talking',
    text: `${BASE} They are explaining something warmly to the viewer: natural mouth movement as if speaking, a brief smile midway, a small nod, light eyebrow expression, no hand gestures. Start and end with the mouth closed. ${END}` },
];

function CopyPrompt({ name, text }: { name: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="info-pop__prompt">
      <div className="info-pop__prompt-head">
        <span>{name}</span>
        <button type="button" className="btn btn--soft btn--tiny" aria-label={`Copy the prompt for ${name}`} onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
        }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <p>{text}</p>
    </div>
  );
}

/** ❓ How to make the avatar's 3 videos with a video model (Gemini/Veo, Sora, Runway, Kling…) from one photo. */
export function ClipHelp({ label = 'How to make clips', align = 'left' }: { label?: string; align?: 'left' | 'right' }) {
  return (
    <InfoPopover label={label} title="Make your 3 avatar videos" align={align}>
      <p>The avatar needs <b>3 short videos</b> of the same face: one where it <b>listens</b> and two where it
        <b> talks</b> (two, so replies don't look repetitive). A video model makes them from one photo in a few minutes.</p>
      <h4>1. Get ready</h4>
      <ol>
        <li><b>One photo</b>: front-facing, head and shoulders, plain background, good light, mouth closed. Use it for all 3 videos.</li>
        <li><b>A video model that animates a photo</b>, e.g. Gemini (choose <b>Video</b>, Veo), OpenAI Sora, Runway or Kling.</li>
        <li><b>Settings</b>: 16:9 (or square if offered), 720p, about 8 seconds, sound off if there's a switch.</li>
      </ol>
      <h4>2. Make the 3 videos</h4>
      <p className="small" style={{ margin: '0 0 4px' }}>For each one: add the photo, paste its prompt, generate, and download the video.</p>
      {VIDEOS.map((v) => <CopyPrompt key={v.n} name={`Video ${v.n}: ${v.name}`} text={v.text} />)}
      <p className="muted small">If the face, light or framing drifts from the photo, generate that video again: the
        avatar switches between them and any difference shows.</p>
      <h4>3. Upload them here</h4>
      <ol>
        <li>Under <b>Upload a clip</b>, choose <b>Video 1</b> and pick <b>Idle (listening)</b>; then <b>Video 2</b> and
          <b> Video 3</b> as <b>Talking</b>. Keep "Skip the first half-second" ticked.</li>
        <li>Each is made into a smooth, square loop without sound and added to the lists by itself. Nothing to type.</li>
        <li>Check the <b>Preview</b>: tick <i>Preview talking state</i> to see the talking videos.</li>
      </ol>
      <h4>Or record yourself</h4>
      <p className="small">Phone on a stand at eye level, face in the middle, light from the front. Record 10–15 s listening and
        two takes of 10–15 s talking, starting and ending in the same pose. Upload them the same way; sound is removed (the voice
        comes from the Voice setting).</p>
      <p className="muted small">Only use a face you have the right to use. Video models won't animate public figures or children.</p>
    </InfoPopover>
  );
}

type Shape = 'square' | 'wide' | 'tall';

/** Upload a video; the server turns it into a seamless loop and adds it to the avatar. */
export function ClipUpload({ onAdded, agent = '', agentName }: { onAdded: (r: { url: string; kind: 'idle' | 'talk'; posterUrl: string | null }) => void;
  agent?: string; agentName?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<'idle' | 'talk'>('idle');
  const [shape, setShape] = useState<Shape>('square');
  const [skipStart, setSkipStart] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = progress !== null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setError(null); setStatus(null); setProgress(0);
    try {
      const r = await api.avatarClip(file, { kind, shape, skip: skipStart ? 0.5 : 0, agent }, setProgress);
      setStatus(`Added a ${r.seconds} s ${kind === 'idle' ? 'idle' : 'talking'} clip.`);
      onAdded(r);
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setProgress(null);
    }
  };

  return (
    <form className="panel form clip-upload" onSubmit={submit} aria-label="Upload a clip">
      <h2 className="panel__title">Upload a clip{agentName ? ` for ${agentName}` : ''}</h2>
      <p className="muted small">A video from Gemini or your phone (up to 300 MB). It's made into a smooth loop and
        added to the lists on the left.</p>
      <label className="field"><span>Video file</span>
        <input ref={input} type="file" accept="video/*" disabled={busy}
               onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <fieldset className="field">
        <span>This clip is</span>
        <label className="check"><input type="radio" name="clip-kind" checked={kind === 'idle'} disabled={busy}
                                        onChange={() => setKind('idle')} /> Idle (listening)</label>
        <label className="check"><input type="radio" name="clip-kind" checked={kind === 'talk'} disabled={busy}
                                        onChange={() => setKind('talk')} /> Talking</label>
      </fieldset>
      <label className="field"><span>Shape</span>
        <select value={shape} disabled={busy} onChange={(e) => setShape(e.target.value as Shape)}>
          <option value="square">Square 720 × 720 (fits the round avatar)</option>
          <option value="wide">Wide 1280 × 720</option>
          <option value="tall">Tall 720 × 1280</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={skipStart} disabled={busy} onChange={(e) => setSkipStart(e.target.checked)} />
        Skip the first half-second (where Gemini videos often still settle)
      </label>
      <div className="form__footer">
        {error && <span className="form-error" role="alert">{error}</span>}
        {busy && <span className="muted" role="status">
          {progress! < 100 ? `Uploading ${progress}%…` : 'Making the loop… (up to a minute)'}</span>}
        {!busy && status && <span className="muted" role="status">{status}</span>}
        <button type="submit" className="btn btn--dark" disabled={!file || busy}>Upload</button>
      </div>
    </form>
  );
}
