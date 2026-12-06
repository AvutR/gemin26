'use client';

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Mic, MicOff, Square } from 'lucide-react';
import { decisionScenario, type Visit } from '../lib/field';
import styles from './field-workspace.module.css';

type Evidence = {
  queue: { today: string; priorities: { reference: string; outlet: string; product: string; units: number; followUpOn: string }[] } | null;
  playbook: { reference: string; rule: string }[];
};
type Session = {
  context: AudioContext;
  stream?: MediaStream;
  socket?: WebSocket;
  playback: Set<AudioBufferSourceNode>;
  nextAudioTime: number;
  muted: boolean;
  capture?: AudioWorkletNode;
  draining: boolean;
};

function stopPlayback(session: Session) {
  for (const source of session.playback) source.stop();
  session.playback.clear();
  session.nextAudioTime = session.context.currentTime;
}

function play(session: Session, data: string, onPlayback: (active: boolean) => void) {
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
  const size = bytes.length >> 1;
  if (!size) return;
  const buffer = session.context.createBuffer(1, size, 24000);
  const audio = buffer.getChannelData(0);
  const pcm = new DataView(bytes.buffer);
  for (let index = 0; index < size; index++) audio[index] = pcm.getInt16(index * 2, true) / 32768;
  const source = session.context.createBufferSource();
  source.buffer = buffer;
  source.connect(session.context.destination);
  source.onended = () => {
    session.playback.delete(source);
    if (!session.playback.size) onPlayback(false);
  };
  session.playback.add(source);
  const time = Math.max(session.context.currentTime + 0.025, session.nextAudioTime);
  source.start(time);
  onPlayback(true);
  session.nextAudioTime = time + buffer.duration;
}

