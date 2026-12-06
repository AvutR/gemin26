'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AudioLines, ClipboardList, Download, Mic, Square } from 'lucide-react';
import {
  decisionScenario, emptyDraft, fields, followUpDate, followUps, matchesStockout, outlets, products, replenishmentScorecard, scenarios, submissionSchema, toDraft, visitSchema,
  type CloseAction, type Draft, type Entry, type Outcome, type Scenario, type Source, type Submission, type Visit,
} from '../lib/field';
import styles from './field-workspace.module.css';
import LiveVoice from './live-voice';
import StockoutImport from './stockout-import';

type Mode = 'manual' | 'voice';
type Attempt = { id: string; mode: Mode; started: number };
type Pair = { id: string; first: Mode; completed: number };
type Extraction = {
  draft: { transcript: string; outlet: Visit['outlet'] | null; product: Visit['product'] | null; units: number | null; followUp: Visit['followUp'] | null };
  extractionMs: number;
};

async function api<T>(body?: FormData | Submission | CloseAction): Promise<T> {
  const response = await fetch('/api/field', body ? {
    method: 'POST',
    headers: { 'x-routenote': '1', ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
    body: body instanceof FormData ? body : JSON.stringify(body),
  } : { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

const pendingKey = 'routenote.pending-stockout';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
function csvCell(value: string | number) {
  const text = String(value);
  const safe = typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}
function exportCsv(name: string, rows: string[]) {
  const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const opposite = (mode: Mode): Mode => mode === 'voice' ? 'manual' : 'voice';

export default function FieldWorkspace() {
  const [ready, setReady] = useState(false);
  const [recovered, setRecovered] = useState<Submission | null>(null);
  const [cloud, setCloud] = useState(false);
  const [shared, setShared] = useState(false);
  const [closing, setClosing] = useState<Entry | null>(null);
  const [outcomeDraft, setOutcomeDraft] = useState<{ transcript: string; fullyReplenished: boolean } | null>(null);
  const [workspace, setWorkspace] = useState<'demo' | 'work'>('demo');
  const [queueFilter, setQueueFilter] = useState<'open' | 'due' | 'closed'>('open');
  const [queueQuery, setQueueQuery] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [firstMode, setFirstMode] = useState<Mode>('manual');
  const [pair, setPair] = useState<Pair | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft });
  const [original, setOriginal] = useState<Draft | null>(null);
  const [transcript, setTranscript] = useState('');
  const [source, setSource] = useState<Source>('manual');
  const [extractionMs, setExtractionMs] = useState<number | null>(null);
  const [heard, setHeard] = useState(false);
  const [stage, setStage] = useState<'capture' | 'review'>('capture');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<File | null>(null);
  const [clipUrl, setClipUrl] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recordingLimit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<Submission | null>(null);
  const visitHeading = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let active = true;
    try {
      if (localStorage.getItem('routenote.voice-context') === 'work') setWorkspace('work');
      const stored = submissionSchema.safeParse(JSON.parse(localStorage.getItem(pendingKey) || 'null'));
      if (stored.success && !stored.data.scenario) setRecovered(stored.data);
    } catch {
      // The active form still supports retry when browser storage is unavailable.
    }
    api<{ cloudEnabled: boolean; sharedQueue: boolean; entries: Entry[] }>().then(result => {
      if (!active) return;
      setCloud(result.cloudEnabled);
      setShared(result.sharedQueue);
      setEntries(result.entries);
      setReady(true);
    }).catch(err => { if (active) setError(err.message); });
    return () => {
      active = false;
      if (recordingLimit.current) clearTimeout(recordingLimit.current);
      if (recorder.current) recorder.current.onstop = null;
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  useEffect(() => {
    if (closing) visitHeading.current?.focus();
  }, [closing]);

  useEffect(() => {
    if (!clip) return;
    const url = URL.createObjectURL(clip);
    setClipUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [clip]);

  const work = entries.filter(entry => !entry.scenario);
  const open = work.filter(entry => !entry.outcome).sort((a, b) => a.followUpOn.localeCompare(b.followUpOn));
  const closed = work.filter(entry => entry.outcome).sort((a, b) => (b.outcome?.savedAt ?? '').localeCompare(a.outcome?.savedAt ?? ''));
  const now = new Date().toISOString();
  const today = followUpDate(now, 'Today');
  const service = replenishmentScorecard(work, now);
  const due = open.filter(entry => entry.followUpOn <= today);
  const outstandingUnits = open.reduce((total, entry) => total + entry.visit.units, 0);
  const view = queueFilter === 'open' ? open : queueFilter === 'due' ? due : closed;
  const queue = view.filter(entry => matchesStockout(entry.visit, queueQuery));
  const demo = workspace === 'demo';
  const demoDue = decisionScenario.stockouts.filter(row => row.daysFromToday <= 0);
  const sampleQueue = queueFilter === 'closed' ? decisionScenario.closed : queueFilter === 'due' ? demoDue : decisionScenario.stockouts;
  const visibleSample = sampleQueue.filter(row => matchesStockout(row, queueQuery));

  function changeWorkspace(value: 'demo' | 'work') {
    if (workspace === value) return;
    setWorkspace(value);
    setQueueQuery('');
    setQueueFilter('open');
    try { localStorage.setItem('routenote.voice-context', value); }
    catch { /* The selected workspace is still available in this tab. */ }
  }

  const sampleUrl = scenario ? `/field/${scenario}.mp3` : '';
  const practiceMode = !cloud && Boolean(scenario);

  function begin(mode: Mode, activePair: Pair | null) {
    setPair(activePair);
    setAttempt({ id: crypto.randomUUID(), mode, started: performance.now() });
    setSource(mode === 'manual' ? 'manual' : 'fallback');
    setStage(mode === 'manual' ? 'review' : 'capture');
    setDraft({ ...emptyDraft });
    setOriginal(null);
    setTranscript('');
    setExtractionMs(null);
    setClip(null);
    setClipUrl('');
    setHeard(false);
    setError('');
    setNotice('');
    pendingSave.current = null;
  }

  function reviewLiveDraft(visit: Partial<Visit>, spoken: string) {
    if (attempt || closing || recovered) return;
    begin('voice', null);
    setScenario(null);
    const followUp = visit.followUp ? followUpDate(new Date().toISOString(), visit.followUp) : '';
    const fields = toDraft({ ...visit, followUp });
    setDraft(fields);
    setOriginal(fields);
    setTranscript(spoken);
    setSource('vertex');
    setStage('review');
    requestAnimationFrame(() => visitHeading.current?.focus());
  }

  function enterAfterVoice(spoken: string) {
    begin('manual', null);
    setScenario(null);
    setTranscript(spoken);
    requestAnimationFrame(() => visitHeading.current?.focus());
  }

  function beginPair() {
    begin(firstMode, { id: crypto.randomUUID(), first: firstMode, completed: 0 });
  }

  async function record() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone access requires HTTPS or localhost in a supported browser. You can upload an audio clip instead.');
      return;
    }
    setBusy(true);
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = input;
      const capture = new MediaRecorder(input);
      recorder.current = capture;
      const chunks: Blob[] = [];
      capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      capture.onstop = () => {
        if (recordingLimit.current) clearTimeout(recordingLimit.current);
        input.getTracks().forEach(track => track.stop());
        stream.current = null;
        recorder.current = null;
        setRecording(false);
        const mime = (capture.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0];
        const file = new File(chunks, 'visit-audio', { type: mime });
        if (file.size) setClip(file);
        else setError('No audio was captured. Try again or upload a clip.');
      };
      capture.onerror = () => {
        if (recordingLimit.current) clearTimeout(recordingLimit.current);
        input.getTracks().forEach(track => track.stop());
        setRecording(false);
        setError('The browser stopped recording. Try again or upload a clip.');
      };
      capture.start();
      setOutcomeDraft(null);
      setClip(null);
      setClipUrl('');
      setRecording(true);
      recordingLimit.current = setTimeout(() => { if (capture.state === 'recording') capture.stop(); }, 30_000);
    } catch {
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
      setError('Could not open the microphone. Check permissions or upload a clip.');
    } finally {
      setBusy(false);
    }
  }

  async function prepare() {
    setError('');
    if (practiceMode && scenario) {
      const sample = toDraft(scenarios[scenario].expected);
      setDraft(sample);
      setOriginal(sample);
      setSource('rehearsal');
      setStage('review');
      return;
    }
    if (!cloud || (!scenario && !clip)) return;
    setBusy(true);
    try {
      let input = clip;
      if (scenario) {
        const response = await fetch(sampleUrl);
        if (!response.ok) throw new Error('The sample audio could not be loaded.');
        input = new File([await response.blob()], `${scenario}.mp3`, { type: 'audio/mpeg' });
      }
      if (!input || input.size > 4 * 1024 * 1024) throw new Error('Choose an audio clip under 4 MB.');
      const form = new FormData();
      form.set('audio', input);
      if (scenario) form.set('scenario', scenario);
      const result = await api<Extraction>(form);
      const { outlet, product, units, followUp, transcript: text } = result.draft;
      const extracted = toDraft({ outlet: outlet ?? undefined, product: product ?? undefined, units: units ?? undefined, followUp: followUp ? scenario ? followUp : followUpDate(new Date().toISOString(), followUp) : undefined });
      setDraft(extracted);
      setOriginal(extracted);
      setTranscript(text);
      setExtractionMs(result.extractionMs);
      setSource('vertex');
      setStage('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice extraction failed.');
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!attempt || (scenario && !heard) || busy) return;
    const result = visitSchema.safeParse(draft);
    if (!result.success) {
      setError('Complete the four fields before saving.');
      return;
    }
    setError('');
    setBusy(true);
    const payload = pendingSave.current ?? {
      id: attempt.id, pair: pair?.id ?? null, scenario,
      source, visit: result.data, elapsedMs: Math.min(3_600_000, Math.round(performance.now() - attempt.started)),
      edits: original ? fields.filter(field => draft[field] !== original[field]).length : null, extractionMs,
    };
    pendingSave.current = payload;
    if (!payload.scenario) {
      try { localStorage.setItem(pendingKey, JSON.stringify(payload)); }
      catch { /* The in-memory retry remains available. */ }
    }
    try {
      const saved = await api<Entry>(payload);
      if (!payload.scenario) {
        clearPending(payload.id);
        changeWorkspace('work');
      }
      setEntries(current => [saved, ...current.filter(entry => entry.id !== saved.id)]);
      setNotice(`Saved ${saved.visit.outlet} · ${seconds(saved.elapsedMs)}${saved.correct === null ? '' : ` · ${saved.correct}/4 fields correct`}`);
      setAttempt(null);
      setPair(pair ? { ...pair, completed: pair.completed + 1 } : null);
      if (pair?.completed === 1) setFirstMode(opposite(pair.first));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  function clearPending(id: string) {
    try {
      const stored = JSON.parse(localStorage.getItem(pendingKey) || 'null');
      if (stored?.id === id) localStorage.removeItem(pendingKey);
    } catch {
      // Acknowledged saves should succeed even if browser storage is unavailable.
    }
  }

  async function retryRecovered() {
    if (!recovered || busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api<Entry>(recovered);
      clearPending(saved.id);
      setRecovered(null);
      changeWorkspace('work');
      setEntries(current => [saved, ...current.filter(entry => entry.id !== saved.id)]);
      setNotice(`Saved ${saved.visit.outlet}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retry the saved draft.');
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ cloudEnabled: boolean; sharedQueue: boolean; entries: Entry[] }>();
      setCloud(result.cloudEnabled);
      setShared(result.sharedQueue);
      setEntries(result.entries);
      setReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh.');
    } finally {
      setBusy(false);
    }
  }

  function beginClose(entry: Entry) {
    setClosing(entry);
    setClip(null);
    setClipUrl('');
    setOutcomeDraft(null);
    setError('');
    setNotice('');
  }

  async function reviewVoiceClosure(entryId: string) {
    setError('');
    setBusy(true);
    try {
      const fresh = await api<{ entries: Entry[] }>();
      setEntries(fresh.entries);
      const target = fresh.entries.find(entry => entry.id === entryId && !entry.scenario && !entry.outcome);
      if (!target) {
        setError('This stockout is no longer pending. Check the refreshed queue.');
        return;
      }
      beginClose(target);
    } catch {
      setError('Could not refresh the stockout. Try again from the queue.');
    } finally {
      setBusy(false);
    }
  }

  async function prepareOutcome() {
    if (!closing || !clip || busy) return;
    setBusy(true);
    setError('');
    setOutcomeDraft(null);
    try {
      if (clip.size > 4 * 1024 * 1024) throw new Error('Choose a clip under 4 MB.');
      const form = new FormData();
      form.set('audio', clip);
      form.set('entryId', closing.id);
      setOutcomeDraft(await api<{ transcript: string; fullyReplenished: boolean }>(form));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not interpret the update.');
    } finally {
      setBusy(false);
    }
  }

  async function closeStockout(source: CloseAction['source']) {
    if (!closing || busy) return;
    setBusy(true);
    setError('');
    try {
      const outcome = await api<Outcome>({ action: 'replenished', entryId: closing.id, source });
      setEntries(current => current.map(entry => entry.id === closing.id ? { ...entry, outcome } : entry));
      setNotice(`Replenishment confirmed for ${closing.visit.outlet}.`);
      setClosing(null);
      setClip(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm replenishment.');
    } finally {
      setBusy(false);
    }
  }

  function audioControls() {
    return <>
      <div className={styles.actions}>
        <button type="button" disabled={busy} onClick={recording ? () => recorder.current?.stop() : record}>
          {recording ? <Square size={17} /> : <Mic size={17} />}{recording ? 'Stop recording' : 'Record note'}
        </button>
        {!recording && <label className={styles.upload}>Upload audio
          <input type="file" accept="audio/webm,audio/mp4,audio/ogg,audio/wav,audio/mpeg,.m4a" disabled={busy} onChange={event => {
            const file = event.target.files?.[0];
            if (!file) return;
            setOutcomeDraft(null);
            setClip(file.type === '' && file.name.toLowerCase().endsWith('.m4a') ? new File([file], file.name, { type: 'audio/mp4' }) : file);
          }} />
        </label>}
      </div>
      {clip && clipUrl && <audio controls src={clipUrl} />}
    </>;
  }

  function downloadWork() {
    exportCsv(`routenote-stockouts-${queueFilter}.csv`, [
      'entry_id,outlet,product,units,follow_up,status,logged_at,replenished_at,confirmation_source',
      ...queue.map(entry => [
        entry.id, entry.visit.outlet, entry.visit.product, entry.visit.units, entry.followUpOn,
        entry.outcome ? 'Replenished' : 'Open', entry.savedAt, entry.outcome?.savedAt ?? '', entry.outcome?.source ?? '',
      ].map(csvCell).join(',')),
    ]);
  }

  return (
    <main className={styles.shell}>
      <header className={styles.top}>
        <div className={styles.brand}><span><AudioLines size={24} /></span>RouteNote</div>
        <div className={styles.status} data-connected={ready && cloud}>{ready ? cloud ? 'Voice enabled' : 'Local demo' : 'Starting session'}</div>
      </header>
      <div className={styles.content}>
        <div className={styles.heading}>
          <h1>Voice-powered route decisions</h1>
          <p>Ask what needs action, then log a shelf stockout or confirm replenishment.</p>
        </div>
        <nav className={styles.workspaces} aria-label="Route workspace">
          <button type="button" aria-pressed={demo} onClick={() => changeWorkspace('demo')}>Sample route</button>
          <button type="button" aria-pressed={!demo} onClick={() => changeWorkspace('work')}>My stockouts</button>
        </nav>
        {!attempt && !closing && !recovered && <div className={styles.voicePrimary}><LiveVoice key={workspace} scenario={workspace}
          enabled={ready && cloud} onReview={reviewLiveDraft} onManual={enterAfterVoice} onCloseReview={reviewVoiceClosure} onRecord={() => { setScenario(null); begin('voice', null); requestAnimationFrame(() => visitHeading.current?.focus()); }} /></div>}
        <div className={`${styles.columns} ${attempt || closing || recovered ? '' : styles.queueFirst}`}>
          <section className={styles.panel} aria-labelledby="visit-heading">
            <h2 id="visit-heading" ref={visitHeading} tabIndex={-1}>{closing ? 'Confirm replenishment' : attempt ? attempt.mode === 'manual' ? 'Manual entry' : 'Voice entry' : 'Add a stockout'}</h2>
            {notice && <p role="status" className={styles.success}>{notice}</p>}
            {error && <p role="alert" className={styles.error}>{error}</p>}
            {!ready && error && <button disabled={busy} onClick={refresh}>Retry connection</button>}
            {!attempt && closing && <>
              <p><strong>{closing.visit.outlet}</strong> · {closing.visit.product} · {closing.visit.units} units</p>
              <details>
                <summary>Record a delivery note</summary>
                <p>{cloud ? 'Record what arrived. Gemini can propose a confirmation when the note reports full delivery.'
                  : 'Record or play back the note locally, then confirm the delivery manually.'}</p>
                {audioControls()}
                <button disabled={!cloud || busy || recording || !clip} onClick={prepareOutcome}>Review voice update</button>
                {outcomeDraft && <div className={styles.audio}>
                  <p><strong>{outcomeDraft.fullyReplenished ? 'Full replenishment reported' : 'Keep this stockout open'}</strong></p>
                  <p>{outcomeDraft.transcript || 'No clear speech detected.'}</p>
                </div>}
              </details>
              <div className={styles.actions}>
                {outcomeDraft?.fullyReplenished ? <button className={styles.primary} disabled={busy || recording} onClick={() => closeStockout('vertex')}>Confirm replenishment</button>
                  : <button className={styles.primary} disabled={busy || recording} onClick={() => closeStockout('manual')}>Confirm all {closing.visit.units} units arrived</button>}
                <button disabled={busy || recording} onClick={() => { setClosing(null); setClip(null); setError(''); }}>Leave open</button>
              </div>
            </>}
            {!attempt && !closing && recovered && <>
              <p>Stockout awaiting sync for <strong>{recovered.visit.outlet}</strong> · {recovered.visit.product}.</p>
              <button className={styles.primary} disabled={!ready || busy} onClick={retryRecovered}>Retry pending stockout</button>
            </>}
            {!attempt && !closing && !recovered && <>
              {pair?.completed === 1 ? <>
                <p>Finish the other entry mode for the same audio clip.</p>
                <button className={styles.primary} onClick={() => begin(opposite(pair.first), pair)}>Start {opposite(pair.first)} entry</button>
              </> : <>
                <div className={styles.actions}>
                  <button disabled={!ready} onClick={() => { setScenario(null); begin('voice', null); }}><Mic size={18} /> Record or upload</button>
                  <button className={styles.primary} disabled={!ready} onClick={() => { setScenario(null); begin('manual', null); }}>Enter manually</button>
                </div>
                <details className={styles.practice} open={scenario ? true : undefined}>
                  <summary>Practice with a recording</summary>
                  <label>Practice clip
                    <select value={scenario ?? ''} onChange={event => { setScenario((event.target.value || null) as Scenario | null); setPair(null); setNotice(''); }}>
                      <option value="">Select an audio clip</option>
                      <option value="tanglish">{scenarios.tanglish.label}</option>
                      <option value="hinglish">{scenarios.hinglish.label}</option>
                    </select>
                  </label>
                {scenario ? <>
                  <p>Synthetic speech with added background noise. Complete both modes using the same clip.</p>
                  <label>Start with
                    <select value={firstMode} onChange={event => setFirstMode(event.target.value as Mode)}>
                      <option value="manual">Manual entry</option>
                      <option value="voice">Voice entry</option>
                    </select>
                  </label>
                  <button className={styles.primary} disabled={!ready} onClick={beginPair}>Try this clip</button>
                </> : null}
                </details>
              </>}
            </>}
            {attempt && <>
              {scenario && <div className={styles.audio}>
                <p>{scenarios[scenario].label} · Listen to the clip</p>
                <audio key={attempt.id} controls preload="metadata" src={sampleUrl} onEnded={() => setHeard(true)} />
              </div>}
              {stage === 'capture' && <>
                {!scenario && <>
                  <p>{cloud ? 'Record a note up to 30 seconds. Gemini processes it when you select Extract CRM draft.'
                    : 'Record up to 30 seconds or upload a clip for playback. Fill in the stockout manually to save it.'}</p>
                  {audioControls()}
                </>}
                <div className={styles.actions}>
                  <button className={styles.primary} disabled={busy || recording || (scenario ? !heard : !cloud || !clip)} onClick={prepare}>
                    {busy ? 'Extracting fields…' : practiceMode ? 'Load rehearsal draft' : 'Extract CRM draft'}
                  </button>
                  <button disabled={busy || recording || Boolean(scenario && !heard)} onClick={() => setStage('review')}>Fill in manually</button>
                </div>
              </>}
              {stage === 'review' && <>
                {transcript && <details><summary>Review transcript</summary><p>{transcript}</p></details>}
                {original && fields.some(field => !draft[field]) && <p className={styles.muted}>Fill in the blank fields Gemini could not confirm before saving.</p>}
                <form onSubmit={save}>
                  <fieldset disabled={busy || Boolean(pendingSave.current)}>
                    <label>Outlet{scenario
                      ? <select required value={draft.outlet} onChange={event => setDraft({ ...draft, outlet: event.target.value })}><option value="">Choose outlet</option>{outlets.map(value => <option key={value}>{value}</option>)}</select>
                      : <input required maxLength={120} list="known-outlets" value={draft.outlet} onChange={event => setDraft({ ...draft, outlet: event.target.value })} />}</label>
                    <label>Product out of stock{scenario
                      ? <select required value={draft.product} onChange={event => setDraft({ ...draft, product: event.target.value })}><option value="">Choose product</option>{products.map(value => <option key={value}>{value}</option>)}</select>
                      : <input required maxLength={120} list="known-products" value={draft.product} onChange={event => setDraft({ ...draft, product: event.target.value })} />}</label>
                    <datalist id="known-outlets">{[...new Set(work.map(entry => entry.visit.outlet))].map(value => <option key={value} value={value} />)}</datalist>
                    <datalist id="known-products">{[...new Set(work.map(entry => entry.visit.product))].map(value => <option key={value} value={value} />)}</datalist>
                    <label>Units to replenish<input required type="number" min="1" max="1000" step="1" inputMode="numeric" value={draft.units} onChange={event => setDraft({ ...draft, units: event.target.value })} /></label>
                    <div>
                      <label>Follow up{scenario
                        ? <select required value={draft.followUp} onChange={event => setDraft({ ...draft, followUp: event.target.value })}><option value="">Choose follow-up</option>{followUps.map(value => <option key={value}>{value}</option>)}</select>
                        : <input type="date" required value={draft.followUp} onChange={event => setDraft({ ...draft, followUp: event.target.value })} />}</label>
                      {!scenario && <div className={styles.dateShortcuts}>
                        {followUps.slice(0, 2).map(window => <button key={window} type="button" onClick={() => setDraft({ ...draft, followUp: followUpDate(new Date().toISOString(), window) })}>{window}</button>)}
                      </div>}
                    </div>
                  </fieldset>
                  <button className={styles.primary} disabled={busy || Boolean(scenario && !heard)} type="submit">
                    {busy ? 'Saving…' : pendingSave.current ? 'Retry save' : 'Save to CRM'}
                  </button>
                </form>
              </>}
              <button className={styles.cancel} disabled={busy || recording || Boolean(pendingSave.current)} onClick={() => { setAttempt(null); setPair(null); setError(''); }}>Discard entry</button>
            </>}
          </section>
          <aside className={styles.side}>
            <section className={styles.panel} aria-labelledby="log-heading">
              <div className={styles.panelHeader}><h2 id="log-heading"><ClipboardList size={20} /> Replenishment queue</h2>
                {!demo && <button aria-label="Export current queue as CSV" title="Export current queue as CSV" disabled={!queue.length} onClick={downloadWork}><Download size={18} /></button>}</div>
              <p className={styles.muted}>{demo ? `${decisionScenario.name} · Sample data` : shared ? 'Shared distributor queue' : 'Your queue on this browser'}</p>
              <div className={styles.stats}>
                <div><strong>{demo ? demoDue.length : due.length}</strong><span>Due or overdue</span></div>
                <div><strong>{demo ? decisionScenario.stockouts.reduce((sum, row) => sum + row.units, 0) : outstandingUnits}</strong><span>Units outstanding</span></div>
                <div><strong>{demo ? decisionScenario.closed.length : closed.length}</strong><span>Replenished</span></div>
              </div>
              {ready && <StockoutImport save={submission => api<Entry>(submission)}
                onSaved={entry => { setEntries(current => [entry, ...current.filter(row => row.id !== entry.id)]); changeWorkspace('work'); }} />}
              {!demo && work.length > 0 && <details className={styles.scorecard}>
                <summary>Replenishment performance</summary>
                <div className={styles.stats}>
                  <div><strong>{service.due ? `${Math.round(100 * service.onTime / service.due)}%` : '—'}</strong><span>On time · {service.onTime}/{service.due} due</span></div>
                  <div><strong>{service.medianTurnaroundMs === null ? '—' : service.medianTurnaroundMs < 3_600_000
                    ? `${Math.round(service.medianTurnaroundMs / 60_000)}m` : `${(service.medianTurnaroundMs / 3_600_000).toFixed(1)}h`}</strong><span>Median to replenish</span></div>
                </div>
                <p className={styles.muted}>Stockouts due in the 14 days through yesterday. Turnaround uses confirmed replenishments.</p>
              </details>}
              <label className={styles.queueSearch}>Find stockouts<input type="search" placeholder="Outlet or product" value={queueQuery} onChange={event => setQueueQuery(event.target.value)} /></label>
              <div className={`${styles.actions} ${styles.queueFilters}`}>
                <button aria-pressed={queueFilter === 'due'} onClick={() => setQueueFilter('due')}>Due ({demo ? demoDue.length : due.length})</button>
                <button aria-pressed={queueFilter === 'open'} onClick={() => setQueueFilter('open')}>Pending ({demo ? decisionScenario.stockouts.length : open.length})</button>
                <button aria-pressed={queueFilter === 'closed'} onClick={() => setQueueFilter('closed')}>Replenished ({demo ? decisionScenario.closed.length : closed.length})</button>
                {!demo && <button disabled={busy || recording} onClick={refresh}>Refresh</button>}
              </div>
              {demo ? <ul className={styles.log}>
                {!visibleSample.length && <li>No stockouts match your search.</li>}
                {visibleSample.map(row => <li key={row.reference} className={styles.queueRow}>
                  <strong>{row.outlet}</strong>
                  <span>{row.product} · {row.units} units</span>
                  <span className={`${styles.queueBadge} ${row.timing === 'Overdue' ? styles.overdue : ''}`}>{row.timing}</span>
                </li>)}
              </ul> : <>
              {!queue.length && <p className={styles.muted}>{queueQuery.trim() && view.length
                ? 'No stockouts match your search.'
                : queueFilter === 'open' ? 'No open stockouts. Add one manually or import an Excel sheet.' : queueFilter === 'due' ? 'No stockouts are due.' : 'No confirmed replenishments yet.'}</p>}
              <ul className={styles.log}>{queue.map(entry => <li key={entry.id} className={styles.workQueueRow}>
                <strong>{entry.visit.outlet}</strong>
                <span>{entry.visit.product} · {entry.visit.units} units</span>
                <span className={`${styles.queueBadge} ${!entry.outcome && entry.followUpOn < today ? styles.overdue : ''}`}>{entry.outcome ? 'Replenished' : entry.followUpOn < today ? 'Overdue' : 'Pending'}</span>
                <span>{entry.outcome ? `Confirmed ${followUpDate(entry.outcome.savedAt, 'Today')}`
                  : `${entry.followUpOn < today ? 'Overdue' : entry.followUpOn === today ? 'Due today' : 'Follow up'} · ${entry.followUpOn}`}</span>
                {!entry.outcome && <button className={styles.queueAction} disabled={busy || recording || Boolean(attempt || closing)} onClick={() => beginClose(entry)}>Log replenishment</button>}
              </li>)}</ul>
              </>}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
