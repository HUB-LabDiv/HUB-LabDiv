/*!
 * Hub de Comunicação Científica Lab-Div V4.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 */

import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';
import { signHubSsoTicket } from '@/lib/auth/sso-ticket';
import {
  isAllowedStudioProxyAction,
  type HubThemeSyncPayload,
} from '@/lib/aurtistic-union-contracts';
import {
  collectUserHubOrganizations,
  resolveAurtisticServerBaseUrl,
} from '@/lib/aurtistic-base-url';

export const dynamic = 'force-dynamic';

function isBinaryOrMultipartContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('multipart/form-data')) return true;
  if (ct.includes('application/octet-stream')) return true;
  if (ct.startsWith('image/') || ct.startsWith('video/') || ct.startsWith('audio/')) return true;
  return false;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string[] }> }
) {
  try {
    const contentType = request.headers.get('content-type') || '';
    if (isBinaryOrMultipartContentType(contentType)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Uploads binários ou multipart/form-data são bloqueados no studio-proxy. Envie direto para Edge/Cloudinary.',
        },
        { status: 415 }
      );
    }

    const { action } = await context.params;
    const segments = Array.isArray(action) ? action.map((s) => String(s || '').trim()).filter(Boolean) : [];
    const actionKey = segments.join('.');
    if (!isAllowedStudioProxyAction(actionKey)) {
      return NextResponse.json(
        { ok: false, error: `Ação "${actionKey}" fora da allowlist do Studio Proxy.` },
        { status: 403 }
      );
    }

    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { ok: false, error: 'Usuário não autenticado no HUB.' },
        { status: 401 }
      );
    }

    const rawBody = await request.text().catch(() => '');
    let parsedBody: Record<string, unknown> = {};
    if (rawBody) {
      try {
        const json = JSON.parse(rawBody);
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          parsedBody = json as Record<string, unknown>;
        }
      } catch {
        return NextResponse.json({ ok: false, error: 'Payload JSON inválido.' }, { status: 400 });
      }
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

    const s2sSecret =
      process.env.HUB_SSO_SECRET || process.env.ADMIN_SECRET_KEY || 'hub-default-sso-secret';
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

    const rawHubTheme = parsedBody.hubTheme as HubThemeSyncPayload | undefined;
    const hubThemeHeader =
      rawHubTheme && typeof rawHubTheme === 'object'
        ? JSON.stringify({
            initiativeTheme: rawHubTheme.initiativeTheme || 'hub',
            colorMode: rawHubTheme.colorMode === 'light' ? 'light' : 'dark',
            ...(rawHubTheme.institution ? { institution: rawHubTheme.institution } : {}),
          })
        : '';

    const forwardBody: Record<string, unknown> = {
      ...parsedBody,
      ticket,
      email: resolvedEmail,
      hubUserId: user.id,
    };

    const payloadJson = JSON.stringify(forwardBody);
    const hmac = crypto.createHmac('sha256', s2sSecret).update(payloadJson).digest('hex');
    const aurtisticBase = resolveAurtisticServerBaseUrl(request);
    const targetPath = segments.map((seg) => encodeURIComponent(seg)).join('/');

    const upstreamRes = await fetch(`${aurtisticBase}/api/hub/studio/${targetPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${s2sSecret}`,
        'x-hub-signature': hmac,
        'x-hub-sso-ticket': ticket,
        ...(hubThemeHeader ? { 'x-hub-theme-sync': hubThemeHeader } : {}),
      },
      body: payloadJson,
      signal: AbortSignal.timeout(25000),
    });

    const data = await upstreamRes.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return NextResponse.json(
        {
          ok: false,
          error: `Resposta inválida do Servidor Aurtistic (${upstreamRes.status}).`,
        },
        { status: upstreamRes.status || 502 }
      );
    }

    return NextResponse.json(data, { status: upstreamRes.status });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Erro ao comunicar com o Studio Proxy do Aurtistic.',
      },
      { status: 500 }
    );
  }
}
