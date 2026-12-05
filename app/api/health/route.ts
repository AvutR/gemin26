import { NextRequest, NextResponse } from 'next/server';
import { checkFirestore, cloudEnabled, logFailure } from '../../../lib/field-server';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const checkStorage = request.nextUrl.searchParams.get('check') === 'storage';
  const headers = { 'Cache-Control': 'no-store' };
  if (!checkStorage) return NextResponse.json({ status: 'ok' }, { headers });
  const started = performance.now();
  try {
    await checkFirestore();
    return NextResponse.json({ status: 'ok', storage: cloudEnabled ? 'firestore' : 'local' }, { headers });
  } catch (error) {
    logFailure('storage.health_failed', started, error);
    return NextResponse.json({ status: 'unavailable', storage: 'firestore' }, { status: 503, headers });
  }
}
