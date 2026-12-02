/*!
 * Hub de Comunicação Científica Lab-Div V4.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 */

import React from 'react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { ArrowLeft, LogIn, Sparkles } from 'lucide-react';
import { createServerSupabase } from '@/lib/supabase/server';
import { sanitizeReturnToPath } from '@/lib/safe-redirect';
import {
  HUB_ORGANIZATION_LABELS,
  collectUserHubOrganizations,
  normalizeHubOrganizationSlug,
} from '@/lib/aurtistic-base-url';
import { StudioHubClient, type StudioHubOrgOption } from './StudioHubClient';

export const dynamic = 'force-dynamic';

export default async function StudioHubPage({
  searchParams,
}: {
  searchParams: Promise<{ org?: string; scope?: string; returnTo?: string }>;
}) {
  const params = await searchParams;
  const headerList = await headers();
  const refererHeader = headerList.get('referer') || '';
  const hostHeader = (headerList.get('x-forwarded-host') || headerList.get('host') || '').toLowerCase();

  let refererFallback = '/';
  if (!params.returnTo && refererHeader && hostHeader) {
    try {
      const refUrl = new URL(refererHeader);
      if (refUrl.host.toLowerCase() === hostHeader) {
        const candidate = `${refUrl.pathname}${refUrl.search}`;
        if (
          !candidate.startsWith('/studio') &&
          !candidate.startsWith('/login') &&
          !candidate.startsWith('/auth')
        ) {
          refererFallback = candidate;
        }
      }
    } catch {
      // Ignora referer malformado
    }
  }

  const safeReturnTo = sanitizeReturnToPath(params.returnTo || refererFallback, '/');

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-app text-fg">
        <div className="max-w-md w-full rounded-2xl border border-border-subtle bg-surface p-6 text-center space-y-4 shadow-lg">
          <div className="w-12 h-12 rounded-2xl bg-elevated border border-border-subtle mx-auto flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-[var(--accent-primary-text)]" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-black">Studio HUB LabDiv</h1>
            <p className="text-xs text-fg-secondary">
              Entre com sua conta do HUB para acessar seu Studio Pessoal ou os projetos das suas equipes.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-2">
            <Link
              href={safeReturnTo}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border-subtle bg-elevated text-xs font-bold text-fg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao HUB</span>
            </Link>
            <Link
              href={`/login?next=${encodeURIComponent('/studio')}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent-primary text-on-accent-primary text-xs font-bold"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Entrar no HUB</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('email, username, full_name, avatar_url, role, is_labdiv, member_initiatives')
    .eq('id', user.id)
    .maybeSingle();

  const userOrgSlugs = collectUserHubOrganizations(profile);
  const orgsSet = new Set<string>(userOrgSlugs);

  const availableOrgs: StudioHubOrgOption[] = userOrgSlugs.map((slug) => ({
    slug,
    label: HUB_ORGANIZATION_LABELS[slug],
  }));

  const requestedSlug = normalizeHubOrganizationSlug(params.org);
  const initialContext =
    params.scope === 'personal'
      ? 'personal'
      : requestedSlug && orgsSet.has(requestedSlug)
        ? requestedSlug
        : 'personal';

  const resolvedEmail = profile?.email || user.email || '';
  const resolvedUsername =
    profile?.username?.trim() ||
    profile?.full_name?.split(' ')[0] ||
    resolvedEmail.split('@')[0] ||
    'membro';

  return (
    <StudioHubClient
      safeReturnTo={safeReturnTo}
      initialContext={initialContext}
      availableOrgs={availableOrgs}
      userProfile={{
        id: user.id,
        email: resolvedEmail,
        username: resolvedUsername,
        fullName: profile?.full_name || resolvedUsername,
        avatarUrl: profile?.avatar_url || null,
      }}
    />
  );
}
