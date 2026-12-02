'use client';

/*!
 * Hub de Comunicação Científica Lab-Div V4.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Layers,
  Loader2,
  Send,
  User,
} from 'lucide-react';
import {
  ORG_BRAND_PRESETS,
  OrganizationPostStudio,
  normalizeOrgBrandSlug,
} from '@aurtistic/studio-core';
import {
  HubStudioAdapterProvider,
  type HubStudioUserProfile,
} from '@/lib/studio/hub-studio-adapter';
import { useTheme } from '@/hooks/useTheme';
import { usePersonalizacaoStore } from '@/store/usePersonalizacaoStore';
import { resolveAurtisticClientBaseUrl } from '@/lib/aurtistic-base-url';

export interface StudioHubOrgOption {
  slug: string;
  label: string;
}

export interface StudioHubClientProps {
  safeReturnTo: string;
  initialContext: 'personal' | string;
  availableOrgs: StudioHubOrgOption[];
  userProfile: HubStudioUserProfile;
}

export function StudioHubClient({
  safeReturnTo,
  initialContext,
  availableOrgs,
  userProfile,
}: StudioHubClientProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const { initiativeTheme, institution } = usePersonalizacaoStore();

  const [selectedContext, setSelectedContext] = useState<'personal' | string>(() => {
    if (initialContext === 'personal') return 'personal';
    const match = availableOrgs.find((o) => o.slug === initialContext);
    return match ? match.slug : 'personal';
  });

  const [resolvedOrgIds, setResolvedOrgIds] = useState<Record<string, string>>({});
  const [orgResolveErrors, setOrgResolveErrors] = useState<Record<string, string>>({});
  const [isStudioActive, setIsStudioActive] = useState(false);

  const [openingAurtistic, setOpeningAurtistic] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const selectorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectorOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectorOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [selectorOpen]);

  const isPersonal = selectedContext === 'personal';
  const activeOrgSlug = isPersonal ? 'personal' : selectedContext;
  const activeOrganizationId = isPersonal ? null : resolvedOrgIds[selectedContext] || null;
  const orgResolveError = isPersonal ? null : orgResolveErrors[selectedContext] || null;
  const resolvingOrg = Boolean(!isPersonal && !activeOrganizationId && !orgResolveError);
  const colorMode: 'light' | 'dark' = theme === 'light' ? 'light' : 'dark';

  const activeOrgOption = useMemo(
    () => availableOrgs.find((o) => o.slug === selectedContext) || null,
    [availableOrgs, selectedContext]
  );

  const activeBrandSlug = useMemo(
    () => (isPersonal ? 'labdiv' : normalizeOrgBrandSlug(activeOrgSlug)),
    [isPersonal, activeOrgSlug]
  );
  const activePreset = ORG_BRAND_PRESETS[activeBrandSlug] || ORG_BRAND_PRESETS.labdiv;

  const personalDisplayName = useMemo(() => {
    const raw = (userProfile.fullName || userProfile.username || 'Perfil Pessoal').trim();
    return raw.toLowerCase().startsWith('perfil ') ? raw : `Perfil ${raw}`;
  }, [userProfile.fullName, userProfile.username]);

  const renderOrgMonogram = useCallback((slug: string, label: string) => {
    const normalized = normalizeOrgBrandSlug(slug);
    if (normalized === 'labdiv') {
      return (
        <img
          src="/labdiv-logo.png"
          alt="LabDiv"
          className="w-full h-full object-contain p-0.5 bg-surface"
        />
      );
    }
    if (normalized === 'hs') {
      return (
        <img
          src="/hs-logo.png"
          alt="Hackerspace"
          className="w-full h-full object-cover"
        />
      );
    }
    if (normalized === 'show-da-fisica') {
      return (
        <div className="w-full h-full flex items-center justify-center font-black text-[10px] text-white bg-black border border-[#0066ff]">
          <span className="text-[#ff1e1e]">S</span>
          <span className="text-[#00ff44]">F</span>
        </div>
      );
    }
    return (
      <div className="w-full h-full flex items-center justify-center font-black text-xs text-fg bg-elevated">
        {label.slice(0, 2).toUpperCase()}
      </div>
    );
  }, []);

  const brandAttr = useMemo(() => {
    if (isPersonal) return 'personal';
    return activeOrgSlug;
  }, [isPersonal, activeOrgSlug]);

  // Resolve o UUID da organização no Aurtistic via studio-proxy quando selecionar uma equipe
  useEffect(() => {
    if (isPersonal || resolvedOrgIds[selectedContext]) {
      return;
    }

    let cancelled = false;

    fetch('/api/aurtistic/studio-proxy/projects/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orgSlug: selectedContext,
        hubTheme: {
          initiativeTheme,
          colorMode,
          institution,
        },
      }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok || !data?.organizationId) {
          throw new Error(
            data?.error || 'Não foi possível vincular sua organização no Servidor Aurtistic.'
          );
        }
        return String(data.organizationId);
      })
      .then((orgId) => {
        if (!cancelled) {
          setResolvedOrgIds((prev) => ({ ...prev, [selectedContext]: orgId }));
          setOrgResolveErrors((prev) => {
            if (!prev[selectedContext]) return prev;
            const next = { ...prev };
            delete next[selectedContext];
            return next;
          });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setOrgResolveErrors((prev) => ({
            ...prev,
            [selectedContext]:
              err instanceof Error ? err.message : 'Erro ao conectar com a organização.',
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isPersonal, selectedContext, resolvedOrgIds, initiativeTheme, colorMode, institution]);

  const handleContextChange = useCallback(
    (nextContext: string) => {
      setSelectedContext(nextContext);
      setHandoffError(null);
      const nextParams = new URLSearchParams(window.location.search);
      if (nextContext === 'personal') {
        nextParams.set('scope', 'personal');
        nextParams.delete('org');
      } else {
        nextParams.delete('scope');
        nextParams.set('org', nextContext);
      }
      const query = nextParams.toString();
      router.replace(query ? `/studio?${query}` : '/studio', { scroll: false });
    },
    [router]
  );

  const handleOpenInAurtistic = useCallback(async () => {
    setOpeningAurtistic(true);
    setHandoffError(null);
    try {
      const aurtisticBase = resolveAurtisticClientBaseUrl();
      const targetPath = isPersonal
        ? '/labdiv?view=studio&scope=personal'
        : `/labdiv?org=${encodeURIComponent(selectedContext)}&view=studio`;

      const res = await fetch('/api/auth/sso/issue-ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redirectUri: `${aurtisticBase}${targetPath}`,
          next: targetPath,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.targetUrl) {
        throw new Error(data?.error || 'Falha ao emitir ticket SSO para o Aurtistic.');
      }
      window.open(String(data.targetUrl), '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      setHandoffError(
        err instanceof Error ? err.message : 'Não foi possível abrir o Aurtistic via SSO.'
      );
    } finally {
      setOpeningAurtistic(false);
    }
  }, [isPersonal, selectedContext]);

  return (
    <div
      className={`aurtistic-studio-root min-h-screen flex flex-col bg-app text-fg ${
        isStudioActive ? 'overflow-hidden p-1 sm:p-2' : 'p-4 md:p-8 space-y-6'
      }`}
      data-org-brand={brandAttr}
      data-theme-mode={colorMode}
    >
      {/* Faixa Superior Limpa (sem sobreposição): [Voltar + Montar] -> [Parceria HUB × Aurtistic] -> [Seletor de Perfil/Org] */}
      {!isStudioActive && (
        <header className="relative z-20 shrink-0 max-w-[1600px] w-full mx-auto space-y-2.5">
          <div className="backdrop-card w-full flex flex-wrap items-center justify-between gap-3">
            {/* 1. Navegação rápida: Voltar ao HUB + Ir para Montar (/enviar) lado a lado */}
            <div className="flex items-center flex-wrap gap-2 shrink-0">
              <Link
                href={safeReturnTo}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-border-subtle backdrop-card-inner hover:bg-surface-hover hover:border-[var(--accent-secondary)]/50 text-xs font-bold text-fg transition-colors shrink-0 shadow-xs"
                title="Voltar para a página anterior do HUB LabDiv"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar ao HUB</span>
              </Link>

              <Link
                href="/enviar"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-border-subtle backdrop-card-inner hover:bg-surface-hover hover:border-[var(--accent-secondary)]/50 text-xs font-bold text-fg transition-colors shrink-0 shadow-xs"
                title="Abrir plataforma de diagramação /enviar"
              >
                <Send className="w-3.5 h-3.5 text-[var(--accent-secondary-text)]" />
                <span>Ir para Montar (/enviar)</span>
              </Link>
            </div>

            {/* 2. Parceria HUB LabDiv × Aurtistic ("Conferir o Aurtistic") */}
            <div
              className="flex items-center flex-wrap justify-center gap-2 sm:gap-2.5 px-3 py-1.5 rounded-2xl backdrop-card-inner border border-border-subtle transition-all shrink-0"
              title="Integração Oficial de Ecossistema: HUB LabDiv × Aurtistic"
            >
              <div className="flex items-center gap-1.5">
                <img
                  src="/icone-HUBLabDiv.svg"
                  alt="HUB LabDiv"
                  className="h-4.5 w-4.5 object-contain"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <span className="font-black text-xs text-fg tracking-tight">HUB</span>
                <span
                  className="font-black text-xs tracking-tight bg-clip-text text-transparent"
                  style={{
                    backgroundImage:
                      'linear-gradient(90deg, #2563EB 0%, #EF4444 52%, #FFCC00 100%)',
                    WebkitBackgroundClip: 'text',
                  }}
                >
                  LabDiv
                </span>
              </div>

              <span className="text-[11px] font-bold text-fg-muted opacity-60">×</span>

              <div className="flex items-center gap-1.5">
                <img
                  src="/icons/icon-purple-gold.png"
                  alt="Aurtistic"
                  className="h-4 w-4 object-contain rounded-xs"
                  onError={(e) => {
                    const el = e.currentTarget as HTMLImageElement;
                    if (!el.src.includes('/aurtistic/icon.png')) {
                      el.src = '/aurtistic/icon.png';
                    }
                  }}
                />
                <span className="font-black text-xs text-[#581c87] dark:bg-gradient-to-r dark:from-[#9D4EDD] dark:via-[#C77DFF] dark:to-[#FFCC00] dark:bg-clip-text dark:text-transparent tracking-tight">
                  Aurtistic
                </span>
              </div>

              <button
                type="button"
                onClick={handleOpenInAurtistic}
                disabled={openingAurtistic}
                className="ml-0.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap border border-border-subtle bg-app/90 text-fg-secondary hover:text-[#FFCC00] hover:border-[#FFCC00]/50 hover:bg-surface hover:shadow-[0_0_12px_rgba(255,204,0,0.35)] transition-all shadow-xs cursor-pointer disabled:opacity-60"
                title="Conferir Studio completo no ecossistema Aurtistic (SSO)"
              >
                {openingAurtistic ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <ExternalLink className="w-3 h-3" />
                )}
                <span>Conferir o Aurtistic</span>
              </button>
            </div>

            {/* 3. Avatar/Emblema + Seletor Dropdown de Perfil / Organização */}
            <div className="flex items-center gap-3 shrink-0 max-w-full">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 overflow-hidden p-1 shadow-inner">
                {isPersonal ? (
                  userProfile.avatarUrl ? (
                    <img
                      src={userProfile.avatarUrl}
                      alt={personalDisplayName}
                      className="w-full h-full object-cover rounded-xl"
                    />
                  ) : (
                    <span className="text-base font-black text-[var(--accent-primary-text)]">
                      {(userProfile.fullName || userProfile.username || 'Eu')
                        .trim()
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                  )
                ) : (
                  renderOrgMonogram(
                    activeOrgSlug,
                    activeOrgOption?.label || activePreset.displayName
                  )
                )}
              </div>

              <div ref={selectorRef} className="relative inline-block text-left min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectorOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={selectorOpen}
                  className={`group flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 transition-all cursor-pointer backdrop-card-inner hover:bg-surface-hover shadow-sm ${
                    isPersonal ? 'border-border-subtle hover:border-[#FFCC00]/50' : ''
                  }`}
                  style={{
                    borderColor: isPersonal
                      ? undefined
                      : `color-mix(in srgb, ${activePreset.primaryColor} 45%, var(--border-subtle, rgba(255,255,255,0.12)))`,
                  }}
                >
                  <div className="flex flex-col text-left min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-fg truncate max-w-[160px] sm:max-w-[210px]">
                        {isPersonal
                          ? personalDisplayName
                          : activeOrgOption?.label || activePreset.displayName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-fg-muted">
                      <span>{isPersonal ? 'Arquivos Privados' : `@${activeBrandSlug}`}</span>
                      {!isPersonal && (
                        <span className="flex items-center gap-1 ml-0.5 opacity-80">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: activePreset.primaryColor }}
                          />
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: activePreset.secondaryColor }}
                          />
                        </span>
                      )}
                    </div>
                  </div>

                  <ChevronDown
                    className={`w-4 h-4 text-fg-muted group-hover:text-fg transition-transform duration-200 shrink-0 ${
                      selectorOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {selectorOpen && (
                  <div
                    role="listbox"
                    className="absolute z-50 left-0 lg:left-auto lg:right-0 mt-2 w-72 sm:w-80 rounded-2xl border bg-surface/95 border-border-subtle p-2 shadow-2xl backdrop-blur-xl text-fg"
                    style={{
                      borderColor: isPersonal
                        ? 'rgba(157, 78, 221, 0.35)'
                        : `color-mix(in srgb, ${activePreset.primaryColor} 35%, var(--border-subtle))`,
                    }}
                  >
                    <div className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-fg-muted flex items-center justify-between">
                      <span>Ambientes Disponíveis</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-surface-hover font-mono">
                        {availableOrgs.length + 1}
                      </span>
                    </div>

                    <div className="space-y-1 mt-1 max-h-64 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          handleContextChange('personal');
                          setSelectorOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl text-left transition-all cursor-pointer ${
                          isPersonal
                            ? 'bg-[#FFCC00]/15 text-fg font-bold border border-[#FFCC00]/40'
                            : 'text-fg-secondary hover:bg-surface-hover hover:text-fg border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-[#9D4EDD]/20 flex items-center justify-center text-[#9D4EDD] shrink-0 overflow-hidden">
                            {userProfile.avatarUrl ? (
                              <img
                                src={userProfile.avatarUrl}
                                alt={personalDisplayName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <User className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-fg truncate">Meu Studio Pessoal</p>
                            <p className="text-[10px] text-fg-muted">
                              Acesso exclusivo do seu perfil
                            </p>
                          </div>
                        </div>
                        {isPersonal && <CheckCircle2 className="w-4 h-4 text-[#FFCC00] shrink-0" />}
                      </button>

                      {availableOrgs.map((org) => {
                        const isSelected = !isPersonal && selectedContext === org.slug;
                        const slug = normalizeOrgBrandSlug(org.slug);
                        const preset = ORG_BRAND_PRESETS[slug] || ORG_BRAND_PRESETS.labdiv;
                        return (
                          <button
                            key={org.slug}
                            type="button"
                            onClick={() => {
                              handleContextChange(org.slug);
                              setSelectorOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-surface-hover text-fg font-bold border'
                                : 'text-fg-secondary hover:bg-surface-hover hover:text-fg border border-transparent'
                            }`}
                            style={{
                              borderColor: isSelected
                                ? `color-mix(in srgb, ${preset.primaryColor} 50%, transparent)`
                                : 'transparent',
                            }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-lg overflow-hidden shrink-0 border border-border-subtle">
                                {renderOrgMonogram(org.slug, org.label)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-fg truncate">{org.label}</p>
                                <div className="flex items-center gap-1 text-[10px] text-fg-muted">
                                  <span>@{slug}</span>
                                  <span className="w-1 h-1 rounded-full bg-fg-muted/40" />
                                  <span style={{ color: preset.primaryColor }}>
                                    {preset.badgeTag}
                                  </span>
                                </div>
                              </div>
                            </div>
                            {isSelected && (
                              <CheckCircle2
                                className="w-4 h-4 shrink-0"
                                style={{ color: preset.primaryColor }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {(handoffError || orgResolveError) && (
            <div className="px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-400">
              {handoffError || orgResolveError}
            </div>
          )}
        </header>
      )}

      {/* Corpo Principal do Studio Nativo (@aurtistic/studio-core) */}
      <main className="flex-1 flex flex-col min-h-0 max-w-[1600px] w-full mx-auto">
        {!isPersonal && resolvingOrg && !activeOrganizationId ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary-text)]" />
            <p className="text-xs font-mono text-fg-muted">
              Sincronizando contexto da equipe ({selectedContext}) via Studio Proxy...
            </p>
          </div>
        ) : !isPersonal && !activeOrganizationId ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center max-w-md mx-auto">
            <Layers className="w-8 h-8 text-fg-muted" />
            <h2 className="text-sm font-black text-fg">
              Equipe indisponível ou sem vínculo no Aurtistic
            </h2>
            <p className="text-xs text-fg-secondary">
              {orgResolveError ||
                'Abra o Aurtistic via SSO para concluir o vínculo da sua conta ou use seu Studio Pessoal.'}
            </p>
            <div className="flex items-center gap-2 mt-1">
              <button
                type="button"
                onClick={() => handleContextChange('personal')}
                className="px-3.5 py-2 rounded-xl bg-accent-primary text-on-accent-primary text-xs font-bold cursor-pointer"
              >
                Abrir Meu Studio Pessoal
              </button>
              <button
                type="button"
                onClick={handleOpenInAurtistic}
                className="px-3.5 py-2 rounded-xl border border-border-subtle bg-elevated text-xs font-bold text-fg cursor-pointer"
              >
                Conferir o Aurtistic ↗
              </button>
            </div>
          </div>
        ) : (
          <HubStudioAdapterProvider
            scope={isPersonal ? 'personal' : 'org'}
            orgSlug={activeOrgSlug}
            organizationId={activeOrganizationId}
            userProfile={userProfile}
            isStudioActive={isStudioActive}
            setIsStudioActive={setIsStudioActive}
          >
            <OrganizationPostStudio
              key={`${isPersonal ? 'personal' : activeOrgSlug}:${activeOrganizationId || 'none'}`}
              scope={isPersonal ? 'personal' : 'org'}
              orgSlug={activeOrgSlug}
              organizationId={activeOrganizationId}
              userId={userProfile.id}
            />
          </HubStudioAdapterProvider>
        )}
      </main>
    </div>
  );
}
