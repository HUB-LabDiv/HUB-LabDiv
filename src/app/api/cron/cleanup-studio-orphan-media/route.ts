/*!
 * Hub de Comunicação Científica Lab-Div V3.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 * Licença Pública Geral Affero GNU (AGPLv3)
 */
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { createAdminSupabase } from '@/lib/supabase/admin';
import { deleteFromFirestick } from '@/lib/firestick-storage';

export const dynamic = 'force-dynamic';

const MAX_AGE_DAYS = 14;
const STUDIO_PENDING_TAG = 'studio_draft_pending';

export async function GET(request: Request) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get('authorization');

    if (!cronSecret) {
      return NextResponse.json({ error: 'CRON_SECRET não configurado no servidor.' }, { status: 503 });
    }
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      return NextResponse.json(
        { error: 'Credenciais Cloudinary ausentes para limpeza.' },
        { status: 503 }
      );
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });

    const adminDb = createAdminSupabase();
    const cutoffMs = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

    // 1. Coleta todas as referências ativas em `submissions` e `shared_drafts`
    const referencedBlobTexts: string[] = [];
    const { data: subs } = await adminDb.from('submissions').select('media_url, thumbnail_url');
    if (subs) {
      for (const s of subs) {
        if (s.media_url) referencedBlobTexts.push(s.media_url);
        if (s.thumbnail_url) referencedBlobTexts.push(s.thumbnail_url);
      }
    }
    const { data: drafts } = await adminDb.from('shared_drafts').select('media_url');
    if (drafts) {
      for (const d of drafts) {
        if (d.media_url) referencedBlobTexts.push(d.media_url);
      }
    }
    const joinedRefs = referencedBlobTexts.join('\n');

    // 2. Busca ativos marcados com `studio_draft_pending` em image/video/raw
    const candidates: Array<{
      public_id: string;
      secure_url: string;
      resource_type: string;
      created_at: string;
    }> = [];

    for (const resourceType of ['image', 'video', 'raw'] as const) {
      let nextCursor: string | undefined;
      for (let page = 0; page < 3; page++) {
        const res = (await cloudinary.api
          .resources_by_tag(STUDIO_PENDING_TAG, {
            resource_type: resourceType,
            max_results: 200,
            next_cursor: nextCursor,
          })
          .catch(() => null)) as {
          resources?: Array<{
            public_id: string;
            secure_url?: string;
            url?: string;
            resource_type?: string;
            created_at: string;
          }>;
          next_cursor?: string;
        } | null;

        if (!res?.resources?.length) break;
        for (const item of res.resources) {
          candidates.push({
            public_id: item.public_id,
            secure_url: item.secure_url || item.url || '',
            resource_type: item.resource_type || resourceType,
            created_at: item.created_at,
          });
        }
        nextCursor = res.next_cursor;
        if (!nextCursor) break;
      }
    }

    const deletedPublicIds: string[] = [];
    const skippedReferenced: string[] = [];

    for (const asset of candidates) {
      const createdAtMs = new Date(asset.created_at).getTime();
      if (!Number.isFinite(createdAtMs) || createdAtMs > cutoffMs) {
        continue;
      }

      const isReferenced =
        (asset.secure_url && joinedRefs.includes(asset.secure_url)) ||
        (asset.public_id && joinedRefs.includes(asset.public_id));

      if (isReferenced) {
        skippedReferenced.push(asset.public_id);
        continue;
      }

      try {
        await cloudinary.uploader.destroy(asset.public_id, {
          resource_type: asset.resource_type as 'image' | 'video' | 'raw',
        });
        deletedPublicIds.push(asset.public_id);

        if (asset.secure_url) {
          const { data: mirrorRow } = await adminDb
            .from('media_storage_mirrors')
            .select('id, backup_url, firestick_filename')
            .eq('primary_url', asset.secure_url)
            .maybeSingle();

          if (mirrorRow) {
            if (mirrorRow.firestick_filename || mirrorRow.backup_url) {
              await deleteFromFirestick(
                mirrorRow.firestick_filename || mirrorRow.backup_url
              ).catch(() => {});
            }
            await adminDb.from('media_storage_mirrors').delete().eq('id', mirrorRow.id);
          }
        }
      } catch {
        // Continua limpeza dos demais ativos
      }
    }

    let edgeCleanup: { ok: boolean; status?: number; error?: string; [key: string]: unknown } = {
      ok: false,
      error: 'not_attempted',
    };
    try {
      const aurtisticBase = (
        process.env.AURTISTIC_URL ||
        process.env.NEXT_PUBLIC_AURTISTIC_URL ||
        (process.env.NODE_ENV === 'development'
          ? 'http://localhost:3000'
          : 'https://aurtistic.vercel.app')
      ).replace(/\/+$/, '');
      const s2sSecret =
        process.env.HUB_SSO_SECRET || process.env.ADMIN_SECRET_KEY || 'hub-default-sso-secret';
      const cleanupPayload = JSON.stringify({ maxAgeDays: MAX_AGE_DAYS });
      const hmac = crypto.createHmac('sha256', s2sSecret).update(cleanupPayload).digest('hex');

      const edgeRes = await fetch(`${aurtisticBase}/api/hub/cc-cleanup-expired`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s2sSecret}`,
          'x-hub-signature': hmac,
        },
        body: cleanupPayload,
        signal: AbortSignal.timeout(5000),
      });
      const edgeJson = (await edgeRes.json().catch(() => null)) as Record<string, unknown> | null;
      edgeCleanup = {
        ...(edgeJson || {}),
        ok: edgeRes.ok && Boolean(edgeJson?.ok ?? true),
        status: edgeRes.status,
      };
    } catch (edgeErr: unknown) {
      edgeCleanup = {
        ok: false,
        error: edgeErr instanceof Error ? edgeErr.message : 'edge_cleanup_failed',
      };
    }

    return NextResponse.json({
      success: true,
      scannedCount: candidates.length,
      deletedCount: deletedPublicIds.length,
      skippedReferencedCount: skippedReferenced.length,
      deletedPublicIds,
      edgeCleanup,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Erro interno na limpeza de mídias órfãs.',
      },
      { status: 500 }
    );
  }
}
