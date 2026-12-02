'use client';

/*!
 * Hub de Comunicação Científica Lab-Div V4.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 */

import React, { useMemo, useState } from 'react';
import {
  StudioHostAdapterProvider,
  THEME_PALETTES,
  resolveOrgBrandTokens,
  resolvePersonalStudioTokens,
  type StudioCoreHostAdapter,
  type StudioDraft,
  type StudioProjectDetailPayload,
  type StudioProjectPhase,
  type StudioProjectSummary,
  type ThemePaletteId,
} from '@aurtistic/studio-core';
import { useTheme } from '@/hooks/useTheme';
import { usePersonalizacaoStore } from '@/store/usePersonalizacaoStore';
import {
  mapHubInitiativeToAurtisticPalette,
  type HubThemeSyncPayload,
} from '@/lib/aurtistic-union-contracts';

const HUB_FEATURES_STORAGE_KEY = 'hub_studio_user_features_v1';

export interface HubStudioUserProfile {
  id: string;
  email: string;
  username: string;
  fullName: string;
  avatarUrl?: string | null;
}

async function postStudioProxy<T>(
  actionPath: string,
  body: Record<string, unknown>,
  hubTheme: HubThemeSyncPayload,
  fallback: T
): Promise<T> {
  if (typeof fetch === 'undefined') return fallback;
  try {
    const res = await fetch(`/api/aurtistic/studio-proxy/${actionPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, hubTheme }),
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return {
        ...fallback,
        ok: false,
        status: res.status,
        error: `Resposta inválida do Studio Proxy (${res.status}).`,
      } as T;
    }
    const rawRecord = data as Record<string, unknown>;
    const resolvedOk = res.ok && rawRecord.ok !== false;
    return {
      status: res.status,
      ...rawRecord,
      ok: resolvedOk,
      ...(resolvedOk
        ? {}
        : {
            error:
              typeof rawRecord.error === 'string' && rawRecord.error
                ? rawRecord.error
                : `Falha na requisição ao Studio Proxy (${res.status}).`,
          }),
    } as T;
  } catch (err: unknown) {
    return {
      ...fallback,
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : 'Erro de rede no Studio Proxy.',
    } as T;
  }
}

export function useHubStudioAdapter(options: {
  scope: 'personal' | 'org';
  orgSlug?: string | null;
  organizationId?: string | null;
  userProfile?: HubStudioUserProfile | null;
  isStudioActive: boolean;
  setIsStudioActive: (active: boolean) => void;
}): StudioCoreHostAdapter {
  const { theme, themeMode } = useTheme();
  const { initiativeTheme, institution } = usePersonalizacaoStore();
  const [activeOrgPalette, setActiveOrgPalette] = useState<ThemePaletteId | null>(null);

  const resolvedMode: 'light' | 'dark' = theme === 'light' ? 'light' : 'dark';
  const mappedMode = themeMode === 'auto' ? 'system' : themeMode;

  const effectiveInitiative = useMemo(() => {
    if (options.scope === 'org' && options.orgSlug) {
      if (
        options.orgSlug === 'labdiv' ||
        options.orgSlug === 'show-da-fisica' ||
        options.orgSlug === 'hs'
      ) {
        return options.orgSlug;
      }
    }
    return initiativeTheme;
  }, [options.scope, options.orgSlug, initiativeTheme]);

  const paletteId = useMemo<ThemePaletteId>(() => {
    if (activeOrgPalette && THEME_PALETTES[activeOrgPalette]) return activeOrgPalette;
    if (options.scope === 'personal') return 'purple-gold';
    return mapHubInitiativeToAurtisticPalette(effectiveInitiative);
  }, [activeOrgPalette, effectiveInitiative, options.scope]);

  const paletteDef = THEME_PALETTES[paletteId] || THEME_PALETTES['purple-gold'];

  const hubThemeSync = useMemo<HubThemeSyncPayload>(
    () => ({
      initiativeTheme: effectiveInitiative,
      colorMode: resolvedMode,
      institution,
    }),
    [effectiveInitiative, resolvedMode, institution]
  );

  const tokens = useMemo(() => {
    if (options.scope === 'personal') {
      return resolvePersonalStudioTokens(
        [paletteDef.preview.primary, paletteDef.preview.secondary],
        resolvedMode
      );
    }
    return resolveOrgBrandTokens(options.orgSlug || 'labdiv');
  }, [options.scope, options.orgSlug, paletteDef, resolvedMode]);

  const userId = options.userProfile?.id || null;
  const userProfile = options.userProfile;
  const orgSlugOption = options.orgSlug || null;
  const orgIdOption = options.organizationId || null;
  const isStudioActive = options.isStudioActive;
  const setIsStudioActive = options.setIsStudioActive;

  return useMemo<StudioCoreHostAdapter>(() => {
    const hubBaseUrl =
      typeof window !== 'undefined'
        ? window.location.origin
        : (process.env.NEXT_PUBLIC_APP_URL || 'https://www.hublabdiv.com.br').replace(/\/+$/, '');

    return {
      hostKind: 'hub',
      hubBaseUrl,
      theme: {
        mode: mappedMode,
        resolvedMode,
        paletteDef,
        isStudioActive,
        setIsStudioActive,
        activeOrgPalette,
        setActiveOrgPalette,
        overrideOrgTheme: false,
      },
      brand: {
        tokens,
        orgSlug: orgSlugOption,
        brandConfig: null,
      },
      auth: {
        currentUserId: userId,
        supabaseClient: null,
        getCurrentUserId: async () => userId,
        getPersonalProfile: async () =>
          userProfile
            ? {
                displayName: userProfile.fullName,
                username: userProfile.username,
                avatarUrl: userProfile.avatarUrl || undefined,
              }
            : null,
        getUserFeatureConfig: async () => {
          if (typeof window === 'undefined') return null;
          try {
            const raw = localStorage.getItem(HUB_FEATURES_STORAGE_KEY);
            return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
          } catch {
            return null;
          }
        },
        mergeUserFeatureConfig: async (patch) => {
          if (typeof window === 'undefined') return;
          try {
            const raw = localStorage.getItem(HUB_FEATURES_STORAGE_KEY);
            const current = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            localStorage.setItem(
              HUB_FEATURES_STORAGE_KEY,
              JSON.stringify({ ...current, ...patch })
            );
          } catch {
            // Ignora indisponibilidade de storage local
          }
        },
      },
      projects: {
        list: async (orgId) =>
          postStudioProxy(
            'projects/list',
            {
              organizationId: orgId || orgIdOption || undefined,
              orgSlug: orgSlugOption || undefined,
            },
            hubThemeSync,
            { ok: false, projects: [] as StudioProjectSummary[], error: 'Falha ao listar projetos.' }
          ),
        getDetail: async (projectId) =>
          postStudioProxy<StudioProjectDetailPayload>(
            'projects/get',
            { projectId },
            hubThemeSync,
            { ok: false, error: 'Falha ao carregar projeto.' }
          ),
        create: async (input) =>
          postStudioProxy(
            'projects/create',
            {
              ...input,
              organizationId: input.organizationId || orgIdOption || '',
              orgSlug: orgSlugOption || undefined,
            },
            hubThemeSync,
            { ok: false, error: 'Falha ao criar projeto.' }
          ),
        createFromDraft: async (input) =>
          postStudioProxy(
            'projects/create',
            {
              organizationId: input.organizationId || orgIdOption || '',
              orgSlug: input.orgSlug || orgSlugOption || undefined,
              title: input.title,
              projectType: input.projectType,
              initialPhase:
                input.initialPhase === 'elaboracao' || input.initialPhase === 'criacao'
                  ? input.initialPhase
                  : ('sugestao' as Extract<StudioProjectPhase, 'sugestao' | 'elaboracao' | 'criacao'>),
              subteamId: input.subteamId,
              scriptApproverMemberId: input.scriptApproverMemberId,
              visualApproverMemberId: input.visualApproverMemberId,
              objectivesMarkdown: input.objectivesMarkdown,
              methodologyMarkdown: input.methodologyMarkdown,
              initialScript: input.initialScript,
              aspectRatio: input.draft.aspectRatio,
              slides: input.draft.slides,
            },
            hubThemeSync,
            { ok: false, error: 'Falha ao converter rascunho em projeto.' }
          ),
        updateMeta: async (input) =>
          postStudioProxy('projects/updateMeta', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao atualizar metadados.',
          }),
        transitionPhase: async (input) =>
          postStudioProxy('projects/transitionPhase', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao avançar fase.',
          }),
        delete: async (projectId) =>
          postStudioProxy('projects/delete', { projectId }, hubThemeSync, {
            ok: false,
            error: 'Falha ao excluir projeto.',
          }),
        saveCanvas: async (input) =>
          postStudioProxy('projects/saveCanvas', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao salvar canvas.',
          }),
        saveHubPost: async (input) =>
          postStudioProxy('projects/saveHubPost', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao salvar post do HUB.',
          }),
        saveVideoTimeline: async (input) =>
          postStudioProxy('projects/saveVideoTimeline', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao salvar timeline de vídeo.',
          }),
        issueMediaSession: async (input) =>
          postStudioProxy(
            'projects/issueMediaSession',
            {
              ...input,
              organizationId: input.organizationId || orgIdOption || '',
              orgSlug: orgSlugOption || undefined,
            },
            hubThemeSync,
            { ok: false, error: 'Falha ao emitir sessão de mídia.' }
          ),
      },
      docs: {
        create: async (input) =>
          postStudioProxy('docs/create', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao criar documento.',
          }),
        remove: async (documentId) =>
          postStudioProxy('docs/delete', { documentId }, hubThemeSync, {
            ok: false,
            error: 'Falha ao remover documento.',
          }),
        createBranch: async (input) =>
          postStudioProxy('docs/createBranch', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao criar versão/branch.',
          }),
        commit: async (input) =>
          postStudioProxy('docs/commit', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao salvar alterações.',
          }),
        merge: async (input) =>
          postStudioProxy('docs/merge', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao mesclar alterações.',
          }),
        deleteBranch: async () => ({
          ok: false,
          error: 'Exclusão de branch disponível no painel completo do Aurtistic.',
        }),
        reviewPostApprovalCommit: async () => ({
          ok: false,
          error: 'Revisão pós-aprovação disponível no painel completo do Aurtistic.',
        }),
        comment: async (input) =>
          postStudioProxy('docs/comment', input, hubThemeSync, {
            ok: false,
            error: 'Falha ao comentar.',
          }),
        resolveComment: async (commentId, resolved = true) =>
          postStudioProxy('docs/resolveComment', { commentId, resolved }, hubThemeSync, {
            ok: false,
            error: 'Falha ao resolver comentário.',
          }),
        applyInlineSuggestion: async () => ({
          ok: false,
          error: 'Aplicação direta de sugestão disponível no painel completo do Aurtistic.',
        }),
        ensureSimpleModeBranch: async (input) =>
          postStudioProxy(
            'docs/createBranch',
            { documentId: input.documentId, branchName: 'modo-simples-wip' },
            hubThemeSync,
            { ok: false, error: 'Falha ao preparar rascunho de edição.' }
          ),
        syncProposal: async (input) =>
          postStudioProxy('docs/syncProposal', input, hubThemeSync, {
            ok: false,
            status: 409,
            error: 'Falha ao sincronizar proposta.',
          }),
      },
      drafts: {
        list: async ({ scope, orgSlug }) =>
          postStudioProxy<{ drafts: StudioDraft[]; ok?: boolean }>(
            'drafts/list',
            { scope, orgSlug: orgSlug || orgSlugOption || undefined },
            hubThemeSync,
            { drafts: [] }
          ),
        save: async (input) =>
          postStudioProxy('drafts/save', input as unknown as Record<string, unknown>, hubThemeSync, {
            ok: false,
            error: 'Falha ao salvar rascunho.',
          }),
        remove: async ({ slotIndex, orgSlug, scope }) =>
          postStudioProxy(
            'drafts/delete',
            { slotIndex, orgSlug: orgSlug || orgSlugOption || undefined, scope },
            hubThemeSync,
            { ok: false }
          ),
        rehydrate: async (draft, orgSlug, organizationId) =>
          postStudioProxy(
            'drafts/rehydrate',
            { draft, orgSlug, organizationId },
            hubThemeSync,
            { ok: true, draft }
          ),
        listSupervised: async () => ({ ok: true, drafts: [] }),
        sendFeedback: async () => ({
          ok: false,
          error: 'Supervisão disponível no painel completo do Aurtistic.',
        }),
        markRead: async () => ({ ok: false }),
      },
      vault: {
        listFolder: async (input) =>
          postStudioProxy(
            'vault/listFolder',
            {
              ...input,
              orgSlug: input.orgSlug || orgSlugOption || undefined,
              organizationId: input.organizationId || orgIdOption || undefined,
            },
            hubThemeSync,
            {
              ok: false,
              folders: [],
              files: [],
              breadcrumbs: [],
              error: 'Cofre indisponível via proxy.',
              errorCode: 'unknown',
            }
          ),
        getGalleryMedia: async (input) =>
          postStudioProxy(
            'vault/getGalleryMedia',
            {
              ...(input || {}),
              orgSlug: input?.orgSlug || orgSlugOption || undefined,
              organizationId: input?.organizationId || orgIdOption || undefined,
            },
            hubThemeSync,
            { ok: false, items: [] }
          ),
        saveExport: async () => ({
          ok: false,
          error: 'Use o download local ou upload direto assinado para o Edge/Cloudinary.',
        }),
        saveVaultFile: async () => ({
          ok: false,
          status: 501,
          error: 'Gravação binária direta deve ser feita para o Edge Server com ticket assinado.',
        }),
        provisionDrive: async () => ({
          ok: false,
          error: 'Provisionamento do Drive disponível no painel completo do Aurtistic.',
        }),
        listDriveTree: async (input) => ({
          ok: false,
          currentPath: input.folderPath || '',
          resolvedPhysicalPath: input.folderPath || '',
          wasVirtualShortcut: false,
          requiresP7AApproval: false,
          edgeOnline: false,
          edgeOffline: true,
          folders: [],
          files: [],
          breadcrumbs: [{ label: 'Drive da Organização', path: '' }],
          error: 'Navegação completa do Drive disponível no Aurtistic.',
        }),
        createDriveFolder: async () => ({
          ok: false,
          error: 'Criação de pastas do Drive disponível no Aurtistic.',
        }),
      },
      templates: {
        listOrg: async () => [],
      },
      methodology: {
        suggestDimension: async () => ({
          ok: false,
          error: 'Sugestão de dimensão disponível no painel completo do Aurtistic.',
        }),
        createMaterialRequest: async () => ({
          ok: false,
          error: 'Pedido de material disponível no painel completo do Aurtistic.',
        }),
      },
      hubBridge: {
        publishToHub: async (payload) => {
          const res = await fetch('/api/iniciativas/publish-studio-post', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            return { ok: false, error: data.error || `Erro HTTP ${res.status}` };
          }
          return {
            ok: true,
            openEnviarUrl: data.openEnviarUrl,
            postId: data.postId,
            message: data.message,
          };
        },
        authorizePublish: async () => ({ ok: true }),
        getMediaSignature: async (payload) =>
          postStudioProxy<Record<string, unknown>>(
            'hub/getMediaSignature',
            payload,
            hubThemeSync,
            { ok: false, error: 'Falha ao assinar upload direto de mídia.' }
          ),
        resolveEnviarHref: (relativeEnviarPath) => {
          const raw = String(relativeEnviarPath || '/enviar');
          if (raw.startsWith('/')) return raw;
          return `/${raw}`;
        },
      },
      system: {
        reportEdgeHealth: async () => {},
      },
      platform: {
        saveOrShareBlob: async (blob, fileName) => {
          if (typeof document === 'undefined' || typeof URL === 'undefined') {
            return { ok: false, error: 'Ambiente sem DOM para download.' };
          }
          const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, '-');
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = cleanName;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
          return { ok: true, shared: false, sharedOnAndroid: false };
        },
        isDesktopApp: () => false,
        isAndroidNative: () => false,
        selectDesktopVideoFiles: async () => [],
        exportDesktopVideoFfmpeg: async (_input) => ({
          ok: false,
          error: 'Exportação FFmpeg desktop indisponível no navegador web.',
        }),
        stageDesktopTempMediaFile: async (_input) => ({
          ok: false,
          error: 'Staging temporário desktop indisponível no navegador web.',
        }),
        exportDesktopPdfA4: async () => ({
          supported: false,
          ok: false,
          error: 'Exportação PDF desktop indisponível no navegador web.',
        }),
        uploadTenantFileChunked: async () => {
          throw new Error('Upload chunked Edge requer sessão nativa no Edge Server.');
        },
        uploadTenantFileSmart: async () => {
          throw new Error('Upload direto Edge requer sessão nativa no Edge Server.');
        },
      },
    };
  }, [
    mappedMode,
    resolvedMode,
    paletteDef,
    isStudioActive,
    setIsStudioActive,
    activeOrgPalette,
    tokens,
    orgSlugOption,
    orgIdOption,
    userId,
    userProfile,
    hubThemeSync,
  ]);
}

export function HubStudioAdapterProvider({
  scope,
  orgSlug,
  organizationId,
  userProfile,
  isStudioActive,
  setIsStudioActive,
  children,
}: {
  scope: 'personal' | 'org';
  orgSlug?: string | null;
  organizationId?: string | null;
  userProfile?: HubStudioUserProfile | null;
  isStudioActive: boolean;
  setIsStudioActive: (active: boolean) => void;
  children: React.ReactNode;
}) {
  const adapter = useHubStudioAdapter({
    scope,
    orgSlug,
    organizationId,
    userProfile,
    isStudioActive,
    setIsStudioActive,
  });

  return React.createElement(StudioHostAdapterProvider, { adapter }, children);
}
