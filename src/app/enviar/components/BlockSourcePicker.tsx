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

import React, { useMemo, useState } from 'react';
import imageCompression from 'browser-image-compression';
import { CloudinaryUploader } from './blocks/CloudinaryUploader';
import { usePendingUploadsStore } from '@/store/usePendingUploadsStore';
import { AurtisticVaultPickerModal, type VaultAcceptedKind } from './AurtisticVaultPickerModal';
import type {
  DriveProviderPlugin,
  HubVaultAttachResponse,
  HubVaultDetectedBlockType,
} from '@/lib/aurtistic-union-contracts';

export type SourceTabKind = 'local' | 'drive' | 'aurtistic_vault';

export interface LocalSelectedAsset {
  origin: 'local';
  url: string;
  file: File;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  detectedBlockType: HubVaultDetectedBlockType;
}

export interface DriveSelectedAsset {
  origin: 'drive';
  url: string;
  rawUrl: string;
  title?: string;
  mimeType?: string;
  isFolder: boolean;
  detectedBlockType: HubVaultDetectedBlockType;
}

export interface VaultSelectedAsset {
  origin: 'aurtistic_vault';
  url: string;
  previewUrl: string;
  posterUrl?: string | null;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  detectedBlockType: HubVaultDetectedBlockType;
  ccAssetId?: string;
  storageKind: 'cloudinary' | 'edge_permanent';
  status: 'draft_staged' | 'published_cc';
}

export type BlockSourceSelection =
  | { origin: 'local'; assets: LocalSelectedAsset[] }
  | { origin: 'drive'; asset: DriveSelectedAsset }
  | { origin: 'aurtistic_vault'; assets: VaultSelectedAsset[] };

export interface BlockSourcePickerProps {
  acceptedKinds?: VaultAcceptedKind[];
  allowMultiple?: boolean;
  initialTab?: SourceTabKind;
  defaultAccept?: string;
  resourceType?: 'auto' | 'raw' | 'image' | 'video';
  drivePlugin?: DriveProviderPlugin;
  compact?: boolean;
  label?: string;
  onSelect: (selection: BlockSourceSelection) => void | Promise<void>;
}

const MAX_LOCAL_FILE_BYTES = 10 * 1024 * 1024;

export function detectLocalFileBlockType(file: File): HubVaultDetectedBlockType {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'aac'].includes(ext)) return 'audio';
  if (['glb', 'gltf'].includes(ext) || mime.startsWith('model/')) return '3d_object';
  if (['md', 'txt'].includes(ext)) return 'text';
  return 'file_viewer';
}

function inferResourceTypeForFile(file: File, fallback: 'auto' | 'raw' | 'image' | 'video'): 'auto' | 'raw' | 'image' | 'video' {
  if (fallback !== 'auto') return fallback;
  const kind = detectLocalFileBlockType(file);
  if (kind === 'image') return 'image';
  if (kind === 'video') return 'video';
  if (kind === 'pdf' || kind === '3d_object' || kind === 'file_viewer') return 'raw';
  return 'auto';
}

function buildAcceptString(acceptedKinds?: VaultAcceptedKind[], defaultAccept?: string): string {
  if (defaultAccept) return defaultAccept;
  if (!acceptedKinds || acceptedKinds.length === 0) {
    return 'image/*,video/*,audio/*,.pdf,.glb,.gltf,.md,.txt,.docx,.pptx,.zip,.tex';
  }
  const tokens: string[] = [];
  for (const kind of acceptedKinds) {
    if (kind === 'image') tokens.push('image/*');
    else if (kind === 'video') tokens.push('video/*,image/gif');
    else if (kind === 'audio') tokens.push('audio/*');
    else if (kind === 'pdf') tokens.push('.pdf,application/pdf');
    else if (kind === '3d_object') tokens.push('.glb,.gltf');
    else if (kind === 'document') tokens.push('.md,.txt,.docx,.doc,.pptx,.ppt,.xlsx,.csv,.zip,.tex');
  }
  return Array.from(new Set(tokens)).join(',');
}

export interface NormalizedGoogleDriveResult {
  normalizedUrl: string;
  isFolder: boolean;
  isEmbeddable: boolean;
  kindLabel: string;
  detectedBlockType: HubVaultDetectedBlockType;
}

