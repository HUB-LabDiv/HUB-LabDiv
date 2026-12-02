'use client';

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

import React, { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { createDrop } from '@/app/actions/drops';

const emptySubscribe = () => () => {};

const MAX_DROP_CHARS = 2000;
const THREAD_PART_MAX_CHARS = 1950;

interface SendTextToLogsModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialContent: string;
    onSentSuccess: (sentAtIso: string) => void;
}

interface ThreadResumeState {
    parts: string[];
    nextIndex: number;
    parentId?: string;
}

/**
 * Converte HTML/Markdown de um TextBlock em texto limpo para os Logs,
 * preservando quebras de parágrafo, texto/URL de links úteis e fórmulas `$...$` / `$$...$$`.
 */
function convertRichTextToCleanLogsText(raw: string): string {
    if (!raw) return '';

    let working = raw;

    // 1. Se houver HTML, extrair estrutura semântica preservando parágrafos, listas, links e fórmulas
    if (typeof window !== 'undefined' && /<[a-z][\s\S]*>/i.test(working)) {
        try {
            const doc = new DOMParser().parseFromString(working, 'text/html');

            const serializeNode = (node: Node): string => {
                if (node.nodeType === Node.TEXT_NODE) {
                    return node.textContent || '';
                }
                if (node.nodeType !== Node.ELEMENT_NODE) {
                    return '';
                }

                const el = node as Element;
                const tag = el.tagName.toLowerCase();

                if (tag === 'br') return '\n';
                if (tag === 'hr') return '\n\n---\n\n';

                if (tag === 'a') {
                    const href = (el.getAttribute('href') || '').trim();
                    const label = Array.from(el.childNodes).map(serializeNode).join('').trim();
                    const isSafeHref =
                        Boolean(href) &&
                        !href.startsWith('javascript:') &&
                        !href.startsWith('data:');

                    if (!isSafeHref) return label;
                    if (!label || label === href || label.includes(href)) return href;
                    return `${label} (${href})`;
                }

                const childrenText = Array.from(el.childNodes).map(serializeNode).join('');

                if (tag === 'li') {
                    const cleanItem = childrenText.trim();
                    return cleanItem ? `• ${cleanItem}\n` : '';
                }

                if (tag === 'td' || tag === 'th') {
                    return `${childrenText.trim()} | `;
                }

                if (tag === 'tr') {
                    const row = childrenText.replace(/\s*\|\s*$/, '').trim();
                    return row ? `${row}\n` : '';
                }

                if (['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'ul', 'ol', 'table'].includes(tag)) {
                    const trimmed = childrenText.trim();
                    return trimmed ? `\n\n${trimmed}\n\n` : '\n\n';
                }

                return childrenText;
            };

            working = Array.from(doc.body.childNodes).map(serializeNode).join('');
        } catch {
            working = working.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
        }
    }

    // 2. Proteger fórmulas LaTeX ($...$ e $$...$$) antes de limpar marcadores Markdown
    const mathPlaceholders: string[] = [];
    const protectMath = (input: string) =>
        input.replace(/\$\$[\s\S]*?\$\$|\$[^\n$]+?\$/g, (match) => {
            const idx = mathPlaceholders.length;
            mathPlaceholders.push(match);
            return `__LABDIV_MATH_${idx}__`;
        });

    const restoreMath = (input: string) =>
        input.replace(/__LABDIV_MATH_(\d+)__/g, (_, idxStr) => mathPlaceholders[Number(idxStr)] ?? '');

    working = protectMath(working);

    // 3. Limpar diretivas e marcadores Markdown mantendo o conteúdo legível
    working = working
        .replace(/\[\/?align(?:=[^\]]+)?\]/gi, '')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => {
            const cleanLabel = label.trim();
            if (!cleanLabel || cleanLabel === url || cleanLabel.includes(url)) return url;
            return `${cleanLabel} (${url})`;
        })
        .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
        .replace(/^[ \t]*>[ \t]?/gm, '')
        .replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1$2')
        .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1$2');

    working = restoreMath(working);

    return working
        .replace(/\u00A0/g, ' ')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Divide um texto longo em partes de no máximo `maxLen` caracteres,
 * priorizando quebras por parágrafo, linha, frase e palavra (sem cortar palavras ao meio quando evitável).
 */
