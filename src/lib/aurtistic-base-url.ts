/*!
 * Hub de Comunicação Científica Lab-Div V4.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 */

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|.*\.localhost|.*\.local)(:\d+)?$/i;

export type HubOrganizationSlug = 'labdiv' | 'show-da-fisica' | 'hs';

export const HUB_ORGANIZATION_SLUGS: readonly HubOrganizationSlug[] = [
  'labdiv',
  'show-da-fisica',
  'hs',
];

export const HUB_ORGANIZATION_LABELS: Record<HubOrganizationSlug, string> = {
  labdiv: 'LabDiv IFUSP',
  'show-da-fisica': 'Show de Física',
  hs: 'Hackerspace IFUSP',
};

export function normalizeHubOrganizationSlug(raw?: string | null): HubOrganizationSlug | null {
  const s = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (!s) return null;
  if (s === 'labdiv') return 'labdiv';
  if (s === 'show-da-fisica' || s === 'showdefisica') return 'show-da-fisica';
  if (s === 'hackerspace' || s === 'hs') return 'hs';
  return null;
}

export function collectUserHubOrganizations(profile?: {
  is_labdiv?: boolean | null;
  member_initiatives?: string[] | null;
  role?: string | null;
} | null): HubOrganizationSlug[] {
  const orgsSet = new Set<HubOrganizationSlug>();
  if (profile?.is_labdiv) {
    orgsSet.add('labdiv');
  }
  if (Array.isArray(profile?.member_initiatives)) {
    for (const init of profile.member_initiatives) {
      const normalized = normalizeHubOrganizationSlug(init);
      if (normalized) orgsSet.add(normalized);
    }
  }
  if (profile?.role === 'admin' || profile?.role === 'moderator') {
    for (const slug of HUB_ORGANIZATION_SLUGS) {
      orgsSet.add(slug);
    }
  }
  return Array.from(orgsSet);
}

function isLocalUrlString(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    return LOCAL_HOST_RE.test(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
}

export function resolveAurtisticServerBaseUrlFromHost(host?: string | null): string {
  const privateOverride = (process.env.AURTISTIC_URL || '').trim().replace(/\/+$/, '');
  if (privateOverride) return privateOverride;

  const isLocalHost = Boolean(host && LOCAL_HOST_RE.test(host.trim()));
  const publicUrl = (process.env.NEXT_PUBLIC_AURTISTIC_URL || '').trim().replace(/\/+$/, '');

  if (isLocalHost || process.env.NODE_ENV === 'development') {
    if (isLocalUrlString(publicUrl)) return publicUrl;
    return (process.env.NEXT_PUBLIC_AURTISTIC_LOCAL_URL || 'http://localhost:3000').replace(/\/+$/, '');
  }

  return publicUrl || 'https://aurtistic.vercel.app';
}

export function resolveAurtisticServerBaseUrl(request?: Request): string {
  const host = request?.headers.get('x-forwarded-host') || request?.headers.get('host') || '';
  return resolveAurtisticServerBaseUrlFromHost(host);
}

export function resolveAurtisticClientBaseUrl(): string {
  const publicUrl = (process.env.NEXT_PUBLIC_AURTISTIC_URL || '').trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    if (LOCAL_HOST_RE.test(window.location.hostname)) {
      if (isLocalUrlString(publicUrl)) return publicUrl;
      return (process.env.NEXT_PUBLIC_AURTISTIC_LOCAL_URL || 'http://localhost:3000').replace(/\/+$/, '');
    }
  }
  if (process.env.NODE_ENV === 'development' && !isLocalUrlString(publicUrl)) {
    return (process.env.NEXT_PUBLIC_AURTISTIC_LOCAL_URL || 'http://localhost:3000').replace(/\/+$/, '');
  }
  return publicUrl || 'https://aurtistic.vercel.app';
}
