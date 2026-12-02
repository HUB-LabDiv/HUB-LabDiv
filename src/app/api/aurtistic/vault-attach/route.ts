/*!
 * Hub de Comunicação Científica Lab-Div V3.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 *
 * Este programa é distribuído na esperança de que seja útil, mas SEM
 * QUALQUER GARANTIA; sem mesmo a garantia implícita de COMERCIALIZAÇÃO
 * ou ADEQUAÇÃO A UM DETERMINADO FIM.
 */

import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';
import { signHubSsoTicket } from '@/lib/auth/sso-ticket';
import type { HubVaultAttachRequest, HubVaultAttachResponse } from '@/lib/aurtistic-union-contracts';

import {
  collectUserHubOrganizations,
  resolveAurtisticServerBaseUrl,
} from '@/lib/aurtistic-base-url';

export const dynamic = 'force-dynamic';

function attachError(status: number, error: string) {
  return NextResponse.json<HubVaultAttachResponse>(
    {
      ok: false,
      storageKind: 'edge_permanent',
      status: 'draft_staged',
      url: '',
      previewUrl: '',
      mimeType: 'application/octet-stream',
      fileName: '',
      sizeBytes: 0,
      detectedBlockType: 'file_viewer',
      error,
    },
    { status }
  );
}

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return attachError(401, 'Usuário não autenticado no HUB.');
    }

    const body = (await request.json().catch(() => ({}))) as HubVaultAttachRequest & {
      hubTheme?: unknown;
    };

    if (!body.relPath || !String(body.relPath).trim()) {
      return attachError(400, 'relPath obrigatório para anexar arquivo.');
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('email, username, full_name, avatar_url, role, is_labdiv, member_initiatives')
      .eq('id', user.id)
      .maybeSingle();

    const organizations = collectUserHubOrganizations(profile);
    const effectiveRole = profile?.role || 'user';

    const resolvedEmail = profile?.email || user.email || '';
    const rawUsername =
      profile?.username?.trim() ||
      profile?.full_name?.split(' ')[0] ||
      resolvedEmail.split('@')[0] ||
      'membro';

    const s2sSecret = process.env.HUB_SSO_SECRET || process.env.ADMIN_SECRET_KEY || 'hub-default-sso-secret';
    const ticket = signHubSsoTicket(
      {
        hubUserId: user.id,
        email: resolvedEmail,
        username: rawUsername,
        fullName: profile?.full_name || rawUsername,
        avatarUrl: profile?.avatar_url || null,
        isLabdiv: Boolean(profile?.is_labdiv || organizations.includes('labdiv')),
        organizations,
        role: effectiveRole,
      },
      s2sSecret,
      300
    );

    const forwardBody: Record<string, unknown> = {
      scope: body.scope === 'org' ? 'org' : 'personal',
      ...(body.orgSlug ? { orgSlug: body.orgSlug } : {}),
      relPath: String(body.relPath),
      ...(typeof body.pinUnlockToken === 'string' && body.pinUnlockToken ? { pinUnlockToken: body.pinUnlockToken } : {}),
      ...(body.hubTheme ? { hubTheme: body.hubTheme } : {}),
      ticket,
      email: resolvedEmail,
      hubUserId: user.id,
    };

    const payloadJson = JSON.stringify(forwardBody);
    const hmac = crypto.createHmac('sha256', s2sSecret).update(payloadJson).digest('hex');
    const aurtisticBase = resolveAurtisticServerBaseUrl(request);

    const upstreamRes = await fetch(`${aurtisticBase}/api/hub/vault-attach`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${s2sSecret}`,
        'x-hub-signature': hmac,
        'x-hub-sso-ticket': ticket,
      },
      body: payloadJson,
      signal: AbortSignal.timeout(30000),
    });

    const data = (await upstreamRes.json().catch(() => null)) as HubVaultAttachResponse | null;
    if (!data) {
      return attachError(upstreamRes.status || 502, 'Resposta inválida ao anexar arquivo do Servidor Aurtistic.');
    }

    // Fallback inteligente: se Aurtistic não possuía credenciais Cloudinary (e arquivo <= 20 MB),
    // promove direto do stream Edge para o Cloudinary oficial do HUB LabDiv
    if (
      upstreamRes.ok &&
      data.ok &&
      data.storageKind === 'edge_permanent' &&
      data.url &&
      data.sizeBytes > 0 &&
      data.sizeBytes <= 20 * 1024 * 1024 &&
      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
    ) {
      try {
        const edgeFileRes = await fetch(data.url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
        if (edgeFileRes && edgeFileRes.ok) {
          const arrBuf = await edgeFileRes.arrayBuffer();
          const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
          const apiKey = process.env.CLOUDINARY_API_KEY;
          const apiSecret = process.env.CLOUDINARY_API_SECRET;
          const folder = 'assets/submissions';
          const tags = 'studio_draft_pending';
          const timestamp = Math.round(Date.now() / 1000);
          const toSign = `folder=${folder}&tags=${tags}&timestamp=${timestamp}${apiSecret}`;
          const signature = crypto.createHash('sha1').update(toSign).digest('hex');

          const form = new FormData();
          form.append(
            'file',
            new Blob([new Uint8Array(arrBuf)], { type: data.mimeType || 'application/octet-stream' }),
            data.fileName || 'arquivo'
          );
          form.append('api_key', apiKey);
          form.append('timestamp', String(timestamp));
          form.append('signature', signature);
          form.append('folder', folder);
          form.append('tags', tags);

          const cldRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(25000),
          }).catch(() => null);

          if (cldRes && cldRes.ok) {
            const cldJson = (await cldRes.json().catch(() => null)) as {
              secure_url?: string;
              resource_type?: string;
            } | null;
            if (cldJson?.secure_url) {
              const posterUrl =
                cldJson.resource_type === 'video'
                  ? cldJson.secure_url.replace('/video/upload/', '/video/upload/so_1/').replace(/\.[^.]+$/, '.jpg')
                  : data.posterUrl || null;
              return NextResponse.json<HubVaultAttachResponse>(
                {
                  ...data,
                  storageKind: 'cloudinary',
                  url: cldJson.secure_url,
                  previewUrl: cldJson.secure_url,
                  ...(posterUrl ? { posterUrl } : {}),
                },
                { status: 200 }
              );
            }
          }
        }
      } catch {
        // Mantém fallback streamUrl caso o upload para Cloudinary falhe temporariamente
      }
    }

    return NextResponse.json<HubVaultAttachResponse>(data, { status: upstreamRes.status });
  } catch (err: unknown) {
    return attachError(500, err instanceof Error ? err.message : 'Erro ao anexar arquivo do Servidor Aurtistic.');
  }
}
