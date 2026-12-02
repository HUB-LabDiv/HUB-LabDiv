// Este programa é um software livre (Licença AGPLv3)
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { createAdminSupabase } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function verifyHubS2SSignature(request: Request, rawBody: string): boolean {
  const sig = request.headers.get('x-hub-sso-signature');
  const ts = request.headers.get('x-hub-sso-timestamp');
  const secret = process.env.HUB_SSO_SECRET || process.env.ADMIN_SECRET_KEY;
  if (!sig || !ts || !secret) return false;

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(ageSec) || ageSec > 300) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text().catch(() => '');

  if (!verifyHubS2SSignature(request, rawBody)) {
    return NextResponse.json({ ok: false, error: 'Assinatura S2S inválida ou expirada.' }, { status: 401 });
  }

  try {
    const body = (rawBody ? JSON.parse(rawBody) : {}) as Record<string, unknown>;
    const action = body.action === 'register_mirror' ? 'register_mirror' : 'sign';

    if (action === 'sign') {
      const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;

      if (!cloudName || !apiKey || !apiSecret) {
        return NextResponse.json(
          { ok: false, error: 'Credenciais Cloudinary não configuradas no HUB.' },
          { status: 503 }
        );
      }

      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true,
      });

      const folder = String(body.folder || 'assets/submissions');
      const tags = String(body.tags || 'studio_draft_pending');
      const timestamp = Number(body.timestamp) || Math.round(Date.now() / 1000);

      const paramsToSign = {
        folder,
        tags,
        timestamp,
      };

      const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

      return NextResponse.json({
        ok: true,
        cloudName,
        apiKey,
        signature,
        timestamp,
        folder,
        tags,
      });
    }

    // action === 'register_mirror'
    const primaryUrl = String(body.primaryUrl || '').trim();
    if (!primaryUrl) {
      return NextResponse.json({ ok: false, error: 'primaryUrl obrigatório.' }, { status: 400 });
    }

    const primaryProvider =
      body.primaryProvider === 'firestick' || body.primaryProvider === 'supabase'
        ? body.primaryProvider
        : 'cloudinary';
    const backupUrl =
      typeof body.backupUrl === 'string' && body.backupUrl.trim() ? body.backupUrl.trim() : null;
    const firestickFilename =
      typeof body.firestickFilename === 'string' && body.firestickFilename.trim()
        ? body.firestickFilename.trim()
        : null;
    const mimeType =
      typeof body.mimeType === 'string' && body.mimeType.trim() ? body.mimeType.trim() : null;
    const sizeBytes =
      typeof body.sizeBytes === 'number' && Number.isFinite(body.sizeBytes)
        ? Math.max(0, Math.round(body.sizeBytes))
        : null;
    const mirrorStatus = backupUrl
      ? 'synced'
      : primaryProvider === 'firestick'
        ? 'primary_only'
        : 'pending';

    const adminDb = createAdminSupabase();
    let uploadedBy: string | null = null;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const aurtisticUserId =
      typeof body.aurtisticUserId === 'string' ? body.aurtisticUserId.trim() : '';

    if (email) {
      const { data: prof } = await adminDb
        .from('profiles')
        .select('id')
        .ilike('email', email)
        .maybeSingle();
      if (prof?.id) uploadedBy = prof.id;
    }
    if (!uploadedBy && aurtisticUserId) {
      const { data: profById } = await adminDb
        .from('profiles')
        .select('id')
        .eq('id', aurtisticUserId)
        .maybeSingle();
      if (profById?.id) uploadedBy = profById.id;
    }

    const { error: upsertErr } = await adminDb.from('media_storage_mirrors').upsert(
      {
        primary_url: primaryUrl,
        primary_provider: primaryProvider,
        backup_url: backupUrl,
        firestick_filename: firestickFilename,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        mirror_status: mirrorStatus,
        uploaded_by: uploadedBy,
      },
      { onConflict: 'primary_url' }
    );

    if (upsertErr) {
      return NextResponse.json({ ok: false, error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      mirrorStatus,
      uploadedBy,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro no espelhamento de mídia.' },
      { status: 500 }
    );
  }
}
