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
import { usePendingUploadsStore } from '@/store/usePendingUploadsStore';
import { BlockAccessibilityFields } from './BlockAccessibilityFields';
import { BlockSourcePicker, type BlockSourceSelection } from '../BlockSourcePicker';
import Image from 'next/image';

interface CarouselBlockProps {
    block: Block;
    isActive: boolean;
}

interface CarouselItemMeta {
    origin?: 'local' | 'drive' | 'aurtistic_vault';
    ccAssetId?: string;
    storageKind?: string;
    status?: string;
    fileName?: string;
    mimeType?: string;
    sizeBytes?: number;
}

function shouldSkipNextImageOpt(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('blob:') || url.startsWith('data:') || url.includes('drive.google')) return true;
    return url.startsWith('http') && !url.startsWith('https://res.cloudinary.com');
}

function computeCcAssetIds(
    nextUrls: string[],
    nextMeta: Record<string, CarouselItemMeta>
): string[] {
    const ids = new Set<string>();
    for (const u of nextUrls) {
        const meta = nextMeta[u];
        if (meta?.ccAssetId) ids.add(meta.ccAssetId);
    }
    return Array.from(ids);
}

function selectionToSlideEntries(selection: BlockSourceSelection): Array<{ url: string; meta: CarouselItemMeta }> {
    if (selection.origin === 'local') {
        return selection.assets.map((asset) => ({
            url: asset.url,
            meta: {
                origin: 'local',
                storageKind: 'local',
                fileName: asset.fileName,
                mimeType: asset.mimeType,
                sizeBytes: asset.sizeBytes,
            },
        }));
    }
    if (selection.origin === 'aurtistic_vault') {
        return selection.assets.map((asset) => {
            const slideUrl = asset.previewUrl || asset.url;
            return {
                url: slideUrl,
                meta: {
                    origin: 'aurtistic_vault',
                    ccAssetId: asset.ccAssetId,
                    storageKind: asset.storageKind,
                    status: asset.status,
                    fileName: asset.fileName,
                    mimeType: asset.mimeType,
                    sizeBytes: asset.sizeBytes,
                },
            };
        });
    }
    return [
        {
            url: selection.asset.url,
            meta: {
                origin: 'drive',
                storageKind: 'drive',
                ...(selection.asset.title ? { fileName: selection.asset.title } : {}),
            },
        },
    ];
}

