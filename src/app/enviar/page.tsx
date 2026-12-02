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


import { Suspense, useEffect, useState, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import { useSubmissionStore } from '@/store/useSubmissionStore';
import { usePendingUploadsStore } from '@/store/usePendingUploadsStore';
import { MainLayoutWrapper } from '@/components/layout/MainLayoutWrapper';

// Diagrammer
import { DiagrammerLayout } from './components/DiagrammerLayout';
import { ReportModal } from '@/components/feedback/ReportModal';
import { useNavigationStore } from '@/store/useNavigationStore';
import Link from 'next/link';

import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { getDraftSubmission } from '@/app/actions/submissions';
import toast from 'react-hot-toast';

function SubmitPageContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { user, loading: authLoading } = useAuth();
    const { currentStep, reset, previewMode, setPreviewMode, setCategory, setTitle, setAuthors, setDescription, setBlocks, setLanguageRegister, setDocsLink, setDriveLink, setActiveDraftId } = useSubmissionStore();
    const clearPendingFiles = usePendingUploadsStore((state) => state.clearPendingFiles);
    const { isReportModalOpen, setReportModalOpen } = useNavigationStore();
    const [isInitializing, setIsInitializing] = useState(true);
    const loadedEditIdRef = useRef<string | null>(null);
    const editParam = searchParams.get('edit') || searchParams.get('editId');

    useEffect(() => {
        const editId = editParam;
        if (!editId) {
            loadedEditIdRef.current = null;
            return;
        }

        // Se já carregamos este post para edição, não recarregue do banco para não sobrescrever o que o usuário está digitando
        if (loadedEditIdRef.current === editId) {
            return;
        }

        const loadEditPost = async () => {
            clearPendingFiles();

            try {
                let loadedData: {
                    title?: string;
                    authors?: string;
                    description?: string;
                    category?: string;
                    language_register?: string;
                    docs_link?: string;
                    drive_link?: string;
                    media_type?: string;
                    media_url?: string;
                } | null = null;
                const { data, error } = await supabase
                    .from('submissions')
                    .select('*')
                    .eq('id', editId)
                    .maybeSingle();

                if (data && !error) {
                    loadedData = data;
                } else {
                    const draftRes = await getDraftSubmission(editId);
                    if (draftRes?.success && draftRes.data) {
                        loadedData = draftRes.data;
                    }
                }

                if (loadedData) {
                    loadedEditIdRef.current = editId;
                    setActiveDraftId(editId);
                    setTitle(loadedData.title || '');
                    setAuthors(loadedData.authors || '');
                    setDescription(loadedData.description || '');
                    setCategory(loadedData.category || '');
                    if (loadedData.language_register) {
                        setLanguageRegister(loadedData.language_register);
                    }
                    if (loadedData.docs_link) setDocsLink(loadedData.docs_link);
                    if (loadedData.drive_link) setDriveLink(loadedData.drive_link);

                    if (loadedData.category === 'Arte') {
                        setPreviewMode('arte');
                    } else {
                        setPreviewMode('fluxo');
                    }

                    // Populate diagrammer blocks if sdocx
                    if (loadedData.media_type === 'sdocx' && loadedData.media_url) {
                        try {
                            const blocks = JSON.parse(loadedData.media_url);
                            if (Array.isArray(blocks)) {
                                setBlocks(blocks);
                            }
                        } catch (e) {
                            console.error('Error parsing blocks', e);
                        }
                    }

                    toast.success('Projeto carregado para edição!');
                }
            } catch (e) {
                console.error('Error loading edit post:', e);
            }
        };

        if (user && !authLoading) {
            loadEditPost();
        }
    }, [editParam, user?.id, authLoading, setTitle, setAuthors, setDescription, setCategory, setBlocks, setLanguageRegister, setDocsLink, setDriveLink, setPreviewMode, setActiveDraftId, clearPendingFiles]);

    useEffect(() => {
        const timeout = setTimeout(() => {
            if (isInitializing) {
                console.warn('Submission initialization timeout');
                setIsInitializing(false);
            }
        }, 5000);

        if (!authLoading) {
            if (!user) {
                router.push('/login?next=/enviar');
                return;
            }
            setIsInitializing(false);
            clearTimeout(timeout);
        }

        return () => clearTimeout(timeout);
    }, [authLoading, user, router, isInitializing]);

    if (authLoading || isInitializing) {
        return (
            <div className="min-h-screen bg-background-light dark:bg-background-dark flex items-center justify-center">
                <div className="animate-pulse flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-brand-blue border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-gray-500 font-medium">Iniciando plataforma de submissão...</p>
                </div>
            </div>
        );
    }

    return (
        <MainLayoutWrapper focusMode={true}>
            <div className="relative font-sans text-gray-900 dark:text-gray-100 overflow-x-clip">
                {/* Background Decorative Elements */}
                <div className="fixed inset-0 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#1f2937_1px,transparent_1px)] [background-size:32px_32px] opacity-30 -z-20"></div>

                <main className="relative pt-0 pb-16 z-10">
                    <div className="max-w-[1400px] mx-auto px-4">
                        {/* Removido o Wizard antigo e incluído o Diagramador */}
                        <AnimatePresence mode="wait" initial={false}>
                            <motion.div
                                key="diagrammer"
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                                transition={{ duration: 0.4 }}
                            >
                                <DiagrammerLayout editId={editParam} />
                            </motion.div>
                        </AnimatePresence>
                    </div>
                </main>
            </div>
            <ReportModal
                isOpen={isReportModalOpen}
                onClose={() => setReportModalOpen(false)}
            />
        </MainLayoutWrapper>
    );
}

export default function SubmitPage() {
    return (
        <Suspense fallback={<div className="min-h-screen bg-background-dark flex items-center justify-center">Carregando...</div>}>
            <SubmitPageContent />
        </Suspense>
    );
}