export default function LiveVoice({ enabled, scenario, onReview, onManual, onCloseReview, onRecord }: { enabled: boolean; scenario: 'demo' | 'work'; onReview: (draft: Partial<Visit>, transcript: string) => void; onManual: (transcript: string) => void; onCloseReview: (entryId: string) => void; onRecord: () => void }) {
  const active = useRef<Session | null>(null);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening'>('idle');
  const [preferredMode, setPreferredMode] = useState<'tap' | 'hands-free' | null>(null);
  const mode = preferredMode ?? (scenario === 'work' ? 'tap' : 'hands-free');
  const [offline, setOffline] = useState(false);
  const [sending, setSending] = useState(false);
  const [replying, setReplying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [interim, setInterim] = useState('');
  const [heard, setHeard] = useState('');
  const [closePreview, setClosePreview] = useState<{ id: string; entryId: string; outlet: string; product: string } | null>(null);
  const [draft, setDraft] = useState<{ id: string; fields: Partial<Visit> } | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [insight, setInsight] = useState('');
  const [error, setError] = useState('');

  function dispose() {
    const current = active.current;
    if (!current) return;
    active.current = null;
    current.socket?.close();
    current.stream?.getTracks().forEach(track => track.stop());
    stopPlayback(current);
    void current.context.close().catch(() => {});
  }

  useEffect(() => {
    function connectivity() {
      setOffline(!navigator.onLine);
      if (navigator.onLine || !active.current) return;
      dispose();
      setStatus('idle');
      setError('Connection lost. Reconnect for voice, or enter the stockout manually.');
    }
    connectivity();
    window.addEventListener('online', connectivity);
    window.addEventListener('offline', connectivity);
    function background() {
      if (!document.hidden || !active.current) return;
      dispose();
      setStatus('idle');
      setMuted(false);
      setError('Microphone stopped when you left the app. Start again to continue.');
    }
    document.addEventListener('visibilitychange', background);
    return () => {
      document.removeEventListener('visibilitychange', background);
      window.removeEventListener('online', connectivity);
      window.removeEventListener('offline', connectivity);
      dispose();
    };
  }, []);

  async function start() {
    if (active.current || offline) return;
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) {
      setError('Live voice needs microphone permission and a browser with Web Audio support over HTTPS.');
      return;
    }
    const context = new AudioContext();
    const session: Session = { context, playback: new Set(), nextAudioTime: 0, muted: false, draining: false };
    active.current = session;
    setStatus('connecting');
    setMuted(session.muted);
    setSending(false);
    setReplying(false);
    setSpeaking(false);
    setInterim('');
    setHeard('');
    setInsight('');
    setEvidence(null);
    setDraft(null);
    setClosePreview(null);
    try {
      await context.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      if (active.current !== session) { stream.getTracks().forEach(track => track.stop()); return; }
      session.stream = stream;
      stream.getAudioTracks().forEach(track => { track.enabled = false; });
      await context.audioWorklet.addModule('/field/live-mic.js');
      if (active.current !== session) return;
      const url = new URL('/api/field/live', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url);
      session.socket = socket;
      socket.onopen = () => socket.send(JSON.stringify({ type: 'start', scenario }));
      socket.onclose = event => {
        if (active.current !== session) return;
        dispose();
        setStatus('idle');
        setError(event.code === 1000 ? 'Live session ended. Start again to continue.' :
          'Could not keep the live connection. Retry on the Cloud Run HTTPS endpoint or use a recorded note.');
      };
      let newReply = true;
      let newInput = true;
      socket.onmessage = event => {
        if (active.current !== session) return;
        const message = JSON.parse(event.data);
        if (message.type === 'ready') {
          setEvidence(message.evidence ?? null);
          const capture = new AudioWorkletNode(context, 'routenote-mic');
          session.capture = capture;
          const silent = context.createGain();
          silent.gain.value = 0;
          context.createMediaStreamSource(stream).connect(capture).connect(silent).connect(context.destination);
          capture.port.onmessage = ({ data }) => {
            if (active.current !== session || socket.readyState !== WebSocket.OPEN) return;
            if (data === 'flushed') {
              session.draining = false;
              setSending(false);
              socket.send(JSON.stringify({ type: 'pause' }));
              return;
            }
            if (socket.bufferedAmount < 64 * 1024) socket.send(data);
          };
          if (!session.muted) {
            capture.port.postMessage('start');
            stream.getAudioTracks().forEach(track => { track.enabled = true; });
          }
          setStatus('listening');
        } else if (message.type === 'speech') {
          setSpeaking(message.active);
        } else if (message.type === 'interim') {
          setInterim(message.text.slice(-2800));
        } else if (message.type === 'heard') {
          setInterim('');
          const fresh = newInput;
          setHeard(current => (fresh ? message.text : current + message.text).slice(-2800));
          newInput = false;
        } else if (message.type === 'insight') {
          const fresh = newReply;
          setInsight(current => (fresh ? message.text : current + message.text).slice(-2800));
          newReply = false;
        } else if (message.type === 'draft' && scenario === 'work') {
          setDraft({ id: message.id, fields: message.draft });
        } else if (message.type === 'close_review' && scenario === 'work') {
          setClosePreview({ id: message.id, entryId: message.entryId, outlet: message.outlet, product: message.product });
        } else if (message.type === 'draft_cancelled') {
          setClosePreview(current => current && message.ids.includes(current.id) ? null : current);
          setDraft(current => current && message.ids.includes(current.id) ? null : current);
        } else if (message.type === 'audio') {
          play(session, message.data, playing => { if (active.current === session) setReplying(playing); });
        } else if (message.type === 'interrupted') {
          stopPlayback(session);
          setReplying(false);
          newReply = true;
          newInput = true;
        } else if (message.type === 'turn_complete') {
          newReply = true;
          newInput = true;
        }
      };
    } catch {
      if (active.current !== session) return;
      dispose();
      setStatus('idle');
      setError('Could not start the microphone. Check browser permissions and try again.');
    }
  }

  function toggleMic() {
    const session = active.current;
    if (!session?.capture || session.draining) return;
    session.muted = !session.muted;
    if (session.muted) {
      session.stream?.getAudioTracks().forEach(track => { track.enabled = false; });
      session.draining = true;
      setSending(true);
      session.capture.port.postMessage('stop');
    } else {
      stopPlayback(session);
      setReplying(false);
      setSpeaking(false);
      session.capture.port.postMessage('start');
      session.stream?.getAudioTracks().forEach(track => { track.enabled = true; });
    }
    setMuted(session.muted);
  }

  const voiceStatus = status === 'connecting' ? 'Connecting to Gemini…'
    : sending ? 'Sending your last words…' : replying ? 'Gemini is replying…'
    : muted ? mode === 'tap' ? 'Mic off. Tap to talk.' : 'Mic muted'
    : speaking ? 'Speech detected…' : mode === 'tap' ? 'Mic on. Tap Done speaking when finished.' : 'Listening… pause after speaking.';

  return <section className={`${styles.panel} ${styles.voicePanel}`} aria-labelledby="live-heading">
    <div className={styles.voiceIntro}>
    <h2 id="live-heading"><span className={styles.voiceMark}><AudioLines size={24} /></span> Live decision agent</h2>
    <p>Ask what’s pending, dictate a new stockout, or bring up a replenishment to close.</p>
    </div>
    {scenario === 'demo' && <div className={styles.promptCard}>
      <p><strong>Try asking:</strong> “{decisionScenario.question}”</p>
      {!enabled && <details><summary>Show example recommendation</summary><p>{decisionScenario.example}</p></details>}
    </div>}
    {scenario === 'work' && <details className={styles.voicePrompts} open={!enabled ? true : undefined}>
      <summary>What can I say?</summary>
      <ul className={styles.log}>
        <li>“What’s pending at Nila Stores?”</li>
        <li>“Draft a stockout at Nila Stores for 24 lime sodas, due tomorrow.”</li>
        <li>“Open the Nila Stores lime soda stockout for closure.”</li>
      </ul>
    </details>}
    <div className={styles.voiceSession}>
    {enabled ? <>

      {offline && <p role="status" className={styles.muted}>Offline. Voice reconnects when you start a new session.</p>}
      <div className={`${styles.actions} ${styles.voiceControls}`}>
        {status === 'idle' ? <button className={`${styles.primary} ${styles.talkButton}`} disabled={offline} onClick={start}><Mic size={22} /> Start talking</button> : <>
          {status === 'listening' && <button className={mode === 'tap' ? styles.primary : undefined}
            disabled={sending} onClick={toggleMic}>{muted ? <Mic size={18} /> : <MicOff size={18} />}
            {mode === 'tap' ? muted ? 'Tap to talk' : 'Done speaking' : muted ? 'Unmute mic' : 'Mute mic'}</button>}
          <button onClick={() => { dispose(); setStatus('idle'); setMuted(false); }}><Square size={17} /> End session</button>
        </>}
      </div>
      {status === 'idle' && <details className={styles.voicePrompts}>
        <summary>Microphone settings</summary>
        <label>Mic mode
          <select value={mode} onChange={event => setPreferredMode(event.target.value === 'tap' ? 'tap' : 'hands-free')}>
            <option value="tap">Tap to talk</option><option value="hands-free">Hands-free</option>
          </select>
        </label>
      </details>}
      {status !== 'idle' && <p role="status">{voiceStatus}</p>}
      {draft && <div className={styles.audio}>
        <p><strong>Stockout draft ready</strong></p>
        <p>{[draft.fields.outlet, draft.fields.product].filter(Boolean).join(' · ') || 'Details need review'}</p>
        <button className={styles.primary} onClick={() => { dispose(); onReview(draft.fields, heard || interim); }}>Review stockout draft</button>
      </div>}
      {closePreview && <div className={styles.audio}>
        <p><strong>Replenishment ready to review</strong></p>
        <p>{closePreview.outlet} · {closePreview.product}</p>
        <button className={styles.primary} onClick={() => {
          dispose(); setStatus('idle'); setClosePreview(null); onCloseReview(closePreview.entryId);
        }}>Review closure</button>
      </div>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {scenario === 'work' && (offline || error) && <button onClick={() => { dispose(); onManual(heard || interim); }}>Enter stockout manually</button>}
      {(interim || heard) && <p><strong>You said</strong><br />{interim || heard}</p>}
      {insight && <p className={styles.audio}><strong>Gemini recommendation</strong><br />{insight}</p>}
      {evidence && <details>
        <summary>Sources available to Gemini</summary>
        <p>{evidence.queue ? `Queue snapshot · ${evidence.queue.today}` : 'Queue snapshot unavailable'}</p>
        {evidence.queue?.priorities.map(row => <p key={row.reference}>{row.reference} · {row.outlet} · {row.product} · {row.units} units · {row.followUpOn}</p>)}
        <p><strong>Prototype stockout playbook</strong></p>
        {evidence.playbook.map(row => <p key={row.reference}>{row.reference} · {row.rule}</p>)}
      </details>}
    </> : <>
      <div className={`${styles.actions} ${styles.voiceControls}`}>
        <button className={`${styles.primary} ${styles.talkButton}`} onClick={onRecord}><Mic size={22} /> Record a note</button>
        <button className={styles.localVoiceUnavailable} disabled aria-describedby="voice-cloud-required">
          <Mic size={22} /> Start talking
        </button>
      </div>
      <p id="voice-cloud-required" className={styles.muted}>Gemini Live needs the Google Cloud deployment. Use Record a note for local mic playback.</p>
    </>}
    </div>
  </section>;
}
