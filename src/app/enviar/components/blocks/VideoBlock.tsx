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
import { AurtisticStreamPlayer, isAurtisticStreamUrl } from '@/components/reading/AurtisticStreamPlayer';

export default function VideoBlock({ block, isActive }: { block: Block; isActive: boolean }) {
    const { updateBlock } = useSubmissionStore();
    const [showReplacePicker, setShowReplacePicker] = useState(false);

    const videoUrl = block.content.url || '';
    const posterUrl = block.content.posterUrl || '';
    const caption = block.content.caption || '';
    const altText = block.content.altText || '';
    const mimeType = String(block.content.mimeType || '').toLowerCase();
    const isVaultAsset = block.content.origin === 'aurtistic_vault' || Boolean(block.content.ccAssetId);

    const pendingFile = usePendingUploadsStore((state) => state.pendingFiles[videoUrl]);
    const isGif =
        videoUrl.toLowerCase().endsWith('.gif') ||
        (pendingFile && pendingFile.file.type === 'image/gif') ||
        mimeType === 'image/gif' ||
        videoUrl.startsWith('data:image/gif');

    const isYouTube = videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be');
    const isDriveFolder = videoUrl.includes('drive.google') && videoUrl.includes('/folders/');
    const isDriveEmbed = videoUrl.includes('drive.google.com/file/d/') || videoUrl.includes('docs.google.com/');
    const isDirectVideo =
        !isGif &&
        !isYouTube &&
        !isDriveFolder &&
        !isDriveEmbed &&
        (mimeType.startsWith('video/') ||
            Boolean(pendingFile && pendingFile.file.type.startsWith('video/')) ||
            /\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(videoUrl) ||
            block.content.storageKind === 'edge_permanent' ||
            block.content.storageKind === 'cloudinary' ||
            videoUrl.includes('/public-cc/') ||
            videoUrl.includes('/stage-preview/'));

    const isOrphaned = videoUrl.startsWith('blob:') && !pendingFile;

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
                posterUrl: undefined,
            });
        } else if (selection.origin === 'aurtistic_vault' && selection.assets[0]) {
            const asset = selection.assets[0];
            updateBlock(block.id, {
                url: asset.previewUrl || asset.url,
                previewUrl: asset.previewUrl,
                ...(asset.posterUrl ? { posterUrl: asset.posterUrl } : {}),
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
                posterUrl: undefined,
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
            posterUrl: undefined,
            storageKind: undefined,
            origin: undefined,
        });
    };

    return (
        <div className="flex flex-col gap-4">
            {!videoUrl ? (
                <div className="w-full min-h-[14rem] border-2 border-dashed border-brand-red/30 rounded-xl flex flex-col items-center justify-center text-gray-300 transition-colors bg-brand-red/10 p-6">
                    <span className="material-symbols-outlined text-4xl mb-2 text-brand-red">smart_display</span>
                    <span className="text-sm font-medium mb-4">Adicione um Vídeo, GIF ou Link do YouTube</span>

                    <BlockSourcePicker
                        acceptedKinds={['video']}
                        resourceType="video"
                        label="Upload de Vídeo / GIF"
                        onSelect={handleSourceSelect}
                    />

                    <div className="flex items-center gap-4 w-3/4 mt-4 opacity-50">
                        <div className="flex-1 h-px bg-brand-red/50"></div>
                        <span className="text-xs uppercase tracking-widest font-bold">OU</span>
                        <div className="flex-1 h-px bg-brand-red/50"></div>
                    </div>

                    <input 
                        type="url" 
                        placeholder="Cole o link do vídeo do YouTube ou URL direta (.mp4)..."
                        className="mt-4 px-4 py-2.5 bg-gray-800 border border-gray-700 rounded-lg outline-none focus:border-brand-red text-white text-sm w-3/4 text-center transition-colors hover:border-brand-red/50 font-sans"
                        value={videoUrl}
                        onChange={(e) => updateBlock(block.id, { url: e.target.value })}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ) : (
                <div className="flex flex-col gap-2">
                    {/* Alerta de GIF/Vídeo Expirado */}
                    {isOrphaned && (
                        <div className="p-3 bg-brand-red/15 border border-brand-red/60 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-pulse">
                            <div className="flex items-center gap-2.5">
                                <span className="material-symbols-outlined text-brand-red text-2xl shrink-0">error</span>
                                <div className="flex flex-col">
                                    <span className="text-xs font-black text-brand-red uppercase tracking-wider">Vídeo / GIF Expirado / Erro de Envio</span>
                                    <span className="text-[11px] text-gray-200">O arquivo local expirou da sessão. Reenvie o arquivo para publicar.</span>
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
                                    Reenviar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleClear}
                                    className="px-2.5 py-1.5 bg-brand-red/20 hover:bg-brand-red text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1"
                                    title="Remover Conteúdo"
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

                    <div className={`relative group rounded-xl overflow-hidden bg-background-dark border ${isOrphaned ? 'border-brand-red ring-2 ring-brand-red/30' : 'border-gray-800'}`}>
                        {isGif ? (
                            <div className="w-full flex justify-center bg-gray-950 p-2">
                                <img 
                                    src={videoUrl} 
                                    alt={altText || caption || "GIF Animado"} 
                                    className="w-full max-h-[500px] object-contain rounded-lg animate-fade-in" 
                                />
                            </div>
                        ) : isYouTube ? (
                            <iframe 
                                className="w-full aspect-video"
                                title={caption || altText || "Vídeo"}
                                src={videoUrl.replace('watch?v=', 'embed/').replace('youtu.be/', 'www.youtube.com/embed/')}
                                allowFullScreen
                            />
                        ) : isDriveFolder ? (
                            <div className="w-full h-48 flex flex-col items-center justify-center text-gray-400 bg-gray-800/30">
                                <span className="material-symbols-outlined text-4xl mb-2 text-gray-200">folder_zip</span>
                                <span className="text-sm font-bold uppercase tracking-widest text-gray-200 mb-2">Pasta do Google Drive</span>
                                <a href={videoUrl} target="_blank" rel="noopener noreferrer" className="text-xs hover:text-white transition-colors underline decoration-brand-red underline-offset-4">Acessar Vídeos</a>
                            </div>
                        ) : isDriveEmbed ? (
                            <iframe
                                src={videoUrl}
                                title={caption || altText || 'Vídeo no Google Drive'}
                                className="w-full aspect-video border-0 bg-black"
                                allowFullScreen
                            />
                        ) : isDirectVideo && isAurtisticStreamUrl(videoUrl) ? (
                            <AurtisticStreamPlayer
                                url={videoUrl}
                                posterUrl={posterUrl || null}
                                title={block.content.fileName || caption || 'Vídeo'}
                            />
                        ) : isDirectVideo ? (
                            <div className="w-full bg-black flex items-center justify-center">
                                <video
                                    src={videoUrl}
                                    poster={posterUrl || undefined}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className="w-full max-h-[500px] rounded-lg"
                                />
                            </div>
                        ) : (
                            <div className="w-full h-48 flex flex-col items-center justify-center text-gray-400 bg-gray-800/30 p-6 text-center">
                                <span className="material-symbols-outlined text-4xl mb-2 text-brand-red">warning</span>
                                <span className="text-sm font-bold uppercase tracking-widest text-brand-red mb-2">Formato Inválido</span>
                                <span className="text-xs text-gray-400">Cole um link do YouTube, Google Drive, ou envie um vídeo (.mp4/.webm/.mov) ou GIF.</span>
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
                                    className="px-3 py-1.5 bg-brand-blue text-white text-xs rounded-lg font-medium shadow-lg hover:bg-brand-blue/85 transition-colors"
                                >
                                    Substituir
                                </button>
                                <button 
                                    type="button"
                                    onClick={handleClear}
                                    className="px-3 py-1.5 bg-brand-red text-white text-xs rounded-lg font-medium shadow-lg hover:bg-brand-red transition-colors"
                                >
                                    Remover
                                </button>
                            </div>
                        )}
                    </div>

                    {showReplacePicker && (
                        <div className="p-4 rounded-xl bg-gray-900/90 border border-gray-700">
                            <BlockSourcePicker
                                compact
                                acceptedKinds={['video']}
                                resourceType="video"
                                label="Substituir Vídeo / GIF"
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

            {/* Painel Padronizado de Acessibilidade e Legenda para Vídeo/GIF */}
            <BlockAccessibilityFields
                caption={caption}
                altText={altText}
                onCaptionChange={(val) => updateBlock(block.id, { caption: val })}
                onAltTextChange={(val) => updateBlock(block.id, { altText: val })}
                captionLabel="Legenda / Descrição do Vídeo ou GIF"
                captionPlaceholder="Ex: Demonstração da simulação de ondas gravitacionais..."
                altTextLabel="Texto Alternativo / Audiodescrição (Acessibilidade)"
                altTextPlaceholder="Descreva as ações, movimentos e conteúdo visual do vídeo/GIF para quem não pode enxergar..."
                isActive={isActive}
            />
        </div>
    );
}
