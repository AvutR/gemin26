import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { followUpDate, score, submissionSchema } from '../../../lib/field';
import { cloudEnabled, extractAudio, listEntries, saveEntry } from '../../../lib/field-server';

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
  const existing = session(req);
  const id = existing || randomUUID();
  try {
    const response = json({ cloudEnabled, entries: existing ? await listEntries(id) : [] });
    if (!existing) response.cookies.set(sessionCookie, id, {
      httpOnly: true, sameSite: 'strict', secure: Boolean(process.env.K_SERVICE), path: '/', maxAge: 30 * 24 * 60 * 60,
    });
    return response;
  } catch {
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
    try {
      const started = performance.now();
      return json({ draft: await extractAudio(audio, mime), extractionMs: Math.round(performance.now() - started) });
    } catch (error) {
      console.error('Field voice extraction failed', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Voice extraction failed. Retry the audio or fill in the visit manually.' }, 502);
    }
  }
  if (!type.startsWith('application/json')) return json({ error: 'Invalid visit payload.' }, 400);
  const payload = await readPayload(req, 8192).then(body => body?.json()).catch(() => null);
  const parsed = submissionSchema.safeParse(payload);
  if (!parsed.success) return json({ error: 'Check the outlet, product, quantity and follow-up.' }, 400);
  try {
    const visit = parsed.data;
    const savedAt = new Date().toISOString();
    const followUpOn = followUpDate(savedAt, visit.visit.followUp);
    return json(await saveEntry(id, { ...visit, savedAt, followUpOn, correct: score(visit.visit, visit.scenario) }), 201);
  } catch {
    return json({ error: 'The visit could not be saved. Retry to keep the same entry.' }, 503);
  }
}