function splitTextIntoThreadParts(text: string, maxLen = THREAD_PART_MAX_CHARS): string[] {
    const normalized = text.trim();
    if (!normalized) return [];
    if (normalized.length <= maxLen) return [normalized];

    const parts: string[] = [];
    let current = '';

    const pushCurrent = () => {
        const trimmed = current.trim();
        if (trimmed) {
            parts.push(trimmed);
        }
        current = '';
    };

    const appendUnit = (unit: string, separator: string) => {
        const cleanUnit = unit.trim();
        if (!cleanUnit) return;

        if (!current) {
            if (cleanUnit.length <= maxLen) {
                current = cleanUnit;
                return;
            }
        } else {
            const candidate = `${current}${separator}${cleanUnit}`;
            if (candidate.length <= maxLen) {
                current = candidate;
                return;
            }
            pushCurrent();
            if (cleanUnit.length <= maxLen) {
                current = cleanUnit;
                return;
            }
        }

        // Unidade maior que maxLen: tenta quebrar em granularidades menores
        if (separator === '\n\n') {
            const lines = cleanUnit.split('\n');
            if (lines.length > 1) {
                for (const line of lines) appendUnit(line, '\n');
                return;
            }
        }

        if (separator !== ' ') {
            const sentences = cleanUnit.split(/(?<=[.!?…])\s+/);
            if (sentences.length > 1) {
                for (const sentence of sentences) appendUnit(sentence, ' ');
                return;
            }
        }

        // Último recurso antes de cortar palavra: quebrar por espaços
        const words = cleanUnit.split(/\s+/);
        if (words.length > 1) {
            for (const word of words) {
                if (word.length > maxLen) {
                    pushCurrent();
                    for (let i = 0; i < word.length; i += maxLen) {
                        parts.push(word.slice(i, i + maxLen));
                    }
                    continue;
                }
                const next = current ? `${current} ${word}` : word;
                if (next.length <= maxLen) {
                    current = next;
                } else {
                    pushCurrent();
                    current = word;
                }
            }
            return;
        }

        // Token único gigante sem espaços
        for (let i = 0; i < cleanUnit.length; i += maxLen) {
            parts.push(cleanUnit.slice(i, i + maxLen));
        }
    };

    const paragraphs = normalized.split(/\n{2,}/);
    for (const para of paragraphs) {
        appendUnit(para, '\n\n');
    }
    pushCurrent();

    return parts;
}

export function SendTextToLogsModal(props: SendTextToLogsModalProps) {
    const isClient = useSyncExternalStore(
        emptySubscribe,
        () => true,
        () => false
    );

    if (!props.isOpen || !isClient) return null;

    return <SendTextToLogsModalContent {...props} />;
}