export function normalizeGoogleDriveUrl(
  rawUrl: string,
  hintedKinds?: VaultAcceptedKind[],
  hintedName?: string
): NormalizedGoogleDriveResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      normalizedUrl: '',
      isFolder: false,
      isEmbeddable: false,
      kindLabel: 'Link do Google Drive',
      detectedBlockType: 'drive',
    };
  }

  let normalizedUrl = trimmed;
  let isFolder = false;
  let isEmbeddable = false;
  let kindLabel = 'Google Drive';

  const folderMatch = trimmed.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)/i);
  const fileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  const openIdMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  const docsMatch = trimmed.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
  const slidesMatch = trimmed.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
  const sheetsMatch = trimmed.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);

  if (folderMatch) {
    normalizedUrl = `https://drive.google.com/drive/folders/${folderMatch[1]}`;
    isFolder = true;
    kindLabel = 'Pasta do Google Drive';
  } else if (fileMatch) {
    normalizedUrl = `https://drive.google.com/file/d/${fileMatch[1]}/preview`;
    isEmbeddable = true;
    kindLabel = 'Arquivo do Google Drive';
  } else if (openIdMatch) {
    normalizedUrl = `https://drive.google.com/file/d/${openIdMatch[1]}/preview`;
    isEmbeddable = true;
    kindLabel = 'Arquivo do Google Drive';
  } else if (docsMatch) {
    normalizedUrl = `https://docs.google.com/document/d/${docsMatch[1]}/preview`;
    isEmbeddable = true;
    kindLabel = 'Google Docs';
  } else if (slidesMatch) {
    normalizedUrl = `https://docs.google.com/presentation/d/${slidesMatch[1]}/embed`;
    isEmbeddable = true;
    kindLabel = 'Google Slides';
  } else if (sheetsMatch) {
    normalizedUrl = `https://docs.google.com/spreadsheets/d/${sheetsMatch[1]}/preview`;
    isEmbeddable = true;
    kindLabel = 'Google Sheets';
  }

  let detectedBlockType: HubVaultDetectedBlockType = 'drive';
  if (!isFolder) {
    const checkStr = `${trimmed} ${hintedName || ''}`.toLowerCase();
    if (/\.pdf(\?|$|\s)/i.test(checkStr)) detectedBlockType = 'pdf';
    else if (/\.(png|jpe?g|webp|gif|svg|avif)(\?|$|\s)/i.test(checkStr)) detectedBlockType = 'image';
    else if (/\.(mp4|webm|mov|m4v)(\?|$|\s)/i.test(checkStr)) detectedBlockType = 'video';
    else if (hintedKinds?.length === 1) {
      const k = hintedKinds[0];
      if (k === 'pdf' || k === 'image' || k === 'video' || k === 'audio' || k === '3d_object') {
        detectedBlockType = k;
      }
    }
  }

  return {
    normalizedUrl,
    isFolder,
    isEmbeddable,
    kindLabel,
    detectedBlockType,
  };
}

