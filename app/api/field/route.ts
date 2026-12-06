import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { closeSchema, demoVoiceContext, followUpDate, scenarioSchema, score, submissionSchema, voiceQueueContext, voiceStockoutLookup } from '../../../lib/field';
import { cloudEnabled, extractAudio, extractOutcome, getWorkEntry, listEntries, logFailure, logOperation, saveEntry, saveOutcome, sharedQueue } from '../../../lib/field-server';

export const runtime = 'nodejs';
const sessionCookie = 'routenote_session';
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const supportedAudio = new Set(['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg']);
const maxAudio = 4 * 1024 * 1024;

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}
function session(req: NextRequest) {
  const cookie = req.cookies.get(sessionCookie)?.value;
  return cookie && uuid.test(cookie) ? cookie : null;
}

export async function GET(req: NextRequest) {
  const started = performance.now();
  const existing = session(req);
  const id = existing || randomUUID();
  try {
    const query = req.nextUrl.searchParams;
    const voiceView = query.get('view') === 'voice';
    if (voiceView && !existing) return json({ error: 'A RouteNote session is required.' }, 403);
    if (voiceView && req.nextUrl.searchParams.get('scenario') === 'demo') {
      return json(demoVoiceContext(new Date().toISOString()));
    }
    const entries = existing || sharedQueue ? await listEntries(id) : [];
    const outlet = query.get('outlet')?.trim();
    const product = query.get('product')?.trim();
    if (voiceView && outlet) {
      if (outlet.length > 120 || (product && product.length > 120)) return json({ error: 'Invalid lookup.' }, 400);
      return json(voiceStockoutLookup(entries, outlet, product));
    }
    const response = json(voiceView
      ? voiceQueueContext(entries, new Date().toISOString())
      : { cloudEnabled, sharedQueue, entries });
    if (!existing) response.cookies.set(sessionCookie, id, {
      httpOnly: true, sameSite: 'strict', secure: Boolean(process.env.K_SERVICE), path: '/', maxAge: 30 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    logFailure('stockout.list_failed', started, error);
    return json({ error: 'Could not load the visit log. Please retry.' }, 503);
  }
}

async function readPayload(req: NextRequest, limit: number) {
  if (!req.body || Number(req.headers.get('content-length')) > limit) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(new Uint8Array(value));
  }
  return new Response(new Blob(chunks), { headers: { 'Content-Type': req.headers.get('content-type') || '' } });
}

export async function POST(req: NextRequest) {
  const id = session(req);
  if (!id || req.headers.get('x-routenote') !== '1') return json({ error: 'Refresh RouteNote to start a session.' }, 403);
  const type = req.headers.get('content-type') || '';
  if (type.startsWith('multipart/form-data')) {
    if (!cloudEnabled) return json({ error: 'Cloud voice extraction is available on the GCP deployment.' }, 503);
    let form: FormData;
    try {
      const payload = await readPayload(req, maxAudio + 16_384);
      if (!payload) return json({ error: 'Use an audio clip under 4 MB.' }, 413);
      form = await payload.formData();
    }
    catch { return json({ error: 'The audio upload could not be read.' }, 400); }
    const audio = form.get('audio');
    const mime = audio instanceof File ? audio.type.split(';')[0] : '';
    if (!(audio instanceof File) || !audio.size || audio.size > maxAudio || !supportedAudio.has(mime)) {
      return json({ error: 'Use WebM, MP4, Ogg, WAV or MP3 audio under 4 MB.' }, 400);
    }
    const started = performance.now();
    try {
      const target = form.get('entryId');
      if (target !== null) {
        if (typeof target !== 'string' || !uuid.test(target)) return json({ error: 'Invalid stockout.' }, 400);
        const entry = await getWorkEntry(id, target);
        if (!entry) return json({ error: 'Stockout not found.' }, 404);
        return json(await extractOutcome(audio, mime, entry.entry));
      }
      const fixture = scenarioSchema.safeParse(form.get('scenario')).success;
      return json({ draft: await extractAudio(audio, mime, fixture), extractionMs: Math.round(performance.now() - started) });
    } catch (error) {
      logFailure('voice.extraction_failed', started, error);
      return json({ error: 'Voice extraction failed. Retry the audio or fill in the visit manually.' }, 502);
    }
  }
  if (!type.startsWith('application/json')) return json({ error: 'Invalid visit payload.' }, 400);
  const payload = await readPayload(req, 8192).then(body => body?.json()).catch(() => null);
  const close = closeSchema.safeParse(payload);
  const started = performance.now();
  if (close.success) {
    try {
      const target = await getWorkEntry(id, close.data.entryId);
      if (!target) return json({ error: 'Stockout not found.' }, 404);
      const outcome = await saveOutcome(target.scope, { ...close.data, id: close.data.entryId, savedAt: new Date().toISOString() });
      logOperation('replenishment.saved', started, { source: outcome.source });
      return json(outcome);
    } catch (error) {
      logFailure('replenishment.save_failed', started, error);
      return json({ error: 'Could not confirm replenishment. Retry the same stockout.' }, 503);
    }
  }
  const parsed = submissionSchema.safeParse(payload);
  if (!parsed.success) return json({ error: 'Check the outlet, product, quantity and follow-up.' }, 400);
  try {
    const visit = parsed.data;
    const savedAt = new Date().toISOString();
    const followUpOn = followUpDate(savedAt, visit.visit.followUp);
    const saved = await saveEntry(id, { ...visit, savedAt, followUpOn, correct: score(visit.visit, visit.scenario) });
    logOperation('stockout.saved', started, { source: saved.source, scenario: saved.scenario ?? undefined });
    return json(saved, 201);
  } catch (error) {
    logFailure('stockout.save_failed', started, error);
    return json({ error: 'The visit could not be saved. Retry to keep the same entry.' }, 503);
  }
}