function SendTextToLogsModalContent({
    onClose,
    initialContent,
    onSentSuccess,
}: SendTextToLogsModalProps) {
    const [text, setText] = useState(() => convertRichTextToCleanLogsText(initialContent));
    const [isSending, setIsSending] = useState(false);
    const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [resumeState, setResumeState] = useState<ThreadResumeState | null>(null);

    const trimmedText = text.trim();
    const charCount = trimmedText.length;
    const isOverLimit = charCount > MAX_DROP_CHARS;
    const excessCount = charCount - MAX_DROP_CHARS;

    const handleSendSingle = async () => {
        if (!trimmedText || isOverLimit || isSending) return;

        setIsSending(true);
        setErrorMsg(null);
        setProgress(null);

        try {
            const res = await createDrop(trimmedText);
            if (!res || res.error || !res.success) {
                setErrorMsg(res?.error || 'Não foi possível enviar o texto aos Logs.');
                return;
            }

            toast.success('Texto enviado para moderação nos Logs! O bloco permaneceu intacto no post.');
            onSentSuccess(new Date().toISOString());
            onClose();
        } catch (err) {
            console.error('Erro ao enviar drop único:', err);
            setErrorMsg('Erro inesperado ao enviar o texto aos Logs.');
        } finally {
            setIsSending(false);
        }
    };

    const sendThreadFromState = async (state: ThreadResumeState) => {
        if (isSending) return;
        setIsSending(true);
        setErrorMsg(null);

        let currentParentId = state.parentId;
        const { parts, nextIndex } = state;

        try {
            for (let i = nextIndex; i < parts.length; i++) {
                setProgress({ current: i + 1, total: parts.length });
                const res = await createDrop(parts[i], i === 0 ? undefined : currentParentId);

                if (!res || res.error || !res.success || !res.data?.id) {
                    setResumeState({
                        parts,
                        nextIndex: i,
                        parentId: currentParentId,
                    });
                    setErrorMsg(
                        res?.error ||
                            `Falha ao enviar a parte ${i + 1} de ${parts.length}. Você pode retomar sem duplicar as partes já enviadas.`
                    );
                    return;
                }

                if (i === 0) {
                    currentParentId = res.data.id;
                }
            }

            setResumeState(null);
            toast.success(
                `Fio com ${parts.length} partes enviado para moderação nos Logs! O bloco permaneceu intacto no post.`
            );
            onSentSuccess(new Date().toISOString());
            onClose();
        } catch (err) {
            console.error('Erro ao enviar fio aos Logs:', err);
            setErrorMsg('Erro de conexão durante o envio do fio. Use o botão de retomar para continuar.');
        } finally {
            setIsSending(false);
            setProgress(null);
        }
    };

    const handleSplitAndSendThread = async () => {
        if (!trimmedText || isSending) return;
        const parts = splitTextIntoThreadParts(trimmedText, THREAD_PART_MAX_CHARS);
        if (parts.length === 0) return;

        await sendThreadFromState({
            parts,
            nextIndex: 0,
            parentId: undefined,
        });
    };

    const handleResumeThread = async () => {
        if (!resumeState || isSending) return;
        await sendThreadFromState(resumeState);
    };

    const handleBackdropClose = () => {
        if (isSending) return;
        onClose();
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-background-dark/85 backdrop-blur-md"
            onClick={handleBackdropClose}
        >
            <div
                className="w-full max-w-2xl max-h-[90vh] bg-background-dark border border-brand-red/40 shadow-[0_0_40px_rgba(241,67,67,0.2)] rounded-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex justify-between items-center p-3 sm:p-4 border-b border-gray-800 bg-[#1E1E1E]">
                    <div className="flex items-center gap-2 text-brand-red">
                        <span className="material-symbols-outlined text-2xl">bolt</span>
                        <div>
                            <h3 className="font-bold uppercase tracking-wider text-sm sm:text-base">
                                Enviar Texto aos Logs
                            </h3>
                            <p className="text-[11px] text-gray-400 font-normal">
                                O texto será enviado para moderação nos Logs sem alterar este bloco do post.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleBackdropClose}
                        disabled={isSending}
                        className="text-gray-400 hover:text-white transition-colors p-1 rounded-lg hover:bg-gray-800 disabled:opacity-40"
                        title="Fechar"
                    >
                        <span className="material-symbols-outlined">close</span>
                    </button>
                </div>

                {/* Body */}
                <div className="p-4 sm:p-5 flex flex-col gap-4 overflow-y-auto">
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                            <label
                                htmlFor="send-to-logs-textarea"
                                className="text-xs font-bold uppercase tracking-wider text-gray-300"
                            >
                                Texto editável para os Logs
                            </label>
                            <span
                                className={`text-xs font-mono font-bold ${
                                    isOverLimit
                                        ? 'text-brand-red'
                                        : charCount > 1800
                                          ? 'text-brand-yellow'
                                          : 'text-gray-400'
                                }`}
                            >
                                {charCount} / {MAX_DROP_CHARS}
                            </span>
                        </div>

                        <textarea
                            id="send-to-logs-textarea"
                            value={text}
                            onChange={(e) => {
                                setText(e.target.value);
                                setErrorMsg(null);
                            }}
                            disabled={isSending || Boolean(resumeState)}
                            rows={10}
                            placeholder="Edite o texto que será enviado aos Logs..."
                            className="w-full rounded-xl bg-[#151515] border border-gray-700/80 focus:border-brand-red/60 focus:outline-none p-3.5 text-sm text-gray-100 leading-relaxed resize-y disabled:opacity-60"
                        />

                        <p className="text-[11px] text-gray-500">
                            Alterações feitas aqui ajustam apenas o envio aos Logs e não modificam o conteúdo do bloco no seu post.
                        </p>
                    </div>

                    {/* Alerta de excedente */}
                    {isOverLimit && !resumeState && (
                        <div className="rounded-xl bg-brand-red/15 border border-brand-red/50 p-3.5 flex items-start gap-2.5 text-xs text-red-200">
                            <span className="material-symbols-outlined text-brand-red text-[20px] shrink-0">
                                warning
                            </span>
                            <div>
                                <p className="font-bold text-brand-red uppercase tracking-wide">
                                    Limite de {MAX_DROP_CHARS} caracteres excedido em {excessCount}{' '}
                                    {excessCount === 1 ? 'caractere' : 'caracteres'}
                                </p>
                                <p className="text-gray-300 mt-1">
                                    Você pode reduzir o texto manualmente acima ou dividi-lo automaticamente em um fio (thread) sequencial com partes de até {THREAD_PART_MAX_CHARS} caracteres.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Progresso do fio */}
                    {progress && (
                        <div className="rounded-xl bg-brand-yellow/10 border border-brand-yellow/30 p-3 flex items-center gap-2.5 text-xs text-brand-yellow font-bold">
                            <span className="material-symbols-outlined animate-spin text-[18px]">
                                progress_activity
                            </span>
                            <span>
                                Enviando parte {progress.current}/{progress.total}...
                            </span>
                        </div>
                    )}

                    {/* Erro / Retomada */}
                    {errorMsg && (
                        <div className="rounded-xl bg-brand-red/15 border border-brand-red/60 p-3.5 flex flex-col gap-2 text-xs text-red-200">
                            <div className="flex items-start gap-2">
                                <span className="material-symbols-outlined text-brand-red text-[18px] shrink-0">
                                    error
                                </span>
                                <span>{errorMsg}</span>
                            </div>
                            {resumeState && (
                                <p className="text-[11px] text-gray-300">
                                    Partes já enviadas: {resumeState.nextIndex} de {resumeState.parts.length}. Clique em retomar para enviar apenas as restantes.
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 p-3 sm:p-4 border-t border-gray-800 bg-[#1A1A1A]">
                    <button
                        type="button"
                        onClick={handleBackdropClose}
                        disabled={isSending}
                        className="px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider text-gray-300 bg-gray-800 hover:bg-gray-700 transition-colors disabled:opacity-40"
                    >
                        Cancelar
                    </button>

                    {resumeState ? (
                        <button
                            type="button"
                            onClick={handleResumeThread}
                            disabled={isSending}
                            className="px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider bg-brand-red text-white hover:bg-brand-red/90 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <span className="material-symbols-outlined text-[16px]">replay</span>
                            <span>
                                {isSending && progress
                                    ? `Enviando parte ${progress.current}/${progress.total}...`
                                    : `Retomar da parte ${resumeState.nextIndex + 1}/${resumeState.parts.length}`}
                            </span>
                        </button>
                    ) : isOverLimit ? (
                        <button
                            type="button"
                            onClick={handleSplitAndSendThread}
                            disabled={isSending || charCount === 0}
                            className="px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider bg-brand-red text-white hover:bg-brand-red/90 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <span className="material-symbols-outlined text-[16px]">account_tree</span>
                            <span>
                                {isSending && progress
                                    ? `Enviando parte ${progress.current}/${progress.total}...`
                                    : 'Dividir em Thread (fio)'}
                            </span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleSendSingle}
                            disabled={isSending || charCount === 0}
                            className="px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider bg-brand-red text-white hover:bg-brand-red/90 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <span className="material-symbols-outlined text-[16px]">bolt</span>
                            <span>{isSending ? 'Enviando...' : 'Enviar aos Logs'}</span>
                        </button>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
}