export default function CarouselBlock({ block, isActive }: CarouselBlockProps) {
    const { updateBlock } = useSubmissionStore();
    const pendingFiles = usePendingUploadsStore((state) => state.pendingFiles);
    const urls: string[] = Array.isArray(block.content.urls) ? block.content.urls : [];
    const itemsMeta: Record<string, CarouselItemMeta> =
        block.content.itemsMeta && typeof block.content.itemsMeta === 'object'
            ? (block.content.itemsMeta as Record<string, CarouselItemMeta>)
            : {};
    const caption = block.content.caption || '';
    const altText = block.content.altText || '';
    const [currentIndex, setCurrentIndex] = useState(0);
    const [pickerMode, setPickerMode] = useState<null | { type: 'add' } | { type: 'replace'; index: number }>(null);

    const isUrlOrphaned = (url: string) => typeof url === 'string' && url.startsWith('blob:') && !pendingFiles[url];
    const invalidIndices = urls.map((u, i) => (isUrlOrphaned(u) ? i : -1)).filter((i) => i >= 0);
    const hasAnyError = invalidIndices.length > 0;
    const currentUrl = urls[currentIndex] || '';
    const currentIsOrphaned = isUrlOrphaned(currentUrl);
    const currentMeta = itemsMeta[currentUrl];

    const handleAddSelection = (selection: BlockSourceSelection) => {
        const entries = selectionToSlideEntries(selection);
        if (entries.length === 0) return;

        const nextUrls = [...urls, ...entries.map((e) => e.url)];
        const nextMeta: Record<string, CarouselItemMeta> = { ...itemsMeta };
        for (const entry of entries) {
            nextMeta[entry.url] = entry.meta;
        }
        const ccAssetIds = computeCcAssetIds(nextUrls, nextMeta);

        updateBlock(block.id, {
            urls: nextUrls,
            itemsMeta: nextMeta,
            ccAssetIds,
        });
        setCurrentIndex(nextUrls.length - 1);
        setPickerMode(null);
    };

    const handleReplaceSelection = (indexToReplace: number, selection: BlockSourceSelection) => {
        const entries = selectionToSlideEntries(selection);
        if (entries.length === 0) return;

        const oldUrl = urls[indexToReplace];
        const nextUrls = [...urls];
        nextUrls.splice(indexToReplace, 1, ...entries.map((e) => e.url));

        const nextMeta: Record<string, CarouselItemMeta> = { ...itemsMeta };
        if (oldUrl && !nextUrls.includes(oldUrl)) {
            delete nextMeta[oldUrl];
        }
        for (const entry of entries) {
            nextMeta[entry.url] = entry.meta;
        }
        const ccAssetIds = computeCcAssetIds(nextUrls, nextMeta);

        updateBlock(block.id, {
            urls: nextUrls,
            itemsMeta: nextMeta,
            ccAssetIds,
        });
        setPickerMode(null);
    };

    const handleRemoveImage = (indexToRemove: number) => {
        const removedUrl = urls[indexToRemove];
        const nextUrls = urls.filter((_, i) => i !== indexToRemove);
        const nextMeta: Record<string, CarouselItemMeta> = { ...itemsMeta };
        if (removedUrl && !nextUrls.includes(removedUrl)) {
            delete nextMeta[removedUrl];
        }
        const ccAssetIds = computeCcAssetIds(nextUrls, nextMeta);

        if (currentIndex >= nextUrls.length && nextUrls.length > 0) {
            setCurrentIndex(nextUrls.length - 1);
        } else if (nextUrls.length === 0) {
            setCurrentIndex(0);
        }
        updateBlock(block.id, {
            urls: nextUrls,
            itemsMeta: nextMeta,
            ccAssetIds,
        });
    };

    const handlePrev = (e: React.MouseEvent) => {
        e.stopPropagation();
        setCurrentIndex((prev) => (prev > 0 ? prev - 1 : urls.length - 1));
    };

    const handleNext = (e: React.MouseEvent) => {
        e.stopPropagation();
        setCurrentIndex((prev) => (prev < urls.length - 1 ? prev + 1 : 0));
    };

    return (
        <div className="flex flex-col gap-4">
            {urls.length === 0 ? (
                <div className="w-full min-h-[12rem] border-2 border-dashed border-gray-700/50 rounded-xl flex flex-col items-center justify-center text-gray-500 transition-colors bg-gray-900/50 p-6">
                    <span className="material-symbols-outlined text-4xl mb-2">view_carousel</span>
                    <span className="text-sm font-medium mb-4 text-gray-300">Carrossel de Imagens (origens mistas permitidas)</span>

                    <BlockSourcePicker
                        acceptedKinds={['image']}
                        allowMultiple
                        resourceType="image"
                        label="Adicionar Imagens ao Carrossel"
                        onSelect={handleAddSelection}
                    />
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    {/* Alerta de Imagens com Erro no Carrossel */}
                    {hasAnyError && (
                        <div className="p-3 bg-brand-red/15 border border-brand-red/60 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-pulse">
                            <div className="flex items-center gap-2.5">
                                <span className="material-symbols-outlined text-brand-red text-2xl shrink-0">error</span>
                                <div className="flex flex-col">
                                    <span className="text-xs font-black text-brand-red uppercase tracking-wider">
                                        {invalidIndices.length === 1 
                                            ? `Foto #${invalidIndices[0] + 1} com Erro de Envio` 
                                            : `${invalidIndices.length} Fotos com Erro no Carrossel (Fotos #${invalidIndices.map(i => i + 1).join(', ')})`}
                                    </span>
                                    <span className="text-[11px] text-gray-200">
                                        Os arquivos temporários expiraram da sessão. Reenvie as fotos destacadas em vermelho.
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {currentMeta?.origin === 'aurtistic_vault' && (
                        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200">
                            <span className="flex items-center gap-1.5 font-semibold">
                                <span className="material-symbols-outlined text-[14px]">cloud_done</span>
                                Slide #{currentIndex + 1} • Servidor Aurtistic {currentMeta.fileName ? `(${currentMeta.fileName})` : ''}
                            </span>
                            <span className="uppercase tracking-wider text-[10px] font-bold">
                                {currentMeta.status === 'published_cc' ? 'CC BY 4.0' : 'Staging CC'}
                            </span>
                        </div>
                    )}

                    {/* Visualização do Carrossel */}
                    <div className={`relative group rounded-xl overflow-hidden bg-gray-900 border ${currentIsOrphaned ? 'border-brand-red ring-2 ring-brand-red/40' : 'border-gray-800'}`}>
                        <div className="relative w-full h-[400px] min-h-[200px] bg-gray-900/50 flex items-center justify-center">
                            {currentUrl ? (
                                currentUrl.includes('drive.google') && currentUrl.includes('/folders/') ? (
                                    <div className="flex flex-col items-center justify-center text-gray-300 gap-2">
                                        <span className="material-symbols-outlined text-4xl">folder_zip</span>
                                        <span className="text-xs font-bold uppercase tracking-wider">Pasta do Google Drive</span>
                                        <a href={currentUrl} target="_blank" rel="noopener noreferrer" className="text-xs underline text-brand-yellow">
                                            Abrir no Drive
                                        </a>
                                    </div>
                                ) : currentUrl.includes('drive.google.com/file/d/') ? (
                                    <iframe
                                        src={currentUrl}
                                        title={`${altText || 'Carrossel'} - ${currentIndex + 1}`}
                                        className="w-full h-full border-0"
                                    />
                                ) : (
                                    <Image 
                                        src={currentUrl} 
                                        alt={`${altText || 'Carrossel Imagem'} - ${currentIndex + 1}`} 
                                        fill 
                                        className="object-contain"
                                        unoptimized={shouldSkipNextImageOpt(currentUrl)}
                                    />
                                )
                            ) : null}

                            {/* Overlay de Erro na Foto Atual */}
                            {currentIsOrphaned && (
                                <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center z-10">
                                    <span className="material-symbols-outlined text-4xl text-brand-red mb-1">warning</span>
                                    <p className="text-xs font-bold text-brand-red uppercase tracking-wider mb-1">
                                        Esta foto #{currentIndex + 1} precisa ser reenviada
                                    </p>
                                    <p className="text-[11px] text-gray-300 max-w-sm mb-4">
                                        O arquivo expirou da memória e não poderá ser publicado sem reenvio.
                                    </p>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setPickerMode({ type: 'replace', index: currentIndex });
                                            }}
                                            className="px-3 py-2 bg-brand-blue hover:bg-brand-blue/85 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1 shadow-lg"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">refresh</span>
                                            Substituir Esta Foto
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); handleRemoveImage(currentIndex); }}
                                            className="px-3 py-2 bg-brand-red/80 hover:bg-brand-red text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1 shadow-lg"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">delete</span>
                                            Excluir
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        
                        {/* Navegação */}
                        {urls.length > 1 && (
                            <>
                                <button 
                                    type="button"
                                    onClick={handlePrev}
                                    className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-background-dark/50 hover:bg-background-dark/80 flex items-center justify-center text-white transition-colors z-20"
                                >
                                    <span className="material-symbols-outlined">chevron_left</span>
                                </button>
                                <button 
                                    type="button"
                                    onClick={handleNext}
                                    className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-background-dark/50 hover:bg-background-dark/80 flex items-center justify-center text-white transition-colors z-20"
                                >
                                    <span className="material-symbols-outlined">chevron_right</span>
                                </button>
                            </>
                        )}
                        
                        {/* Indicadores */}
                        {urls.length > 1 && (
                            <div className="absolute bottom-4 left-0 w-full flex justify-center gap-2 z-20">
                                {urls.map((url, i) => {
                                    const isOrph = isUrlOrphaned(url);
                                    return (
                                        <div 
                                            key={i} 
                                            className={`h-2 rounded-full transition-all ${isOrph ? 'w-4 bg-brand-red animate-pulse' : i === currentIndex ? 'w-4 bg-brand-yellow' : 'w-2 bg-white/30'}`}
                                            title={isOrph ? `Foto ${i + 1} (com erro)` : `Foto ${i + 1}`}
                                        />
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    
                    {/* Área de Edição (Adicionar/Remover) */}
                    {isActive && (
                        <div className="flex flex-col gap-3 p-4 bg-gray-900/50 rounded-xl border border-gray-800">
                            <div className="flex justify-between items-center mb-2">
                                <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                    Gerenciar Imagens ({urls.length})
                                </h4>
                                {hasAnyError && (
                                    <span className="text-[10px] font-bold text-brand-red uppercase tracking-wider flex items-center gap-1">
                                        <span className="material-symbols-outlined text-[14px]">warning</span>
                                        {invalidIndices.length} com erro
                                    </span>
                                )}
                            </div>
                            
                            {/* Lista de Miniaturas */}
                            <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-gray-700 items-center">
                                {urls.map((url, i) => {
                                    const isOrph = isUrlOrphaned(url);
                                    const slideMeta = itemsMeta[url];
                                    return (
                                        <div 
                                            key={i} 
                                            className={`relative w-24 h-24 shrink-0 rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${
                                                isOrph 
                                                    ? 'border-brand-red ring-2 ring-brand-red/50 shadow-lg shadow-brand-red/20' 
                                                    : i === currentIndex 
                                                        ? 'border-brand-yellow shadow-lg shadow-brand-yellow/20' 
                                                        : 'border-gray-700 opacity-70 hover:opacity-100'
                                            }`} 
                                            onClick={(e) => { e.stopPropagation(); setCurrentIndex(i); }}
                                        >
                                            {url.includes('drive.google') ? (
                                                <div className="w-full h-full bg-gray-800 flex flex-col items-center justify-center text-brand-yellow text-[10px] font-bold">
                                                    <span className="material-symbols-outlined text-lg">add_to_drive</span>
                                                    <span>Drive</span>
                                                </div>
                                            ) : (
                                                <Image src={url} alt={`Thumbnail ${i}`} fill className="object-cover" unoptimized={shouldSkipNextImageOpt(url)} />
                                            )}

                                            {slideMeta?.origin === 'aurtistic_vault' && (
                                                <div className="absolute bottom-1 left-1 bg-emerald-600/90 text-white text-[8px] font-bold px-1 py-0.5 rounded">
                                                    Aurtistic
                                                </div>
                                            )}
                                            
                                            {/* Badge de Erro na Miniatura */}
                                            {isOrph && (
                                                <div className="absolute top-1 left-1 bg-brand-red text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow flex items-center gap-0.5 z-10">
                                                    <span className="material-symbols-outlined text-[10px]">warning</span>
                                                    Erro
                                                </div>
                                            )}

                                            <div className="absolute inset-0 bg-background-dark/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center">
                                                <button 
                                                    type="button"
                                                    onClick={(e) => { e.stopPropagation(); handleRemoveImage(i); }}
                                                    className="w-8 h-8 bg-brand-red text-white rounded-full flex items-center justify-center hover:bg-brand-red transition-colors shadow-lg"
                                                    title="Remover Imagem"
                                                >
                                                    <span className="material-symbols-outlined text-[16px]">delete</span>
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                                
                                {/* Botão para Adicionar Mais */}
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setPickerMode((prev) => (prev?.type === 'add' ? null : { type: 'add' }));
                                    }}
                                    className="w-24 h-24 shrink-0 border-2 border-dashed border-gray-700 rounded-lg flex flex-col items-center justify-center bg-gray-800/50 hover:bg-gray-800 hover:border-brand-blue/50 transition-colors text-gray-300"
                                >
                                    <span className="material-symbols-outlined text-2xl text-brand-blue">add_photo_alternate</span>
                                    <span className="text-[10px] uppercase font-bold text-gray-400 tracking-widest mt-1">Mais Fotos</span>
                                </button>
                            </div>

                            {pickerMode && (
                                <div className="p-4 rounded-xl bg-gray-950/70 border border-gray-700">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-bold text-white">
                                            {pickerMode.type === 'replace'
                                                ? `Substituir Slide #${pickerMode.index + 1}`
                                                : 'Adicionar Slides (Local, Drive ou Servidor Aurtistic)'}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setPickerMode(null)}
                                            className="text-xs text-gray-400 hover:text-white"
                                        >
                                            Fechar
                                        </button>
                                    </div>
                                    <BlockSourcePicker
                                        compact
                                        acceptedKinds={['image']}
                                        allowMultiple={pickerMode.type === 'add'}
                                        resourceType="image"
                                        label={pickerMode.type === 'replace' ? 'Escolher Nova Imagem' : 'Adicionar Imagens'}
                                        onSelect={(selection) => {
                                            if (pickerMode.type === 'replace') {
                                                handleReplaceSelection(pickerMode.index, selection);
                                            } else {
                                                handleAddSelection(selection);
                                            }
                                        }}
                                    />
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Painel Padronizado de Acessibilidade e Legenda para o Carrossel */}
            <BlockAccessibilityFields
                caption={caption}
                altText={altText}
                onCaptionChange={(val) => updateBlock(block.id, { caption: val })}
                onAltTextChange={(val) => updateBlock(block.id, { altText: val })}
                captionLabel="Legenda / Descrição do Carrossel"
                captionPlaceholder="Ex: Sequência de imagens demonstrando as etapas da síntese química..."
                altTextLabel="Texto Alternativo (Acessibilidade / Leitores de Tela)"
                altTextPlaceholder="Descreva a sequência de imagens para pessoas com deficiência visual..."
                isActive={isActive}
            />
        </div>
    );
}