export function BlockSourcePicker({
  acceptedKinds,
  allowMultiple = false,
  initialTab = 'local',
  defaultAccept,
  resourceType = 'auto',
  drivePlugin,
  compact = false,
  label,
  onSelect,
}: BlockSourcePickerProps) {
  const [activeTab, setActiveTab] = useState<SourceTabKind>(initialTab);
  const [isVaultOpen, setIsVaultOpen] = useState(initialTab === 'aurtistic_vault');
  const [driveInput, setDriveInput] = useState('');
  const [driveTitle, setDriveTitle] = useState('');
  const [localError, setLocalError] = useState('');
  const [isCompressingMulti, setIsCompressingMulti] = useState(false);

  const setPendingFile = usePendingUploadsStore((state) => state.setPendingFile);
  const acceptStr = useMemo(() => buildAcceptString(acceptedKinds, defaultAccept), [acceptedKinds, defaultAccept]);
  const normalizedDrive = useMemo(
    () => normalizeGoogleDriveUrl(driveInput, acceptedKinds, driveTitle),
    [driveInput, acceptedKinds, driveTitle]
  );

  const handleSingleCloudinarySuccess = async (localUrl: string) => {
    const pending = usePendingUploadsStore.getState().pendingFiles[localUrl];
    const file = pending?.file;
    if (!file) {
      await onSelect({
        origin: 'local',
        assets: [
          {
            origin: 'local',
            url: localUrl,
            file: new File([], 'arquivo'),
            fileName: 'arquivo',
            mimeType: 'application/octet-stream',
            sizeBytes: 0,
            detectedBlockType:
              acceptedKinds?.length === 1 && acceptedKinds[0] !== 'document' ? acceptedKinds[0] : 'file_viewer',
          },
        ],
      });
      return;
    }

    await onSelect({
      origin: 'local',
      assets: [
        {
          origin: 'local',
          url: localUrl,
          file,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          detectedBlockType: detectLocalFileBlockType(file),
        },
      ],
    });
  };

  const handleMultipleLocalFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    setLocalError('');
    const oversized = fileList.find((f) => f.size > MAX_LOCAL_FILE_BYTES);
    if (oversized) {
      setLocalError(
        `"${oversized.name}" excede 10 MB para upload direto. Para arquivos maiores (até 500 MB), use a aba Servidor Aurtistic.`
      );
      return;
    }

    setIsCompressingMulti(true);
    try {
      const assets: LocalSelectedAsset[] = [];
      for (const file of fileList) {
        let processed = file;
        if (file.type.startsWith('image/') && file.type !== 'image/gif') {
          try {
            const compressed = await imageCompression(file, {
              maxSizeMB: 1,
              maxWidthOrHeight: 1920,
              useWebWorker: true,
            });
            processed = new File([compressed], file.name, { type: compressed.type || file.type });
          } catch {
            // Usa arquivo original se compressão falhar
          }
        }
        const localUrl = URL.createObjectURL(processed);
        const inferredType = inferResourceTypeForFile(processed, resourceType);
        setPendingFile(localUrl, processed, inferredType);
        assets.push({
          origin: 'local',
          url: localUrl,
          file: processed,
          fileName: processed.name,
          mimeType: processed.type || 'application/octet-stream',
          sizeBytes: processed.size,
          detectedBlockType: detectLocalFileBlockType(processed),
        });
      }
      await onSelect({ origin: 'local', assets });
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Falha ao processar arquivos locais.');
    } finally {
      setIsCompressingMulti(false);
    }
  };

  const handleConfirmDrive = async () => {
    if (!normalizedDrive.normalizedUrl) return;
    await onSelect({
      origin: 'drive',
      asset: {
        origin: 'drive',
        url: normalizedDrive.normalizedUrl,
        rawUrl: driveInput.trim(),
        ...(driveTitle.trim() ? { title: driveTitle.trim() } : {}),
        isFolder: normalizedDrive.isFolder,
        detectedBlockType: normalizedDrive.detectedBlockType,
      },
    });
  };

  const handleDrivePluginOpen = async () => {
    if (!drivePlugin?.isPickerConfigured || !drivePlugin.openPicker) return;
    const picked = await drivePlugin.openPicker(acceptedKinds || []);
    if (!picked?.url) return;
    setDriveInput(picked.url);
    if (picked.name) setDriveTitle(picked.name);
    const norm = normalizeGoogleDriveUrl(picked.url, acceptedKinds, picked.name);
    await onSelect({
      origin: 'drive',
      asset: {
        origin: 'drive',
        url: norm.normalizedUrl,
        rawUrl: picked.url,
        title: picked.name,
        mimeType: picked.mimeType,
        isFolder: norm.isFolder,
        detectedBlockType: norm.detectedBlockType,
      },
    });
  };

  const handleVaultAttachSuccess = async (responses: HubVaultAttachResponse[]) => {
    const assets: VaultSelectedAsset[] = responses.map((item) => ({
      origin: 'aurtistic_vault',
      url: item.url,
      previewUrl: item.previewUrl,
      posterUrl: item.posterUrl,
      mimeType: item.mimeType,
      fileName: item.fileName,
      sizeBytes: item.sizeBytes,
      detectedBlockType: item.detectedBlockType,
      ccAssetId: item.ccAssetId,
      storageKind: item.storageKind,
      status: item.status,
    }));
    await onSelect({ origin: 'aurtistic_vault', assets });
  };

  return (
    <div
      className={`w-full flex flex-col gap-3 ${compact ? '' : 'max-w-xl mx-auto'}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Abas de Origem */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-gray-950/70 border border-gray-800">
        <button
          type="button"
          onClick={() => setActiveTab('local')}
          className={`px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'local'
              ? 'bg-brand-blue text-white shadow'
              : 'text-gray-400 hover:text-white hover:bg-gray-800/60'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]">computer</span>
          <span className="truncate">Computador Local</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('drive')}
          className={`px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'drive'
              ? 'bg-brand-yellow text-gray-900 shadow'
              : 'text-gray-400 hover:text-white hover:bg-gray-800/60'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]">add_to_drive</span>
          <span className="truncate">Google Drive</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('aurtistic_vault');
            setIsVaultOpen(true);
          }}
          className={`px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'aurtistic_vault'
              ? 'bg-emerald-500 text-gray-950 shadow'
              : 'text-gray-400 hover:text-white hover:bg-gray-800/60'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]">cloud_sync</span>
          <span className="truncate">Servidor Aurtistic</span>
        </button>
      </div>

      {/* Conteúdo da Aba: Computador Local */}
      {activeTab === 'local' && (
        <div className="flex flex-col items-center gap-2">
          {!allowMultiple ? (
            <CloudinaryUploader
              accept={acceptStr}
              label={label || 'Selecionar do Computador'}
              icon="upload_file"
              resourceType={resourceType}
              onUploadSuccess={(url) => void handleSingleCloudinarySuccess(url)}
            />
          ) : (
            <div className="flex flex-col items-center gap-1.5 w-full mt-1">
              <label
                className={`flex items-center gap-2 px-4 py-2.5 ${
                  isCompressingMulti
                    ? 'bg-brand-blue/50 cursor-wait'
                    : 'bg-brand-blue hover:bg-brand-blue/85 cursor-pointer'
                } text-white text-xs sm:text-sm font-bold rounded-lg transition-colors shadow-lg shadow-brand-blue/20`}
              >
                <span className={`material-symbols-outlined ${isCompressingMulti ? 'animate-spin' : ''}`}>
                  {isCompressingMulti ? 'progress_activity' : 'upload_file'}
                </span>
                {isCompressingMulti ? 'Processando arquivos...' : label || 'Selecionar Arquivo(s) do Computador'}
                <input
                  type="file"
                  multiple
                  accept={acceptStr}
                  disabled={isCompressingMulti}
                  className="hidden"
                  onChange={handleMultipleLocalFiles}
                />
              </label>
              <span className="text-[10px] text-gray-400 uppercase tracking-widest text-center">
                Múltiplos arquivos permitidos (até 10 MB por arquivo)
              </span>
              {localError && <span className="text-xs text-brand-red font-semibold text-center">{localError}</span>}
            </div>
          )}
        </div>
      )}

      {/* Conteúdo da Aba: Google Drive */}
      {activeTab === 'drive' && (
        <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-gray-900/70 border border-brand-yellow/30">
          <div className="p-2.5 rounded-lg bg-brand-yellow/10 border border-brand-yellow/30 text-[11px] text-amber-100 flex items-start gap-2">
            <span className="material-symbols-outlined text-[16px] text-brand-yellow shrink-0 mt-0.5">info</span>
            <span>
              Garanta que no Google Drive o compartilhamento esteja como{' '}
              <strong>&apos;Qualquer pessoa com o link pode ver&apos;</strong>.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={driveInput}
              onChange={(e) => setDriveInput(e.target.value)}
              placeholder="Cole o link do Google Drive, Docs, Slides ou Sheets..."
              className="flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-xs text-white placeholder:text-gray-500 outline-none focus:border-brand-yellow"
            />
            {drivePlugin?.isPickerConfigured && drivePlugin.openPicker && (
              <button
                type="button"
                onClick={() => void handleDrivePluginOpen()}
                className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]">folder_shared</span>
                Google Picker
              </button>
            )}
          </div>

          {normalizedDrive.normalizedUrl && (
            <div className="rounded-xl overflow-hidden border border-gray-700 bg-gray-950/70">
              <div className="px-3 py-2 border-b border-gray-800 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-brand-yellow flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[15px]">
                    {normalizedDrive.isFolder ? 'folder_zip' : 'preview'}
                  </span>
                  {normalizedDrive.kindLabel}
                </span>
                <span className="text-[10px] text-gray-400 truncate max-w-[220px]">
                  {normalizedDrive.normalizedUrl}
                </span>
              </div>

              {normalizedDrive.isEmbeddable ? (
                <iframe
                  src={normalizedDrive.normalizedUrl}
                  title="Prévia Google Drive"
                  className="w-full h-44 border-0 bg-gray-900"
                />
              ) : (
                <div className="p-4 flex items-center justify-center gap-2 text-xs text-gray-300">
                  <span className="material-symbols-outlined text-brand-yellow">folder_zip</span>
                  <span>Link normalizado pronto para anexar ao bloco</span>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!normalizedDrive.normalizedUrl}
            onClick={() => void handleConfirmDrive()}
            className="w-full py-2 rounded-lg bg-brand-yellow hover:bg-brand-yellow/90 disabled:opacity-40 text-gray-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            Usar Link do Google Drive
          </button>
        </div>
      )}

      {/* Conteúdo da Aba: Servidor Aurtistic */}
      {activeTab === 'aurtistic_vault' && (
        <div className="p-4 rounded-xl bg-gray-900/70 border border-emerald-500/30 flex flex-col items-center text-center gap-2.5">
          <span className="material-symbols-outlined text-3xl text-emerald-400">cloud_sync</span>
          <p className="text-xs text-gray-300">
            Navegue pelo seu Cofre Pessoal (10 GB) ou pastas das organizações autorizadas no Servidor Aurtistic.
          </p>
          <button
            type="button"
            onClick={() => setIsVaultOpen(true)}
            className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-gray-950 text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">folder_open</span>
            Abrir Navegador do Cofre Aurtistic
          </button>
        </div>
      )}

      <AurtisticVaultPickerModal
        isOpen={isVaultOpen}
        onClose={() => setIsVaultOpen(false)}
        acceptedKinds={acceptedKinds}
        allowMultiple={allowMultiple}
        onAttachSuccess={handleVaultAttachSuccess}
      />
    </div>
  );
}
