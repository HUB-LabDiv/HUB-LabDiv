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
import type { HubVaultBrowseRequest, HubVaultBrowseResponse } from '@/lib/aurtistic-union-contracts';

import {
  collectUserHubOrganizations,
  resolveAurtisticServerBaseUrl,
} from '@/lib/aurtistic-base-url';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json<HubVaultBrowseResponse>(
        { ok: false, scopes: [], breadcrumbs: [], folders: [], files: [], error: 'Usuário não autenticado no HUB.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as HubVaultBrowseRequest & {
      hubTheme?: unknown;
    };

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

    // PIN trafega exclusivamente no body POST (nunca em query string)
    const forwardBody: Record<string, unknown> = {
      scope: body.scope === 'org' ? 'org' : 'personal',
      ...(body.orgSlug ? { orgSlug: body.orgSlug } : {}),
      relPath: typeof body.relPath === 'string' ? body.relPath : '',
      ...(typeof body.pin === 'string' && body.pin ? { pin: body.pin } : {}),
      ...(typeof body.pinUnlockToken === 'string' && body.pinUnlockToken ? { pinUnlockToken: body.pinUnlockToken } : {}),
      ...(body.filterMimeGroup ? { filterMimeGroup: body.filterMimeGroup } : {}),
      ...(body.hubTheme ? { hubTheme: body.hubTheme } : {}),
      ticket,
      email: resolvedEmail,
      hubUserId: user.id,
    };

    const payloadJson = JSON.stringify(forwardBody);
    const hmac = crypto.createHmac('sha256', s2sSecret).update(payloadJson).digest('hex');
    const aurtisticBase = resolveAurtisticServerBaseUrl(request);

    const upstreamRes = await fetch(`${aurtisticBase}/api/hub/vault-browse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${s2sSecret}`,
        'x-hub-signature': hmac,
        'x-hub-sso-ticket': ticket,
      },
      body: payloadJson,
      signal: AbortSignal.timeout(15000),
    });

    const data = (await upstreamRes.json().catch(() => null)) as HubVaultBrowseResponse | null;
    if (!data) {
      return NextResponse.json<HubVaultBrowseResponse>(
        { ok: false, scopes: [], breadcrumbs: [], folders: [], files: [], error: 'Resposta inválida do Servidor Aurtistic.' },
        { status: upstreamRes.status || 502 }
      );
    }

    return NextResponse.json<HubVaultBrowseResponse>(data, { status: upstreamRes.status });
  } catch (err: unknown) {
    return NextResponse.json<HubVaultBrowseResponse>(
      {
        ok: false,
        scopes: [],
        breadcrumbs: [],
        folders: [],
        files: [],
        error: err instanceof Error ? err.message : 'Erro ao consultar cofre no Servidor Aurtistic.',
      },
      { status: 500 }
    );
  }
}
