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

import React, { useState } from 'react';
import { Block } from '@/app/enviar/schema';
import { useSubmissionStore } from '@/store/useSubmissionStore';
import { usePendingUploadsStore } from '@/store/usePendingUploadsStore';
import { BlockAccessibilityFields } from './BlockAccessibilityFields';
import { BlockSourcePicker, type BlockSourceSelection } from '../BlockSourcePicker';

export default function Model3DBlock({ block, isActive }: { block: Block; isActive: boolean }) {
    const { updateBlock } = useSubmissionStore();
    const pendingFiles = usePendingUploadsStore((state) => state.pendingFiles);
    const [showReplacePicker, setShowReplacePicker] = useState(false);

    const modelUrl = block.content.url || '';
    const caption = block.content.caption || '';
    const altText = block.content.altText || '';
    const isVaultAsset = block.content.origin === 'aurtistic_vault' || Boolean(block.content.ccAssetId);

    const isOrphaned = modelUrl.startsWith('blob:') && !pendingFiles[modelUrl];
    const isDriveFolder = modelUrl.includes('drive.google') && modelUrl.includes('/folders/');
    const isDriveEmbed = modelUrl.includes('drive.google.com/file/d/') || modelUrl.includes('docs.google.com/');

    const handleSourceSelect = (selection: BlockSourceSelection) => {
        if (selection.origin === 'local' && selection.assets[0]) {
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
        } else if (selection.origin === 'drive') {
            updateBlock(block.id, {
                url: selection.asset.url,
                storageKind: 'drive',
                origin: 'drive',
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
        <div className="flex flex-col gap-4 w-full">
            {!modelUrl ? (
                <div className="w-full min-h-[16rem] border-2 border-dashed border-brand-yellow/30 rounded-xl flex flex-col items-center justify-center text-gray-300 transition-colors bg-brand-yellow/5 p-6">
                    <span className="material-symbols-outlined text-4xl mb-2 text-brand-yellow">view_in_ar</span>
                    <span className="text-sm font-medium mb-4">Adicione um Modelo 3D (.glb, .gltf ou Link)</span>

                    <BlockSourcePicker
                        acceptedKinds={['3d_object']}
                        resourceType="raw"
                        label="Upload de Modelo 3D"
                        onSelect={handleSourceSelect}
                    />

                    <div className="flex items-center gap-4 w-3/4 mt-4 opacity-50">
                        <div className="flex-1 h-px bg-brand-yellow/50"></div>
                        <span className="text-xs uppercase tracking-widest font-bold">OU</span>
                        <div className="flex-1 h-px bg-brand-yellow/50"></div>
                    </div>

                    <input 
                        type="url" 
                        placeholder="Cole o link do Sketchfab ou URL direta (.glb/.gltf)..."
                        className="mt-4 px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg outline-none focus:border-brand-yellow text-white text-sm w-3/4 text-center transition-colors hover:border-brand-yellow/50 font-sans"
                        value={modelUrl}
                        onChange={(e) => updateBlock(block.id, { url: e.target.value })}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ) : (
                <div className="flex flex-col gap-3 w-full">
                    {/* Alerta de Modelo 3D Expirado */}
                    {isOrphaned && (
                        <div className="p-3 bg-brand-red/15 border border-brand-red/60 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-pulse">
                            <div className="flex items-center gap-2.5">
                                <span className="material-symbols-outlined text-brand-red text-2xl shrink-0">error</span>
                                <div className="flex flex-col">
                                    <span className="text-xs font-black text-brand-red uppercase tracking-wider">Modelo 3D Expirado / Erro de Envio</span>
                                    <span className="text-[11px] text-gray-200">O arquivo 3D local expirou da sessão. Reenvie o arquivo para publicar.</span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowReplacePicker(true);
                                    }}
                                    className="px-3 py-1.5 bg-brand-blue hover:bg-brand-blue/85 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1"
                                >
                                    <span className="material-symbols-outlined text-[15px]">sync</span>
                                    Reenviar 3D
                                </button>
                                <button
                                    type="button"
                                    onClick={handleClear}
                                    className="px-2.5 py-1.5 bg-brand-red/20 hover:bg-brand-red text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1"
                                    title="Remover Modelo 3D"
                                >
                                    <span className="material-symbols-outlined text-[16px]">delete</span>
                                </button>
                            </div>
                        </div>
                    )}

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

                    <div className={`relative group rounded-xl overflow-hidden bg-gray-900 border ${isOrphaned ? 'border-brand-red ring-2 ring-brand-red/30' : 'border-brand-yellow/30'} p-2 flex flex-col items-center justify-center min-h-[400px]`}>
                        <div className="absolute top-4 right-4 flex gap-2 z-10 opacity-0 group-hover:opacity-100 transition-opacity">
                            {isActive && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowReplacePicker((v) => !v);
                                    }}
                                    className="p-2 bg-brand-blue/90 hover:bg-brand-blue text-white rounded-lg transition-colors backdrop-blur-sm"
                                    title="Substituir Modelo 3D"
                                >
                                    <span className="material-symbols-outlined text-sm">refresh</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleClear();
                                }}
                                className="p-2 bg-gray-900/80 hover:bg-brand-red text-white rounded-lg transition-colors backdrop-blur-sm"
                                title="Remover Modelo 3D"
                            >
                                <span className="material-symbols-outlined text-sm">delete</span>
                            </button>
                        </div>

                        {isDriveFolder ? (
                            <div className="w-full h-[400px] flex flex-col items-center justify-center text-gray-400 bg-gray-800/30 rounded-lg">
                                <span className="material-symbols-outlined text-4xl mb-2 text-brand-yellow">folder_zip</span>
                                <span className="text-sm font-bold uppercase tracking-widest text-gray-200 mb-2">Pasta do Google Drive</span>
                                <a href={modelUrl} target="_blank" rel="noopener noreferrer" className="text-xs hover:text-white transition-colors underline decoration-brand-yellow underline-offset-4">Acessar Materiais</a>
                            </div>
                        ) : isDriveEmbed ? (
                            <iframe
                                src={modelUrl}
                                title={caption || altText || 'Modelo 3D no Google Drive'}
                                className="w-full h-[400px] border-0 rounded-lg"
                            />
                        ) : modelUrl.includes('sketchfab.com') ? (
                            <iframe 
                                title={caption || altText || "Sketchfab 3D Model"}
                                src={modelUrl.includes('/embed') ? modelUrl : `${modelUrl}/embed`}
                                className="w-full h-[400px] border-0 rounded-lg"
                                allow="autoplay; fullscreen; xr-spatial-tracking"
                                allowFullScreen
                            />
                        ) : (
                            <div className="w-full h-[400px] flex items-center justify-center bg-background-dark/20 rounded-lg border border-gray-800">
                                {/* @ts-expect-error model-viewer custom element */}
                                <model-viewer 
                                    src={modelUrl} 
                                    alt={altText || caption || 'Modelo 3D Interativo'}
                                    aria-label={altText || caption || 'Visualizador de Modelo 3D Interativo'}
                                    auto-rotate="true" 
                                    camera-controls="true" 
                                    ar="true"
                                    style={{ width: '100%', height: '100%' }}
                                >
                                {/* @ts-expect-error model-viewer custom element */}
                                </model-viewer>
                            </div>
                        )}
                    </div>

                    {showReplacePicker && (
                        <div className="p-4 rounded-xl bg-gray-900/90 border border-gray-700">
                            <BlockSourcePicker
                                compact
                                acceptedKinds={['3d_object']}
                                resourceType="raw"
                                label="Substituir Modelo 3D"
                                onSelect={handleSourceSelect}
                            />
                        </div>
                    )}

                    {/* Exibição da legenda se não estiver ativo */}
                    {caption && !isActive && (
                        <p className="text-xs text-gray-400 text-center italic mt-1 font-sans">
                            {caption}
                        </p>
                    )}
                </div>
            )}

            {/* Painel Padronizado de Acessibilidade e Legenda para o Modelo 3D */}
            <BlockAccessibilityFields
                caption={caption}
                altText={altText}
                onCaptionChange={(val) => updateBlock(block.id, { caption: val })}
                onAltTextChange={(val) => updateBlock(block.id, { altText: val })}
                captionLabel="Legenda / Descrição do Modelo 3D"
                captionPlaceholder="Ex: Visualização tridimensional da molécula de cafeína / Estrutura do acelerador..."
                altTextLabel="Texto Alternativo (Acessibilidade / Audiodescrição)"
                altTextPlaceholder="Descreva a geometria, cores e detalhes do modelo 3D para pessoas com deficiência visual..."
                isActive={isActive}
            />
        </div>
    );
}
