'use client';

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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { resolveAurtisticClientBaseUrl } from '@/lib/aurtistic-base-url';
import type {
  HubVaultAttachResponse,
  HubVaultBrowseRequest,
  HubVaultBrowseResponse,
  HubVaultFileEntry,
  HubVaultFolderEntry,
  HubVaultScopeKind,
} from '@/lib/aurtistic-union-contracts';

export type VaultAcceptedKind = 'image' | 'video' | 'audio' | 'pdf' | '3d_object' | 'document';

export interface AurtisticVaultPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  acceptedKinds?: VaultAcceptedKind[];
  allowMultiple?: boolean;
  onAttachSuccess: (assets: HubVaultAttachResponse[]) => void | Promise<void>;
}

type MimeFilterGroup = NonNullable<HubVaultBrowseRequest['filterMimeGroup']>;

function resolveDefaultMimeFilter(acceptedKinds?: VaultAcceptedKind[]): MimeFilterGroup {
  if (!acceptedKinds || acceptedKinds.length !== 1) return 'all';
  const kind = acceptedKinds[0];
  if (kind === '3d_object') return '3d';
  return kind;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function isVisibleVaultScope(sc: { orgSlug?: string; label?: string }): boolean {
  const s = String(sc.orgSlug || '').trim().toLowerCase();
  const l = String(sc.label || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return !s.includes('profis') && !l.includes('profis') && !l.includes('pro-fisica');
}

function detectHubThemePayload() {
  if (typeof document === 'undefined') return undefined;
  const html = document.documentElement;
  const initiative = html.dataset.themeInitiative || html.dataset.initiative || 'labdiv';
  const colorMode = html.classList.contains('light') || html.dataset.themeMode === 'light' ? 'light' : 'dark';
  return { initiativeTheme: initiative, colorMode };
}

function getFileIcon(file: HubVaultFileEntry): string {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'smart_display';
  if (mime.startsWith('audio/')) return 'mic';
  if (mime === 'application/pdf' || ext === 'pdf') return 'picture_as_pdf';
  if (['glb', 'gltf', 'obj', 'stl', 'fbx'].includes(ext) || mime.startsWith('model/')) return 'view_in_ar';
  return 'description';
}

export function AurtisticVaultPickerModal({
  isOpen,
  onClose,
  acceptedKinds,
  allowMultiple = false,
  onAttachSuccess,
}: AurtisticVaultPickerModalProps) {
  const [scope, setScope] = useState<HubVaultScopeKind>('personal');
  const [orgSlug, setOrgSlug] = useState<string | undefined>(undefined);
  const [relPath, setRelPath] = useState<string>('');
  const [filterOverride, setFilterOverride] = useState<MimeFilterGroup | null>(null);
  const filterMimeGroup = filterOverride ?? resolveDefaultMimeFilter(acceptedKinds);
  const [pinUnlockToken, setPinUnlockToken] = useState<string | undefined>(undefined);
  const [pendingPinPath, setPendingPinPath] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRelPaths, setSelectedRelPaths] = useState<string[]>([]);

  const [browseData, setBrowseData] = useState<HubVaultBrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const aurtisticBase = useMemo(() => resolveAurtisticClientBaseUrl(), []);

  const fetchVault = useCallback(
    async (opts?: {
      nextScope?: HubVaultScopeKind;
      nextOrgSlug?: string;
      nextRelPath?: string;
      nextFilter?: MimeFilterGroup;
      pin?: string;
      tokenOverride?: string;
    }) => {
      const targetScope = opts?.nextScope ?? scope;
      const targetOrgSlug = targetScope === 'org' ? (opts?.nextOrgSlug ?? orgSlug) : undefined;
      const targetRelPath = opts?.nextRelPath ?? relPath;
      const targetFilter = opts?.nextFilter ?? filterMimeGroup;
      const targetToken = opts?.tokenOverride !== undefined ? opts.tokenOverride : pinUnlockToken;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/aurtistic/vault-browse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope: targetScope,
            ...(targetOrgSlug ? { orgSlug: targetOrgSlug } : {}),
            relPath: targetRelPath,
            filterMimeGroup: targetFilter,
            ...(targetToken ? { pinUnlockToken: targetToken } : {}),
            ...(opts?.pin ? { pin: opts.pin } : {}),
            hubTheme: detectHubThemePayload(),
          }),
        });

        const data = (await res.json().catch(() => null)) as HubVaultBrowseResponse | null;
        if (!data) {
          setError('Não foi possível interpretar a resposta do Servidor Aurtistic.');
          return;
        }

        if (data.pinUnlockToken) {
          setPinUnlockToken(data.pinUnlockToken);
        }

        if (!res.ok || !data.ok) {
          if (data.pinRequired) {
            setPendingPinPath(targetRelPath);
            setError(data.error || 'Esta pasta é protegida por PIN.');
          } else {
            setError(data.error || 'Falha ao carregar arquivos do Servidor Aurtistic.');
          }
          if (data.scopes?.length) {
            setBrowseData(data);
          }
          return;
        }

        setBrowseData(data);
        if (data.pinRequired) {
          setPendingPinPath(targetRelPath);
        } else {
          setPendingPinPath(null);
          setPinInput('');
          setRelPath(targetRelPath);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Erro de conexão ao consultar Servidor Aurtistic.');
      } finally {
        setLoading(false);
      }
    },
    [scope, orgSlug, relPath, filterMimeGroup, pinUnlockToken]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setSelectedRelPaths([]);
      void fetchVault({ nextRelPath: relPath });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleSelectScope = (nextScope: HubVaultScopeKind, nextOrgSlug?: string) => {
    setScope(nextScope);
    setOrgSlug(nextOrgSlug);
    setRelPath('');
    setPinUnlockToken(undefined);
    setPendingPinPath(null);
    setPinInput('');
    setSelectedRelPaths([]);
    fetchVault({
      nextScope,
      nextOrgSlug,
      nextRelPath: '',
      tokenOverride: '',
    });
  };

  const handleOpenFolder = (folder: HubVaultFolderEntry) => {
    setSelectedRelPaths([]);
    if (folder.hasPin && folder.isLocked) {
      setPendingPinPath(folder.relPath);
      setPinInput('');
      setError(null);
      return;
    }
    fetchVault({ nextRelPath: folder.relPath });
  };

  const handleSubmitPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingPinPath === null || !pinInput.trim()) return;
    await fetchVault({
      nextRelPath: pendingPinPath,
      pin: pinInput.trim(),
    });
  };

  const handleClaim10Gb = async () => {
    setClaiming(true);
    setError(null);
    try {
      const res = await fetch('/api/aurtistic/claim-10gb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hubTheme: detectHubThemePayload() }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || 'Não foi possível ativar os 10 GB gratuitos.');
        return;
      }
      await fetchVault({ nextScope: 'personal', nextOrgSlug: undefined, nextRelPath: '' });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao ativar cota de 10 GB.');
    } finally {
      setClaiming(false);
    }
  };

  const attachPaths = async (paths: string[]) => {
    if (paths.length === 0) return;
    setAttaching(true);
    setError(null);
    try {
      const attached: HubVaultAttachResponse[] = [];
      for (const path of paths) {
        const res = await fetch('/api/aurtistic/vault-attach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope,
            ...(scope === 'org' && orgSlug ? { orgSlug } : {}),
            relPath: path,
            ...(pinUnlockToken ? { pinUnlockToken } : {}),
            hubTheme: detectHubThemePayload(),
          }),
        });
        const data = (await res.json().catch(() => null)) as HubVaultAttachResponse | null;
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `Falha ao anexar "${path.split('/').pop() || path}".`);
        }
        attached.push(data);
      }

      if (attached.length > 0) {
        await onAttachSuccess(attached);
        setSelectedRelPaths([]);
        onClose();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao anexar arquivo(s) do cofre.');
    } finally {
      setAttaching(false);
    }
  };

  const handleFileClick = (file: HubVaultFileEntry) => {
    if (attaching) return;
    if (!allowMultiple) {
      void attachPaths([file.relPath]);
      return;
    }
    setSelectedRelPaths((prev) =>
      prev.includes(file.relPath) ? prev.filter((p) => p !== file.relPath) : [...prev, file.relPath]
    );
  };

  const filteredFolders = useMemo(() => {
    const folders = browseData?.folders || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) => f.name.toLowerCase().includes(q));
  }, [browseData?.folders, searchQuery]);

  const filteredFiles = useMemo(() => {
    const files = browseData?.files || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.name.toLowerCase().includes(q));
  }, [browseData?.files, searchQuery]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[220] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-gray-800 bg-gray-950/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-blue/20 border border-brand-blue/40 flex items-center justify-center text-brand-blue">
              <span className="material-symbols-outlined">cloud_sync</span>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">Servidor Aurtistic — Cofre de Mídia</h3>
              <p className="text-xs text-gray-400">
                Selecione arquivos do seu cofre pessoal ou das organizações autorizadas (até 500 MB para vídeos).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
            title="Fechar"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {/* Seletor de Escopos (Cofre Pessoal + Orgs) */}
        <div className="px-4 sm:px-6 py-3 border-b border-gray-800 bg-gray-900/70 flex flex-wrap items-center gap-2">
          {(browseData?.scopes || []).filter(isVisibleVaultScope).map((sc) => {
            const active = sc.scope === scope && (sc.scope === 'personal' || sc.orgSlug === orgSlug);
            return (
              <button
                key={`${sc.scope}:${sc.orgSlug || 'personal'}`}
                type="button"
                onClick={() => handleSelectScope(sc.scope, sc.orgSlug)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-2 ${
                  active
                    ? 'bg-brand-blue text-white border-brand-blue shadow-lg shadow-brand-blue/20'
                    : 'bg-gray-800/70 text-gray-300 border-gray-700 hover:border-gray-500 hover:text-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">
                  {sc.scope === 'personal' ? 'person' : 'groups'}
                </span>
                <span>{sc.label}</span>
                <span className="text-[10px] opacity-80">
                  ({formatBytes(sc.usedBytes)} / {formatBytes(sc.quotaBytes)})
                </span>
              </button>
            );
          })}
          <a
            href={`${aurtisticBase}/servidor`}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto text-xs text-brand-yellow hover:underline flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[15px]">open_in_new</span>
            Gerenciar no Aurtistic
          </a>
        </div>

        {/* Barra de Breadcrumbs + Busca + Filtro */}
        <div className="px-4 sm:px-6 py-3 border-b border-gray-800 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-gray-900/40">
          <div className="flex items-center gap-1 flex-wrap text-xs text-gray-300">
            {(browseData?.breadcrumbs || [{ label: 'Início', relPath: '' }]).map((crumb, idx, arr) => (
              <React.Fragment key={`${crumb.relPath}-${idx}`}>
                {idx > 0 && <span className="text-gray-600">/</span>}
                <button
                  type="button"
                  onClick={() => {
                    setPendingPinPath(null);
                    setSelectedRelPaths([]);
                    void fetchVault({ nextRelPath: crumb.relPath });
                  }}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    idx === arr.length - 1
                      ? 'text-white font-bold bg-gray-800'
                      : 'text-gray-400 hover:text-white hover:bg-gray-800/60'
                  }`}
                >
                  {crumb.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-52">
              <span className="material-symbols-outlined text-[16px] text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar nesta pasta..."
                className="w-full pl-8 pr-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-xs text-white placeholder:text-gray-500 outline-none focus:border-brand-blue"
              />
            </div>

            {(!acceptedKinds || acceptedKinds.length > 1) && (
              <select
                value={filterMimeGroup}
                onChange={(e) => {
                  const next = e.target.value as MimeFilterGroup;
                  setFilterOverride(next);
                  void fetchVault({ nextFilter: next });
                }}
                className="px-2.5 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-xs text-gray-200 outline-none focus:border-brand-blue"
              >
                <option value="all">Todos os formatos</option>
                <option value="image">Imagens</option>
                <option value="video">Vídeos</option>
                <option value="audio">Áudios</option>
                <option value="pdf">PDFs</option>
                <option value="3d">Modelos 3D</option>
                <option value="document">Documentos</option>
              </select>
            )}
          </div>
        </div>

        {/* Corpo Principal */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-brand-red/15 border border-brand-red/50 text-xs text-red-200 flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-brand-red">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Convite Parceria 10 GB */}
          {browseData?.needsPartnershipClaim ? (
            <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-blue/15 via-gray-900 to-brand-yellow/10 border border-brand-blue/40 flex flex-col items-center text-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-brand-yellow/20 border border-brand-yellow/40 flex items-center justify-center text-brand-yellow">
                <span className="material-symbols-outlined text-3xl">redeem</span>
              </div>
              <div className="max-w-lg space-y-1.5">
                <h4 className="text-base font-bold text-white">
                  Ative {browseData.offerQuotaGb || 10} GB Gratuitos (Parceria HUB × Aurtistic)
                </h4>
                <p className="text-xs text-gray-300 leading-relaxed">
                  Como membro do HUB LabDiv, você tem direito a um Cofre Pessoal de 10 GB no Servidor Aurtistic
                  para guardar vídeos de até 500 MB, modelos 3D, documentos e anexá-los direto nas suas publicações.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={claiming}
                  onClick={handleClaim10Gb}
                  className="px-5 py-2.5 rounded-xl bg-brand-blue hover:bg-brand-blue/85 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-brand-blue/25 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {claiming ? 'progress_activity' : 'bolt'}
                  </span>
                  {claiming ? 'Ativando 10 GB...' : 'Ativar 10 GB Gratuitos'}
                </button>
                <a
                  href={`${aurtisticBase}/servidor`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                  Acessar Servidor Aurtistic
                </a>
              </div>
            </div>
          ) : pendingPinPath !== null ? (
            /* Prompt inline de PIN (sem window.prompt) */
            <form
              onSubmit={handleSubmitPin}
              className="p-6 rounded-2xl bg-gray-800/60 border border-brand-yellow/40 flex flex-col items-center text-center gap-4 max-w-md mx-auto my-6"
            >
              <div className="w-12 h-12 rounded-2xl bg-brand-yellow/20 flex items-center justify-center text-brand-yellow">
                <span className="material-symbols-outlined text-2xl">lock</span>
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">Pasta Protegida por PIN</h4>
                <p className="text-xs text-gray-400 mt-1">
                  Informe o PIN da pasta <span className="text-gray-200 font-medium">{pendingPinPath || 'raiz'}</span> para visualizar e anexar arquivos.
                </p>
              </div>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Digite o PIN..."
                className="w-full px-4 py-2.5 bg-gray-900 border border-gray-700 rounded-xl text-center text-sm text-white outline-none focus:border-brand-yellow"
              />
              <div className="flex items-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setPendingPinPath(null);
                    setPinInput('');
                    setError(null);
                  }}
                  className="flex-1 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-xs font-semibold text-gray-300"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={loading || !pinInput.trim()}
                  className="flex-1 py-2 rounded-xl bg-brand-yellow text-gray-900 hover:bg-brand-yellow/90 disabled:opacity-50 text-xs font-bold"
                >
                  {loading ? 'Verificando...' : 'Desbloquear'}
                </button>
              </div>
            </form>
          ) : loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-gray-400">
              <span className="material-symbols-outlined text-3xl animate-spin text-brand-blue">progress_activity</span>
              <span className="text-xs font-medium">Carregando arquivos do Servidor Aurtistic...</span>
            </div>
          ) : (
            <>
              {/* Pastas */}
              {filteredFolders.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Pastas</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                    {filteredFolders.map((folder) => (
                      <button
                        key={folder.relPath}
                        type="button"
                        onClick={() => handleOpenFolder(folder)}
                        className="p-3 rounded-xl bg-gray-800/60 hover:bg-gray-800 border border-gray-700/70 hover:border-brand-blue/50 flex items-center gap-2.5 text-left transition-all"
                      >
                        <span className="material-symbols-outlined text-brand-yellow text-xl shrink-0">
                          {folder.hasPin && folder.isLocked ? 'folder_lock' : 'folder'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{folder.name}</div>
                          {typeof folder.itemCount === 'number' && (
                            <div className="text-[10px] text-gray-400">{folder.itemCount} itens</div>
                          )}
                        </div>
                        {folder.hasPin && (
                          <span className="material-symbols-outlined text-[14px] text-brand-yellow shrink-0">
                            {folder.isLocked ? 'lock' : 'lock_open'}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Arquivos */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Arquivos ({filteredFiles.length})
                </h4>
                {filteredFiles.length === 0 ? (
                  <div className="py-12 rounded-2xl border border-dashed border-gray-800 flex flex-col items-center justify-center text-gray-500 gap-2">
                    <span className="material-symbols-outlined text-3xl">folder_open</span>
                    <span className="text-xs">Nenhum arquivo encontrado nesta pasta para este filtro.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {filteredFiles.map((file) => {
                      const isSelected = selectedRelPaths.includes(file.relPath);
                      return (
                        <button
                          key={file.relPath}
                          type="button"
                          disabled={attaching}
                          onClick={() => handleFileClick(file)}
                          className={`group p-3 rounded-xl border text-left transition-all flex items-center gap-3 ${
                            isSelected
                              ? 'bg-brand-blue/20 border-brand-blue ring-1 ring-brand-blue'
                              : 'bg-gray-800/50 hover:bg-gray-800 border-gray-700/70 hover:border-brand-blue/50'
                          }`}
                        >
                          {file.thumbUrl ? (
                            <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-gray-950 shrink-0 border border-gray-700">
                              <Image
                                src={file.thumbUrl}
                                alt={file.name}
                                fill
                                unoptimized
                                className="object-cover"
                              />
                            </div>
                          ) : (
                            <div className="w-12 h-12 rounded-lg bg-gray-900 border border-gray-700 flex items-center justify-center text-brand-blue shrink-0">
                              <span className="material-symbols-outlined text-2xl">{getFileIcon(file)}</span>
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-white truncate" title={file.name}>
                              {file.name}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-gray-400">
                              <span>{formatBytes(file.sizeBytes)}</span>
                              {file.isPublishedCc && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                                  CC BY 4.0
                                </span>
                              )}
                            </div>
                          </div>

                          {allowMultiple ? (
                            <span
                              className={`material-symbols-outlined text-[20px] shrink-0 ${
                                isSelected ? 'text-brand-blue' : 'text-gray-500 group-hover:text-gray-300'
                              }`}
                            >
                              {isSelected ? 'check_box' : 'check_box_outline_blank'}
                            </span>
                          ) : (
                            <span className="material-symbols-outlined text-[18px] text-gray-500 group-hover:text-brand-blue shrink-0">
                              attach_file
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Rodapé para seleção múltipla / status */}
        <div className="px-4 sm:px-6 py-3 border-t border-gray-800 bg-gray-950/60 flex items-center justify-between gap-3">
          <span className="text-[11px] text-gray-400">
            {attaching
              ? 'Preparando mídia e gerando prévia segura...'
              : allowMultiple
                ? `${selectedRelPaths.length} arquivo(s) selecionado(s)`
                : 'Clique em um arquivo para anexá-lo imediatamente'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs font-semibold text-gray-300"
            >
              Cancelar
            </button>
            {allowMultiple && (
              <button
                type="button"
                disabled={attaching || selectedRelPaths.length === 0}
                onClick={() => void attachPaths(selectedRelPaths)}
                className="px-4 py-1.5 rounded-lg bg-brand-blue hover:bg-brand-blue/85 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">
                  {attaching ? 'progress_activity' : 'attach_file'}
                </span>
                Anexar Selecionados ({selectedRelPaths.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
