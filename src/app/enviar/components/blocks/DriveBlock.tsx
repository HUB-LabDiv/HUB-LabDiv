/*!
 * Hub de Comunicação Científica Lab-Div V3.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 * * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 * * Este programa é distribuído na esperança de que seja útil, mas SEM
 * QUALQUER GARANTIA; sem mesmo a garantia implícita de COMERCIALIZAÇÃO
 * ou ADEQUAÇÃO A UM DETERMINADO FIM.
 */

import React, { useState } from 'react';
import { Block } from '@/app/enviar/schema';
import { useSubmissionStore } from '@/store/useSubmissionStore';
import { BlockSourcePicker, normalizeGoogleDriveUrl, type BlockSourceSelection } from '../BlockSourcePicker';

export default function DriveBlock({ block, isActive }: { block: Block; isActive: boolean }) {
    const { updateBlock } = useSubmissionStore();
    const [showReplacePicker, setShowReplacePicker] = useState(false);

    const driveUrl = block.content.url || '';
    const isVaultAsset = block.content.origin === 'aurtistic_vault' || Boolean(block.content.ccAssetId);
    const normalized = normalizeGoogleDriveUrl(driveUrl);

    const handleSourceSelect = (selection: BlockSourceSelection) => {
        if (selection.origin === 'drive') {
            updateBlock(block.id, {
                url: selection.asset.url,
                storageKind: 'drive',
                origin: 'drive',
                ccAssetId: undefined,
                status: undefined,
                previewUrl: undefined,
                fileName: selection.asset.title || undefined,
            });
        } else if (selection.origin === 'aurtistic_vault' && selection.assets[0]) {
            const asset = selection.assets[0];
            updateBlock(block.id, {
                url: asset.previewUrl || asset.url,
                previewUrl: asset.previewUrl,
                fileName: asset.fileName,
                mimeType: asset.mimeType,
                sizeBytes: asset.sizeBytes,
                ccAssetId: asset.ccAssetId,
                storageKind: asset.storageKind,
                status: asset.status,
                origin: 'aurtistic_vault',
            });
        } else if (selection.origin === 'local' && selection.assets[0]) {
            const asset = selection.assets[0];
            updateBlock(block.id, {
                url: asset.url,
                fileName: asset.fileName,
                mimeType: asset.mimeType,
                sizeBytes: asset.sizeBytes,
                storageKind: 'local',
                origin: 'local',
                ccAssetId: undefined,
                status: undefined,
                previewUrl: undefined,
            });
        }
        setShowReplacePicker(false);
    };

    const handleClear = () => {
        updateBlock(block.id, {
            url: '',
            ccAssetId: undefined,
            status: undefined,
            previewUrl: undefined,
            storageKind: undefined,
            origin: undefined,
        });
    };

    return (
        <div className="flex flex-col gap-4">
            {!driveUrl ? (
                <div className="w-full min-h-[12rem] border-2 border-dashed border-brand-yellow/30 rounded-xl flex flex-col items-center justify-center text-gray-300 transition-colors bg-brand-yellow/10 p-6">
                    <span className="material-symbols-outlined text-4xl mb-2">folder_zip</span>
                    <span className="text-sm font-medium mb-2">Google Drive ou Arquivo Externo</span>
                    <p className="text-xs text-center text-gray-300 mb-4 max-w-sm">
                        Anexe pastas ou documentos do Google Drive, ou envie diretamente pelo Servidor Aurtistic (10 GB grátis).
                    </p>

                    <BlockSourcePicker
                        initialTab="drive"
                        acceptedKinds={['document', 'pdf', 'image', 'video', 'audio', '3d_object']}
                        onSelect={handleSourceSelect}
                    />
                </div>
            ) : (
                <div className="flex flex-col gap-2">
                    {isVaultAsset && (
                        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200">
                            <span className="flex items-center gap-1.5 font-semibold">
                                <span className="material-symbols-outlined text-[14px]">cloud_done</span>
                                Servidor Aurtistic {block.content.fileName ? `• ${block.content.fileName}` : ''}
                            </span>
                            <span className="uppercase tracking-wider text-[10px] font-bold">
                                {block.content.status === 'published_cc' ? 'CC BY 4.0' : 'Staging CC'}
                            </span>
                        </div>
                    )}

                    <div className="relative group rounded-xl overflow-hidden bg-gray-900 border border-brand-yellow/30">
                        {normalized.isEmbeddable ? (
                            <div className="flex flex-col">
                                <iframe
                                    src={normalized.normalizedUrl}
                                    title={block.content.fileName || normalized.kindLabel}
                                    className="w-full h-72 border-0 bg-gray-950"
                                />
                                <div className="px-4 py-2.5 bg-gray-950/80 border-t border-gray-800 flex items-center justify-between">
                                    <span className="text-xs font-semibold text-brand-yellow">{normalized.kindLabel}</span>
                                    <a
                                        href={driveUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-xs text-gray-300 hover:text-white underline decoration-brand-yellow underline-offset-4"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        Abrir em nova aba
                                    </a>
                                </div>
                            </div>
                        ) : (
                            <div className="w-full h-48 flex flex-col items-center justify-center text-gray-400 bg-brand-yellow/10">
                                <span className="material-symbols-outlined text-4xl mb-2 text-gray-200">folder_zip</span>
                                <span className="text-sm font-bold uppercase tracking-widest text-gray-200 mb-2">
                                    {block.content.fileName || normalized.kindLabel || 'Pasta do Google Drive'}
                                </span>
                                <a
                                    href={driveUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs hover:text-white transition-colors underline decoration-brand-yellow underline-offset-4"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    Acessar Roteiros / Arquivos Originais
                                </a>
                            </div>
                        )}

                        {isActive && (
                            <div className="absolute top-2 right-2 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowReplacePicker((v) => !v);
                                    }}
                                    className="p-2 bg-brand-blue/90 hover:bg-brand-blue text-white rounded-lg transition-colors backdrop-blur-sm shadow-xl"
                                    title="Alterar Origem"
                                >
                                    <span className="material-symbols-outlined text-sm">edit</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleClear();
                                    }}
                                    className="p-2 bg-gray-900/80 hover:bg-brand-red text-white rounded-lg transition-colors backdrop-blur-sm shadow-xl"
                                    title="Remover Link"
                                >
                                    <span className="material-symbols-outlined text-sm">delete</span>
                                </button>
                            </div>
                        )}
                    </div>

                    {showReplacePicker && (
                        <div className="p-4 rounded-xl bg-gray-900/90 border border-gray-700">
                            <BlockSourcePicker
                                compact
                                initialTab="drive"
                                acceptedKinds={['document', 'pdf', 'image', 'video', 'audio', '3d_object']}
                                onSelect={handleSourceSelect}
                            />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
