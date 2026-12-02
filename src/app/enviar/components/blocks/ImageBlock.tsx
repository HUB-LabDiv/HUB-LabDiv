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
import Image from 'next/image';

interface ImageBlockProps {
    block: Block;
    isActive: boolean;
}

function shouldSkipNextImageOpt(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('blob:') || url.startsWith('data:') || url.includes('drive.google')) return true;
    return url.startsWith('http') && !url.startsWith('https://res.cloudinary.com');
}

export default function ImageBlock({ block, isActive }: ImageBlockProps) {
    const { updateBlock } = useSubmissionStore();
    const pendingFiles = usePendingUploadsStore((state) => state.pendingFiles);
    const [showReplacePicker, setShowReplacePicker] = useState(false);

    const imageUrl = block.content.url || '';
    const caption = block.content.caption || '';
    const altText = block.content.altText || '';
    const isVaultAsset = block.content.origin === 'aurtistic_vault' || Boolean(block.content.ccAssetId);

    const isOrphaned = imageUrl.startsWith('blob:') && !pendingFiles[imageUrl];
    const isDriveFolder = imageUrl.includes('drive.google') && imageUrl.includes('/folders/');
    const isDriveEmbed = imageUrl.includes('drive.google.com/file/d/') || imageUrl.includes('docs.google.com/');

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
        <div className="flex flex-col gap-4">
            {!imageUrl ? (
                <div className="w-full min-h-[12rem] border-2 border-dashed border-gray-700/50 rounded-xl flex flex-col items-center justify-center text-gray-500 transition-colors bg-gray-900/50 p-6">
                    <span className="material-symbols-outlined text-4xl mb-2">add_photo_alternate</span>
                    <span className="text-sm font-medium mb-4 text-gray-300">Adicione uma Imagem</span>

                    <BlockSourcePicker
                        acceptedKinds={['image']}
                        resourceType="image"
                        label="Upload de Imagem"
                        onSelect={handleSourceSelect}
                    />

                    <div className="flex items-center gap-4 w-3/4 mt-4 opacity-50">
                        <div className="flex-1 h-px bg-gray-600"></div>
                        <span className="text-xs uppercase tracking-widest font-bold">OU</span>
                        <div className="flex-1 h-px bg-gray-600"></div>
                    </div>

                    <input 
                        type="url" 
                        placeholder="Cole a URL direta da imagem..."
                        className="mt-4 px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg outline-none focus:border-brand-yellow text-white text-sm w-3/4 text-center transition-colors hover:border-brand-blue/50"
                        value={imageUrl}
                        onChange={(e) => updateBlock(block.id, { url: e.target.value })}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ) : (
                <div className="flex flex-col gap-2">
                    {/* Alerta de Imagem com Erro / Expirada */}
                    {isOrphaned && (
                        <div className="p-3 bg-brand-red/15 border border-brand-red/60 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-pulse">
                            <div className="flex items-center gap-2.5">
                                <span className="material-symbols-outlined text-brand-red text-2xl shrink-0">error</span>
                                <div className="flex flex-col">
                                    <span className="text-xs font-black text-brand-red uppercase tracking-wider">Imagem Expirada / Erro de Envio</span>
                                    <span className="text-[11px] text-gray-200">O arquivo temporário desta imagem expirou da sessão. Reenvie o arquivo para publicar.</span>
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
                                    Reenviar Foto
                                </button>
                                <button
                                    type="button"
                                    onClick={handleClear}
                                    className="px-2.5 py-1.5 bg-brand-red/20 hover:bg-brand-red text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1"
                                    title="Remover Imagem"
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

                    <div className={`relative group rounded-xl overflow-hidden bg-gray-900 border ${isOrphaned ? 'border-brand-red ring-2 ring-brand-red/30' : 'border-gray-800'}`}>
                        {isDriveFolder ? (
                            <div className="w-full h-48 flex flex-col items-center justify-center text-gray-400 bg-gray-800/30">
                                <span className="material-symbols-outlined text-4xl mb-2 text-gray-200">folder_zip</span>
                                <span className="text-sm font-bold uppercase tracking-widest text-gray-200 mb-2">Pasta do Google Drive</span>
                                <a href={imageUrl} target="_blank" rel="noopener noreferrer" className="text-xs hover:text-white transition-colors underline decoration-brand-blue underline-offset-4">Acessar Materiais</a>
                            </div>
                        ) : isDriveEmbed ? (
                            <iframe
                                src={imageUrl}
                                title={altText || caption || 'Prévia do Google Drive'}
                                className="w-full h-[400px] border-0 bg-gray-900"
                            />
                        ) : (
                            <div className="relative w-full h-[400px] min-h-[200px] bg-gray-900/50 flex items-center justify-center">
                                <Image 
                                    src={imageUrl} 
                                    alt={altText || caption || 'Imagem'} 
                                    fill 
                                    className="object-contain"
                                    unoptimized={shouldSkipNextImageOpt(imageUrl)}
                                />
                            </div>
                        )}
                        
                        {isActive && (
                            <div className="absolute inset-0 bg-background-dark/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowReplacePicker((v) => !v);
                                    }}
                                    className="px-4 py-2 bg-brand-blue text-white text-sm rounded-lg font-bold shadow-lg hover:bg-brand-blue/85 transition-colors flex items-center gap-1"
                                >
                                    <span className="material-symbols-outlined text-[16px]">refresh</span>
                                    Substituir Imagem
                                </button>
                                <button 
                                    type="button"
                                    onClick={handleClear}
                                    className="px-4 py-2 bg-brand-red text-white text-sm rounded-lg font-bold shadow-lg hover:bg-[#D93B3B] transition-colors flex items-center gap-1"
                                >
                                    <span className="material-symbols-outlined text-[16px]">delete</span>
                                    Remover
                                </button>
                            </div>
                        )}
                    </div>

                    {showReplacePicker && (
                        <div className="p-4 rounded-xl bg-gray-900/90 border border-gray-700">
                            <BlockSourcePicker
                                compact
                                acceptedKinds={['image']}
                                resourceType="image"
                                label="Substituir Imagem"
                                onSelect={handleSourceSelect}
                            />
                        </div>
                    )}

                    {caption && !isActive && (
                        <p className="text-xs text-gray-400 text-center italic mt-1 font-sans">
                            {caption}
                        </p>
                    )}
                </div>
            )}

            {/* Painel Padronizado de Acessibilidade e Legenda para Imagem */}
            <BlockAccessibilityFields
                caption={caption}
                altText={altText}
                onCaptionChange={(val) => updateBlock(block.id, { caption: val })}
                onAltTextChange={(val) => updateBlock(block.id, { altText: val })}
                captionLabel="Legenda / Descrição da Imagem"
                captionPlaceholder="Ex: Fotografia de microscópio da estrutura cristalina..."
                altTextLabel="Texto Alternativo (Acessibilidade / Leitores de Tela)"
                altTextPlaceholder="Descreva os elementos da imagem para pessoas com deficiência visual..."
                isActive={isActive}
            />
        </div>
    );
}
