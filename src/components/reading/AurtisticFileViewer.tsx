'use client';

/*!
 * Hub de Comunicação Científica Lab-Div V4.0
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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    Check,
    Download,
    ExternalLink,
    Eye,
    EyeOff,
    File,
    FileArchive,
    FileCode2,
    FileSpreadsheet,
    FileText,
    Folder,
    Loader2,
    Share2,
    ShieldCheck,
} from 'lucide-react';
import { FileViewerBlockContent } from '@/app/enviar/schema';
import { HUB_FILE_VIEWER_MAX_INLINE_BYTES } from '@/lib/aurtistic-union-contracts';

const DOCX_MAX_BYTES = 15 * 1024 * 1024; // 15 MB
const ZIP_MAX_BYTES = 25 * 1024 * 1024; // 25 MB
const AUTO_PREVIEW_TEXT_MAX_BYTES = 512 * 1024; // 512 KB
const CSV_MAX_PREVIEW_ROWS = 100;
const ZIP_MAX_DISPLAY_ENTRIES = 400;

class FileTooLargeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'FileTooLargeError';
    }
}

type PreviewFormat = 'docx' | 'zip' | 'csv' | 'json' | 'text' | 'unsupported';

interface ZipEntryInfo {
    path: string;
    sizeBytes: number;
    isDir: boolean;
    data: Uint8Array;
}

type PreviewPayload =
    | { kind: 'docx'; html: string }
    | { kind: 'zip'; entries: ZipEntryInfo[]; totalEntries: number }
    | { kind: 'csv'; headers: string[]; rows: string[][]; totalRows: number }
    | { kind: 'text'; text: string; ext: string };

export interface AurtisticFileViewerProps {
    content: FileViewerBlockContent;
    editable?: boolean;
    onUpdateCaption?: (caption: string) => void;
}

function getFileExtension(fileName?: string, url?: string): string {
    const candidate = (fileName || url || '').split('?')[0].split('#')[0];
    const dotIdx = candidate.lastIndexOf('.');
    if (dotIdx < 0) return '';
    return candidate.slice(dotIdx + 1).toLowerCase().trim();
}

function formatBytes(sizeBytes?: number): string {
    if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
        return 'Tamanho não informado';
    }
    if (sizeBytes < 1024) return `${sizeBytes} B`;
    if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
    if (sizeBytes < 1024 * 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(sizeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function detectPreviewFormat(ext: string, mimeType?: string): PreviewFormat {
    const mime = (mimeType || '').toLowerCase();
    if (ext === 'docx' || mime.includes('wordprocessingml.document')) return 'docx';
    if (ext === 'zip' || mime.includes('zip')) return 'zip';
    if (ext === 'csv' || mime.includes('text/csv')) return 'csv';
    if (ext === 'json' || mime.includes('application/json')) return 'json';
    if (ext === 'tex' || ext === 'md' || ext === 'txt' || mime.startsWith('text/')) return 'text';
    return 'unsupported';
}

function parseCsvRows(rawText: string): string[][] {
    const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const firstLine = lines.split('\n')[0] || '';
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const delimiter = semiCount > commaCount ? ';' : ',';

    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < lines.length; i += 1) {
        const ch = lines[i];
        const next = lines[i + 1];

        if (ch === '"') {
            if (inQuotes && next === '"') {
                currentCell += '"';
                i += 1;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === delimiter && !inQuotes) {
            currentRow.push(currentCell);
            currentCell = '';
        } else if (ch === '\n' && !inQuotes) {
            currentRow.push(currentCell);
            if (currentRow.some((cell) => cell.length > 0)) {
                rows.push(currentRow);
            }
            currentRow = [];
            currentCell = '';
        } else {
            currentCell += ch;
        }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
        currentRow.push(currentCell);
        if (currentRow.some((cell) => cell.length > 0)) {
            rows.push(currentRow);
        }
    }

    return rows;
}

async function fetchBytesWithLimit(
    url: string,
    maxBytes: number,
    signal?: AbortSignal
): Promise<Uint8Array> {
    const response = await fetch(url, { signal });
    if (!response.ok) {
        throw new Error(`Não foi possível carregar a prévia (HTTP ${response.status}).`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
        const declaredBytes = Number(contentLengthHeader);
        if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
            throw new FileTooLargeError('FILE_TOO_LARGE');
        }
    }

    if (!response.body) {
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > maxBytes) {
            throw new FileTooLargeError('FILE_TOO_LARGE');
        }
        return new Uint8Array(buffer);
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => undefined);
                throw new FileTooLargeError('FILE_TOO_LARGE');
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}

function renderFormatIcon(ext: string, format: PreviewFormat) {
    if (format === 'zip') return <FileArchive className="w-6 h-6 text-brand-yellow" />;
    if (format === 'csv') return <FileSpreadsheet className="w-6 h-6 text-emerald-400" />;
    if (format === 'json' || ext === 'tex' || ext === 'md') {
        return <FileCode2 className="w-6 h-6 text-sky-400" />;
    }
    if (format === 'docx' || ext === 'txt') {
        return <FileText className="w-6 h-6 text-brand-blue-accent" />;
    }
    return <File className="w-6 h-6 text-gray-300" />;
}

export function AurtisticFileViewer({
    content,
    editable = false,
    onUpdateCaption,
}: AurtisticFileViewerProps) {
    const fileUrl = content?.url || content?.previewUrl || '';
    const previewSourceUrl = content?.previewUrl || content?.url || '';
    const fileName = content?.fileName || 'Arquivo anexado';
    const mimeType = content?.mimeType || '';
    const sizeBytes = content?.sizeBytes;
    const caption = content?.caption || '';

    const ext = useMemo(() => getFileExtension(fileName, fileUrl), [fileName, fileUrl]);
    const format = useMemo(() => detectPreviewFormat(ext, mimeType), [ext, mimeType]);
    const isTextLike = format === 'csv' || format === 'json' || format === 'text';

    const showCcBadge = useMemo(() => {
        if (content?.storageKind === 'edge_permanent') return true;
        if (content?.ccAssetId) return true;
        return (
            fileUrl.includes('/public-cc/') ||
            fileUrl.includes('storage.hublabdiv.com.br')
        );
    }, [content?.storageKind, content?.ccAssetId, fileUrl]);

    const shouldAutoPreview = Boolean(
        isTextLike &&
        previewSourceUrl &&
        typeof sizeBytes === 'number' &&
        sizeBytes > 0 &&
        sizeBytes <= AUTO_PREVIEW_TEXT_MAX_BYTES
    );

    const [isPreviewOpen, setIsPreviewOpen] = useState(shouldAutoPreview);
    const [isLoadingPreview, setIsLoadingPreview] = useState(shouldAutoPreview);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [previewData, setPreviewData] = useState<PreviewPayload | null>(null);
    const [shareFeedback, setShareFeedback] = useState<'idle' | 'copied'>('idle');

    const abortRef = useRef<AbortController | null>(null);
    const autoPreviewTriggeredRef = useRef(false);

    const fetchAndBuildPreview = useCallback(
        async (signal: AbortSignal): Promise<PreviewPayload> => {
            const maxAllowed =
                format === 'docx'
                    ? DOCX_MAX_BYTES
                    : format === 'zip'
                    ? ZIP_MAX_BYTES
                    : HUB_FILE_VIEWER_MAX_INLINE_BYTES;

            const bytes = await fetchBytesWithLimit(previewSourceUrl, maxAllowed, signal);

            if (format === 'docx') {
                const mammoth = await import('mammoth');
                const result = await mammoth.convertToHtml({ arrayBuffer: bytes.slice().buffer });
                const domPurifyModule = await import('dompurify');
                const DOMPurify = domPurifyModule.default;
                const cleanHtml = DOMPurify.sanitize(result.value, {
                    ALLOWED_TAGS: [
                        'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
                        'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
                        'blockquote', 'pre', 'code', 'a', 'table',
                        'thead', 'tbody', 'tr', 'th', 'td',
                    ],
                    ALLOWED_ATTR: ['href', 'target', 'rel'],
                });
                return { kind: 'docx', html: cleanHtml };
            }

            if (format === 'zip') {
                const { unzipSync } = await import('fflate');
                const unzipped = unzipSync(bytes);
                const allKeys = Object.keys(unzipped);
                const entries: ZipEntryInfo[] = allKeys.slice(0, ZIP_MAX_DISPLAY_ENTRIES).map((entryPath) => {
                    const data = unzipped[entryPath];
                    const isDir = entryPath.endsWith('/') && data.byteLength === 0;
                    return {
                        path: entryPath,
                        sizeBytes: data.byteLength,
                        isDir,
                        data,
                    };
                });
                return { kind: 'zip', entries, totalEntries: allKeys.length };
            }

            const decodedText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            if (format === 'csv') {
                const parsed = parseCsvRows(decodedText);
                const headers = parsed[0] || [];
                const bodyRows = parsed.slice(1, CSV_MAX_PREVIEW_ROWS + 1);
                return {
                    kind: 'csv',
                    headers,
                    rows: bodyRows,
                    totalRows: Math.max(0, parsed.length - 1),
                };
            }

            if (format === 'json') {
                let formattedJson = decodedText;
                try {
                    formattedJson = JSON.stringify(JSON.parse(decodedText), null, 2);
                } catch {
                    // Mantém texto bruto se JSON for parcial/inválido
                }
                return { kind: 'text', text: formattedJson, ext: 'json' };
            }

            return { kind: 'text', text: decodedText, ext: ext || 'txt' };
        },
        [previewSourceUrl, format, ext]
    );

    const loadPreview = useCallback(async () => {
        if (!previewSourceUrl || format === 'unsupported') return;

        // Verificação antecipada de teto antes de baixar para memória
        if (isTextLike && typeof sizeBytes === 'number' && sizeBytes > HUB_FILE_VIEWER_MAX_INLINE_BYTES) {
            setIsPreviewOpen(true);
            setPreviewError('Arquivo acima de 2 MB — baixe para visualizar sem comprometer o dispositivo');
            setPreviewData(null);
            return;
        }
        if (format === 'docx' && typeof sizeBytes === 'number' && sizeBytes > DOCX_MAX_BYTES) {
            setIsPreviewOpen(true);
            setPreviewError('Documento .docx acima de 15 MB — baixe para abrir no aplicativo.');
            setPreviewData(null);
            return;
        }
        if (format === 'zip' && typeof sizeBytes === 'number' && sizeBytes > ZIP_MAX_BYTES) {
            setIsPreviewOpen(true);
            setPreviewError('Arquivo .zip acima de 25 MB — baixe para explorar o conteúdo.');
            setPreviewData(null);
            return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setIsPreviewOpen(true);
        setIsLoadingPreview(true);
        setPreviewError(null);

        try {
            const payload = await fetchAndBuildPreview(controller.signal);
            if (!controller.signal.aborted) {
                setPreviewData(payload);
            }
        } catch (err: unknown) {
            if (controller.signal.aborted) return;
            if (err instanceof FileTooLargeError) {
                setPreviewError(
                    isTextLike
                        ? 'Arquivo acima de 2 MB — baixe para visualizar sem comprometer o dispositivo'
                        : 'Arquivo excede o limite seguro para pré-visualização inline — utilize o botão Baixar.'
                );
            } else if (err instanceof Error) {
                setPreviewError(err.message || 'Erro ao carregar prévia do arquivo.');
            } else {
                setPreviewError('Erro ao carregar prévia do arquivo.');
            }
        } finally {
            if (!controller.signal.aborted) {
                setIsLoadingPreview(false);
            }
        }
    }, [previewSourceUrl, format, isTextLike, sizeBytes, fetchAndBuildPreview]);

    // Auto-preview para arquivos de texto leves (<= 512 KB)
    useEffect(() => {
        if (!shouldAutoPreview || autoPreviewTriggeredRef.current) {
            return () => {
                abortRef.current?.abort();
            };
        }

        autoPreviewTriggeredRef.current = true;
        const controller = new AbortController();
        abortRef.current = controller;

        fetchAndBuildPreview(controller.signal)
            .then((payload) => {
                if (!controller.signal.aborted) {
                    setPreviewData(payload);
                    setPreviewError(null);
                    setIsLoadingPreview(false);
                }
            })
            .catch((err: unknown) => {
                if (controller.signal.aborted) return;
                if (err instanceof FileTooLargeError) {
                    setPreviewError('Arquivo acima de 2 MB — baixe para visualizar sem comprometer o dispositivo');
                } else if (err instanceof Error) {
                    setPreviewError(err.message || 'Erro ao carregar prévia do arquivo.');
                } else {
                    setPreviewError('Erro ao carregar prévia do arquivo.');
                }
                setIsLoadingPreview(false);
            });

        return () => {
            controller.abort();
        };
    }, [shouldAutoPreview, fetchAndBuildPreview]);

    const handleTogglePreview = useCallback(() => {
        if (isPreviewOpen) {
            abortRef.current?.abort();
            setIsPreviewOpen(false);
            setIsLoadingPreview(false);
            return;
        }
        if (previewData) {
            setIsPreviewOpen(true);
            return;
        }
        void loadPreview();
    }, [isPreviewOpen, previewData, loadPreview]);

    const handleShare = useCallback(async () => {
        if (!fileUrl || typeof window === 'undefined') return;
        const absoluteUrl = fileUrl.startsWith('http')
            ? fileUrl
            : `${window.location.origin}${fileUrl.startsWith('/') ? '' : '/'}${fileUrl}`;

        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({
                    title: fileName,
                    text: caption || `Arquivo compartilhado no HUB LabDiv: ${fileName}`,
                    url: absoluteUrl,
                });
                return;
            } catch (err: unknown) {
                if (err instanceof Error && err.name === 'AbortError') {
                    return;
                }
                // Continua para fallback de cópia
            }
        }

        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(absoluteUrl);
            } else {
                const textarea = document.createElement('textarea');
                textarea.value = absoluteUrl;
                textarea.setAttribute('readonly', 'true');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand('copy');
                document.body.removeChild(textarea);
            }
            setShareFeedback('copied');
            window.setTimeout(() => setShareFeedback('idle'), 2500);
        } catch {
            // Sem alerta nativo; silencia erro de área de transferência bloqueada
        }
    }, [fileUrl, fileName, caption]);

    const handleDownloadZipEntry = useCallback((entry: ZipEntryInfo) => {
        if (typeof document === 'undefined') return;
        const blob = new Blob([entry.data.slice().buffer]);
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        const baseName = entry.path.split('/').pop() || 'arquivo';
        anchor.href = objectUrl;
        anchor.download = baseName;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    }, []);

    return (
        <figure className="w-full flex flex-col gap-2 my-2">
            <div className="w-full rounded-2xl bg-[#16181E] border border-white/10 shadow-xl overflow-hidden text-gray-100">
                {/* Cabeçalho rico do arquivo */}
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                            {renderFormatIcon(ext, format)}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-bold text-white truncate max-w-full" title={fileName}>
                                    {fileName}
                                </h4>
                                {ext && (
                                    <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-mono uppercase tracking-wider text-gray-200 shrink-0">
                                        .{ext}
                                    </span>
                                )}
                                {showCcBadge && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300 shrink-0">
                                        <ShieldCheck className="w-3 h-3" />
                                        <span>CC BY 4.0</span>
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-gray-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>{formatBytes(sizeBytes)}</span>
                                {mimeType && (
                                    <>
                                        <span aria-hidden="true">•</span>
                                        <span className="font-mono text-[11px] truncate max-w-[220px]">{mimeType}</span>
                                    </>
                                )}
                            </p>
                        </div>
                    </div>

                    {/* Botões universais (Desktop, Mobile Web, PWA, Capacitor, Electron) */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {format !== 'unsupported' && previewSourceUrl && (
                            <button
                                type="button"
                                onClick={handleTogglePreview}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-white transition-colors"
                            >
                                {isPreviewOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-brand-yellow" />}
                                <span>{isPreviewOpen ? 'Ocultar prévia' : 'Visualizar arquivo'}</span>
                            </button>
                        )}

                        {fileUrl && (
                            <>
                                <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 transition-colors"
                                >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Abrir</span>
                                </a>

                                <a
                                    href={fileUrl}
                                    download={fileName}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-yellow hover:bg-[#E5B800] text-gray-950 text-xs font-bold transition-colors shadow"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Baixar</span>
                                </a>

                                <button
                                    type="button"
                                    onClick={handleShare}
                                    aria-label="Compartilhar arquivo"
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 transition-colors"
                                >
                                    {shareFeedback === 'copied' ? (
                                        <>
                                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                                            <span className="text-emerald-300">Link copiado!</span>
                                        </>
                                    ) : (
                                        <>
                                            <Share2 className="w-3.5 h-3.5" />
                                            <span>Compartilhar</span>
                                        </>
                                    )}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Área de pré-visualização inline sob demanda */}
                {isPreviewOpen && (
                    <div className="border-t border-white/10 bg-[#101217] p-4 sm:p-5">
                        {isLoadingPreview && (
                            <div className="py-8 flex items-center justify-center gap-2.5 text-xs text-gray-300">
                                <Loader2 className="w-4 h-4 text-brand-yellow animate-spin" />
                                <span>Carregando pré-visualização segura...</span>
                            </div>
                        )}

                        {!isLoadingPreview && previewError && (
                            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-xs text-amber-200">
                                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                                <span>{previewError}</span>
                            </div>
                        )}

                        {!isLoadingPreview && !previewError && previewData?.kind === 'docx' && (
                            <div
                                className="max-h-[480px] overflow-y-auto rounded-xl bg-white/5 border border-white/10 p-4 sm:p-6 prose prose-sm prose-invert max-w-none break-words [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-white/15 [&_th]:p-2 [&_td]:border [&_td]:border-white/10 [&_td]:p-2"
                                dangerouslySetInnerHTML={{ __html: previewData.html }}
                            />
                        )}

                        {!isLoadingPreview && !previewError && previewData?.kind === 'zip' && (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between text-xs text-gray-400">
                                    <span>
                                        Conteúdo do pacote ({previewData.totalEntries} {previewData.totalEntries === 1 ? 'item' : 'itens'})
                                    </span>
                                    {previewData.totalEntries > previewData.entries.length && (
                                        <span>Exibindo os primeiros {previewData.entries.length} itens</span>
                                    )}
                                </div>
                                <div className="max-h-80 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5 bg-black/30">
                                    {previewData.entries.map((entry) => (
                                        <div
                                            key={entry.path}
                                            className="px-3 py-2 flex items-center justify-between gap-3 text-xs hover:bg-white/5"
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                {entry.isDir ? (
                                                    <Folder className="w-3.5 h-3.5 text-brand-yellow shrink-0" />
                                                ) : (
                                                    <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                                )}
                                                <span className="font-mono text-gray-200 truncate" title={entry.path}>
                                                    {entry.path}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-3 shrink-0">
                                                {!entry.isDir && (
                                                    <>
                                                        <span className="text-[11px] text-gray-400 tabular-nums">
                                                            {formatBytes(entry.sizeBytes)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDownloadZipEntry(entry)}
                                                            className="px-2 py-1 rounded-md bg-white/10 hover:bg-brand-yellow hover:text-gray-950 text-[10px] font-bold transition-colors"
                                                            title={`Extrair ${entry.path}`}
                                                        >
                                                            Baixar
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {!isLoadingPreview && !previewError && previewData?.kind === 'csv' && (
                            <div className="space-y-2">
                                <div className="max-h-96 overflow-auto rounded-xl border border-white/10 bg-black/30">
                                    <table className="w-full text-left border-collapse text-xs">
                                        {previewData.headers.length > 0 && (
                                            <thead className="bg-white/10 sticky top-0">
                                                <tr>
                                                    {previewData.headers.map((header, idx) => (
                                                        <th
                                                            key={idx}
                                                            className="px-3 py-2 font-bold text-gray-100 border-b border-white/10 whitespace-nowrap"
                                                        >
                                                            {header}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                        )}
                                        <tbody className="divide-y divide-white/5">
                                            {previewData.rows.map((row, rIdx) => (
                                                <tr key={rIdx} className="hover:bg-white/5">
                                                    {row.map((cell, cIdx) => (
                                                        <td key={cIdx} className="px-3 py-1.5 text-gray-300 whitespace-nowrap">
                                                            {cell}
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                {previewData.totalRows > CSV_MAX_PREVIEW_ROWS && (
                                    <p className="text-[11px] text-gray-400">
                                        Exibindo as primeiras {CSV_MAX_PREVIEW_ROWS} de {previewData.totalRows} linhas. Baixe o arquivo para ver a tabela completa.
                                    </p>
                                )}
                            </div>
                        )}

                        {!isLoadingPreview && !previewError && previewData?.kind === 'text' && (
                            <pre className="max-h-[440px] overflow-auto rounded-xl bg-black/40 border border-white/10 p-4 text-xs font-mono text-gray-200 whitespace-pre-wrap break-words leading-relaxed">
                                {previewData.text}
                            </pre>
                        )}
                    </div>
                )}

                {/* Campo de legenda quando editável no diagramador */}
                {editable && (
                    <div className="border-t border-white/10 px-4 py-2.5 bg-black/20">
                        <input
                            type="text"
                            value={caption}
                            onChange={(e) => onUpdateCaption?.(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            placeholder="Legenda ou descrição opcional do arquivo..."
                            className="w-full bg-transparent text-xs text-gray-200 placeholder-gray-500 outline-none"
                        />
                    </div>
                )}
            </div>

            {!editable && caption && (
                <figcaption className="text-xs text-gray-400 text-center italic mt-1 font-sans">
                    {caption}
                </figcaption>
            )}
        </figure>
    );
}
