'use server';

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


import crypto from 'node:crypto';
import { createServerSupabase, createSupabaseStatic } from '@/lib/supabase/server';
import { createAdminSupabase } from '@/lib/supabase/admin';
import { PostDTO, mapToPostDTO, mapToAdminPostDTO } from '@/dtos/media';
import { unstable_cache, revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { after } from 'next/server';
import { SubmissionSchema } from '@/lib/validations';
import { z } from 'zod';
import { sendAutomaticNotification } from './notifications';
import { postMatchesMediaTypes } from '@/lib/media-utils';
import { verifyAdminToken } from '@/lib/auth/admin-token';
import { getProfileDisplayName } from '@/lib/profile-visibility';
import type { Block } from '@/app/enviar/schema';
import type { HubCcPromoteResponse } from '@/lib/aurtistic-union-contracts';
import { resolveAurtisticServerBaseUrlFromHost } from '@/lib/aurtistic-base-url';

async function resolveAurtisticBaseUrlForPromote(): Promise<string> {
    const headerList = await headers();
    const host = headerList.get('x-forwarded-host') || headerList.get('host') || '';
    return resolveAurtisticServerBaseUrlFromHost(host);
}

function collectSubmissionCcAssetIds(blocks: Block[]): string[] {
    const assetIds = new Set<string>();
    const collectFromObj = (obj: unknown) => {
        if (!obj || typeof obj !== 'object') return;
        const record = obj as Record<string, unknown>;
        if (typeof record.ccAssetId === 'string' && record.ccAssetId.trim()) {
            assetIds.add(record.ccAssetId.trim());
        }
        if (Array.isArray(record.ccAssetIds)) {
            for (const id of record.ccAssetIds) {
                if (typeof id === 'string' && id.trim()) assetIds.add(id.trim());
            }
        }
    };

    for (const block of blocks) {
        if (!block || !block.content || typeof block.content !== 'object') continue;
        const content = block.content as Record<string, unknown>;
        collectFromObj(content);

        if (block.type === 'carousel') {
            for (const listKey of ['urls', 'items', 'images', 'slides'] as const) {
                const list = content[listKey];
                if (Array.isArray(list)) {
                    for (const entry of list) collectFromObj(entry);
                }
            }
            if (content.itemsMeta && typeof content.itemsMeta === 'object') {
                for (const metaVal of Object.values(content.itemsMeta as Record<string, unknown>)) {
                    collectFromObj(metaVal);
                }
            }
        }
    }

    return Array.from(assetIds);
}

function rewriteSubmissionBlocksWithPromotedUrls(blocks: Block[], promoteRes: HubCcPromoteResponse): Block[] {
    const urlMap = promoteRes.urlMap || {};
    const byAssetId = new Map((promoteRes.promoted || []).map((item) => [item.ccAssetId, item]));

    const resolveMappedUrl = (ccAssetId: string | undefined, rawUrl: unknown): string | undefined => {
        if (typeof rawUrl === 'string' && urlMap[rawUrl]) return urlMap[rawUrl];
        if (ccAssetId && urlMap[ccAssetId]) return urlMap[ccAssetId];
        if (ccAssetId) {
            const promoted = byAssetId.get(ccAssetId);
            if (promoted?.publicUrl) return promoted.publicUrl;
        }
        return undefined;
    };

    const rewriteEntry = (record: Record<string, unknown>): Record<string, unknown> => {
        const next: Record<string, unknown> = { ...record };
        const ccId = typeof next.ccAssetId === 'string' ? next.ccAssetId.trim() : undefined;
        const itemInfo = ccId ? byAssetId.get(ccId) : undefined;
        const mappedMainUrl = resolveMappedUrl(ccId, next.url) || resolveMappedUrl(ccId, next.previewUrl);
        const mappedPreviewUrl =
            resolveMappedUrl(ccId, next.previewUrl) || itemInfo?.previewUrl || mappedMainUrl;

        if (mappedMainUrl) {
            next.url = mappedMainUrl;
        }
        if (mappedPreviewUrl && (typeof next.previewUrl === 'string' || itemInfo?.previewUrl || mappedMainUrl)) {
            next.previewUrl = mappedPreviewUrl;
        }
        if (itemInfo?.posterUrl) {
            next.posterUrl = itemInfo.posterUrl;
        }
        if (next.status === 'draft_staged' && (mappedMainUrl || itemInfo?.status === 'published_cc')) {
            next.status = 'published_cc';
        }
        return next;
    };

    return blocks.map((block) => {
        if (!block || !block.content || typeof block.content !== 'object') return block;
        const nextContent = rewriteEntry(block.content as Record<string, unknown>);

        if (block.type === 'carousel') {
            for (const listKey of ['urls', 'items', 'images', 'slides'] as const) {
                const list = nextContent[listKey];
                if (Array.isArray(list)) {
                    nextContent[listKey] = list.map((entry) => {
                        if (typeof entry === 'string') return urlMap[entry] || entry;
                        if (entry && typeof entry === 'object') {
                            return rewriteEntry(entry as Record<string, unknown>);
                        }
                        return entry;
                    });
                }
            }
            if (nextContent.itemsMeta && typeof nextContent.itemsMeta === 'object' && !Array.isArray(nextContent.itemsMeta)) {
                const updatedMeta: Record<string, unknown> = {};
                for (const [keyUrl, rawMeta] of Object.entries(nextContent.itemsMeta as Record<string, unknown>)) {
                    const metaObj =
                        rawMeta && typeof rawMeta === 'object'
                            ? rewriteEntry(rawMeta as Record<string, unknown>)
                            : rawMeta;
                    const ccId =
                        metaObj && typeof metaObj === 'object' && typeof (metaObj as Record<string, unknown>).ccAssetId === 'string'
                            ? String((metaObj as Record<string, unknown>).ccAssetId).trim()
                            : undefined;
                    const mappedKey = resolveMappedUrl(ccId, keyUrl) || keyUrl;
                    updatedMeta[mappedKey] = metaObj;
                }
                nextContent.itemsMeta = updatedMeta;
            }
        }

        return { ...block, content: nextContent };
    });
}

async function promoteCcAssetsBeforeSubmissionPersist(opts: {
    mediaUrl?: string;
    contentBlocks?: unknown;
    hubPostId: string | null;
}): Promise<{ mediaUrl?: string; contentBlocks?: unknown }> {
    let parsedBlocks: Block[] | null = null;
    let blocksCameFromMediaUrl = false;

    if (Array.isArray(opts.contentBlocks)) {
        parsedBlocks = opts.contentBlocks as Block[];
    } else if (typeof opts.mediaUrl === 'string' && opts.mediaUrl.trim().startsWith('[')) {
        try {
            const parsed = JSON.parse(opts.mediaUrl);
            if (Array.isArray(parsed)) {
                parsedBlocks = parsed as Block[];
                blocksCameFromMediaUrl = true;
            }
        } catch {
            // Não é JSON de blocos
        }
    }

    if (!parsedBlocks || parsedBlocks.length === 0) {
        return { mediaUrl: opts.mediaUrl, contentBlocks: opts.contentBlocks };
    }

    const assetIds = collectSubmissionCcAssetIds(parsedBlocks);
    if (assetIds.length === 0) {
        return { mediaUrl: opts.mediaUrl, contentBlocks: opts.contentBlocks };
    }

    try {
        const aurtisticBase = await resolveAurtisticBaseUrlForPromote();
        const s2sSecret = process.env.HUB_SSO_SECRET || process.env.ADMIN_SECRET_KEY || 'hub-default-sso-secret';
        const bodyStr = JSON.stringify({ assetIds, hubPostId: opts.hubPostId || null });
        const hmac = crypto.createHmac('sha256', s2sSecret).update(bodyStr).digest('hex');

        const res = await fetch(`${aurtisticBase}/api/hub/cc-promote`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${s2sSecret}`,
                'x-hub-signature': hmac,
            },
            body: bodyStr,
            signal: AbortSignal.timeout(15000),
        });

        if (!res.ok) {
            return { mediaUrl: opts.mediaUrl, contentBlocks: opts.contentBlocks };
        }

        const promoteData = (await res.json().catch(() => null)) as HubCcPromoteResponse | null;
        if (!promoteData?.ok) {
            return { mediaUrl: opts.mediaUrl, contentBlocks: opts.contentBlocks };
        }

        const rewrittenBlocks = rewriteSubmissionBlocksWithPromotedUrls(parsedBlocks, promoteData);
        const nextMediaUrl = blocksCameFromMediaUrl
            ? JSON.stringify(rewrittenBlocks)
            : typeof opts.mediaUrl === 'string' && promoteData.urlMap?.[opts.mediaUrl]
                ? promoteData.urlMap[opts.mediaUrl]
                : opts.mediaUrl;

        return {
            mediaUrl: nextMediaUrl,
            contentBlocks: Array.isArray(opts.contentBlocks) ? rewrittenBlocks : opts.contentBlocks,
        };
    } catch (err) {
        console.error('[submissions.ts] Erro ao promover ativos CC no Aurtistic:', err);
        return { mediaUrl: opts.mediaUrl, contentBlocks: opts.contentBlocks };
    }
}

export interface AdminUpdate {
    status?: string;
    admin_feedback?: string | null;
    is_featured?: boolean;
    title?: string;
    authors?: string;
    category?: string;
    description?: string;
    tags?: string[];
    isotopes?: string[];
    media_url?: string | string[];
    external_link?: string | null;
    technical_details?: string | null;
    is_priority?: boolean;
    event_date?: string | null;
    whatsapp?: string | null;
    pseudonym?: string | null;
    event_year?: number | null;
    media_type?: string;
    co_authors?: string[] | null;
    testimonial?: string | null;
    alt_text?: string | null;
    quiz?: any;
    is_historical?: boolean;
    is_golden_standard?: boolean;
}

export interface FetchParams {
    page: number;
    limit: number;
    query: string;
    categories?: string[];
    excludeCategories?: string[];
    institutes?: string[];
    mediaTypes?: string[];
    sort: 'recentes' | 'antigas';
    author?: string;
    is_featured?: boolean;
    is_golden_standard?: boolean;
    is_historical?: boolean;
    years?: number[];
    feedScope?: 'todos' | 'seguindo';
}

export async function fetchSubmissions({ page, limit, query, categories, excludeCategories, institutes, mediaTypes, sort, author, is_featured: featured, years, is_golden_standard, is_historical, feedScope }: FetchParams): Promise<{ items: { post: PostDTO }[], hasMore: boolean }> {
    const supabaseServer = await createServerSupabase();
    let queryBuilder = supabaseServer
        .from('submissions')
        .select('*, profiles(avatar_url, xp, level, is_labdiv), energy_reactions, atomic_excitation', { count: 'exact' })
        .eq('status', 'aprovado')
        .neq('moderation_status', 'suspended');

    if (feedScope === 'seguindo') {
        const { data: { user } } = await supabaseServer.auth.getUser();
        if (user) {
            const { data: follows } = await supabaseServer
                .from('follows')
                .select('following_id')
                .eq('follower_id', user.id);
            if (follows && follows.length > 0) {
                const followingIds = follows.map(f => f.following_id);
                queryBuilder = queryBuilder.in('user_id', followingIds);
            } else {
                // Se não segue ninguém, retorna vazio imediatamente sem disparar erro PostgREST 400
                return { items: [], hasMore: false };
            }
        } else {
             // Se não estiver logado mas tentar acessar seguindo, retorna vazio
             return { items: [], hasMore: false };
        }
    }

    if (featured) queryBuilder = queryBuilder.eq('is_featured', true);
    if (is_golden_standard !== undefined) queryBuilder = queryBuilder.eq('is_golden_standard', is_golden_standard);
    if (is_historical !== undefined) queryBuilder = queryBuilder.eq('is_historical', is_historical);
    if (categories && categories.length > 0) queryBuilder = queryBuilder.in('category', categories);
    if (institutes && institutes.length > 0) {
        const cleanInstitutes = institutes.map(i => i.toLowerCase()).filter(i => i !== 'todos');
        if (cleanInstitutes.length > 0) {
            queryBuilder = queryBuilder.in('institute', cleanInstitutes);
        }
    }
    if (excludeCategories && excludeCategories.length > 0) {
        queryBuilder = queryBuilder.not('category', 'in', `(${excludeCategories.join(',')})`);
    }
    if (author) queryBuilder = queryBuilder.eq('authors', author);

    if (mediaTypes && mediaTypes.length > 0) {
        // Busca ampla no banco de dados para cobrir tanto o tipo raiz quanto posts compostos (SDOCX / blocos múltiplos)
        const orClauses: string[] = [];
        orClauses.push(`media_type.in.(${mediaTypes.join(',')})`);
        orClauses.push(`media_type.eq.sdocx`);

        if (mediaTypes.includes('video')) {
            orClauses.push(`media_url.ilike.%youtube%`);
            orClauses.push(`media_url.ilike.%youtu.be%`);
            orClauses.push(`media_url.ilike.%vimeo%`);
            orClauses.push(`media_url.ilike.%"type":"video"%`);
            orClauses.push(`media_url.ilike.%.mp4%`);
            orClauses.push(`description.ilike.%youtube.com%`);
            orClauses.push(`description.ilike.%youtu.be%`);
        }
        if (mediaTypes.includes('image')) {
            orClauses.push(`media_url.ilike.%"type":"image"%`);
            orClauses.push(`media_url.ilike.%"type":"carousel"%`);
            orClauses.push(`media_url.ilike.%.jpg%`);
            orClauses.push(`media_url.ilike.%.png%`);
            orClauses.push(`media_url.ilike.%.webp%`);
            orClauses.push(`media_url.ilike.%cloudinary.com%`);
        }
        if (mediaTypes.includes('pdf')) {
            orClauses.push(`media_url.ilike.%.pdf%`);
            orClauses.push(`media_url.ilike.%"type":"pdf"%`);
        }
        if (mediaTypes.includes('text') || mediaTypes.includes('sdocx')) {
            orClauses.push(`media_type.eq.text`);
            orClauses.push(`media_type.eq.sdocx`);
            orClauses.push(`media_url.ilike.%"type":"html"%`);
        }

        queryBuilder = queryBuilder.or(orClauses.join(','));
    }

    if (years && years.length > 0) {
        const orConditions = years.map(y => `and(event_date.gte.${y}-01-01T00:00:00Z,event_date.lte.${y}-12-31T23:59:59Z)`).join(',');
        queryBuilder = queryBuilder.or(orConditions);
    }

    if (query) {
        if (query.startsWith('#')) {
            const tag = query.substring(1).trim();
            if (tag) queryBuilder = queryBuilder.contains('tags', [tag]);
        } else {
            queryBuilder = queryBuilder.or(`title.ilike.%${query}%,description.ilike.%${query}%,authors.ilike.%${query}%`);
        }
    }

    queryBuilder = queryBuilder.order('created_at', { ascending: sort === 'antigas' });
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    queryBuilder = queryBuilder.range(from, to);

    const { data: submissions, error, count } = await queryBuilder;
    if (error) {
        // Quiet in production
        return { items: [], hasMore: false };
    }
    if (!submissions) return { items: [], hasMore: false };

    // Análise profunda de todos os elementos e blocos do post
    const matchedSubs = (mediaTypes && mediaTypes.length > 0)
        ? submissions.filter(sub => postMatchesMediaTypes(sub, mediaTypes))
        : submissions;

    const items = matchedSubs.map(sub => ({
        post: mapToPostDTO(sub, undefined, (sub as any).profiles?.avatar_url)
    }));

    const hasMore = count ? from + submissions.length < count : false;
    return { items, hasMore };
}

export async function fetchTrendingSubmissions(institute?: string): Promise<{ post: PostDTO }[]> {
    const supabaseServer = await createSupabaseStatic();
    let queryBuilder = supabaseServer
        .from('submissions')
        .select('*, profiles(avatar_url, xp, level, is_labdiv), like_count')
        .eq('status', 'aprovado')
        .neq('moderation_status', 'suspended')
        .neq('category', 'Arte');

    if (institute && institute.trim() && institute.toLowerCase() !== 'todos') {
        queryBuilder = queryBuilder.eq('institute', institute.toLowerCase());
    }

    const { data: submissions, error } = await queryBuilder
        .order('views', { ascending: false })
        .limit(6);

    if (error || !submissions) return [];

    return submissions.map(sub => ({
        post: mapToPostDTO(sub)
    }));
}

export const getFeaturedSubmissions = unstable_cache(
    async (limit: number = 10): Promise<{ post: PostDTO }[]> => {
        const supabaseServer = await createSupabaseStatic();
        const { data: submissions, error } = await supabaseServer
            .from('submissions')
            .select('*, profiles(avatar_url, xp, level, is_labdiv)')
            .eq('status', 'aprovado')
            .neq('moderation_status', 'suspended')
            .neq('category', 'Arte')
            .eq('is_featured', true)
            .order('created_at', { ascending: false })
            .limit(limit);

        if (error || !submissions) return [];

        return submissions.map(sub => ({
            post: mapToPostDTO(sub)
        }));
    },
    ['featured-submissions-v2'],
    { revalidate: 60 }
);

export const getInstitutoMapSubmissions = unstable_cache(
    async (limit: number = 60): Promise<{ post: PostDTO }[]> => {
        const supabaseServer = await createSupabaseStatic();
        const { data: submissions, error } = await supabaseServer
            .from('submissions')
            .select('*, profiles(avatar_url, xp, level, is_labdiv)')
            .eq('status', 'aprovado')
            .neq('moderation_status', 'suspended')
            .order('created_at', { ascending: false })
            .limit(limit);

        if (error || !submissions) return [];

        return submissions.map(sub => ({
            post: mapToPostDTO(sub)
        }));
    },
    ['instituto-map-submissions-v1'],
    { revalidate: 60 }
);

export async function getUserPseudonyms() {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return [];

    const { data, error } = await serverSupabase
        .from('pseudonyms')
        .select('*')
        .eq('user_id', user.id);

    if (error) return [];
    return data;
}

import { v2 as cloudinary } from 'cloudinary';
import { deleteFromFirestick } from '@/lib/firestick-storage';

// Opcional: configurar globalmente se as envs estiverem disponíveis no startup
if (process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    cloudinary.config({
        cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
    });
}

/**
 * Remove fisicamente mídias tanto no Cloudinary quanto no HD do Fire Stick
 */
async function deletePhysicalMedia(supabaseServer: any, mediaUrl: string | null, mediaType: string | null) {
    if (!mediaUrl) return;
    try {
        let urls: string[] = [];
        try {
            urls = JSON.parse(mediaUrl);
        } catch {
            if (mediaUrl.startsWith('["') || mediaUrl.startsWith('[')) {
                urls = JSON.parse(mediaUrl);
            } else {
                urls = [mediaUrl];
            }
        }

        const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
        const apiKey = process.env.CLOUDINARY_API_KEY;
        const apiSecret = process.env.CLOUDINARY_API_SECRET;
        if (cloudName && apiKey && apiSecret) {
            cloudinary.config({
                cloud_name: cloudName,
                api_key: apiKey,
                api_secret: apiSecret,
            });
        }

        for (const url of urls) {
            if (typeof url !== 'string' || !url) continue;

            // 1. Se for mídia Cloudinary
            if (url.includes('cloudinary.com')) {
                if (cloudName && apiKey && apiSecret) {
                    try {
                        const parts = url.split('/upload/');
                        if (parts.length > 1) {
                            let publicIdPath = parts[1].replace(/^v\d+\//, '');
                            const publicId = publicIdPath.replace(/\.[^/.]+$/, "");
                            const resourceType = ['image', 'pdf'].includes(mediaType || '') ? 'image' : 'raw';
                            await cloudinary.uploader.destroy(publicId, { invalidate: true, resource_type: resourceType });
                        }
                    } catch {}
                }

                // Checa se há espelho no Fire Stick e remove
                try {
                    const { data: mirror } = await supabaseServer
                        .from('media_storage_mirrors')
                        .select('backup_url, firestick_filename')
                        .eq('primary_url', url)
                        .maybeSingle();

                    if (mirror?.backup_url || mirror?.firestick_filename) {
                        await deleteFromFirestick(mirror.backup_url || mirror.firestick_filename);
                    }
                    await supabaseServer.from('media_storage_mirrors').delete().eq('primary_url', url);
                } catch {}
            }

            // 2. Se for mídia direta do Fire Stick
            if (url.includes('storage.hublabdiv.com.br') || url.includes('/media/')) {
                try {
                    await deleteFromFirestick(url);
                    await supabaseServer.from('media_storage_mirrors').delete().eq('primary_url', url);
                } catch {}
            }
        }
    } catch {
        // Ignora erros de exclusão física para não travar a exclusão do registro no banco
    }
}


export async function deleteSubmissionAdmin(id: string) {
    try {
        const supabaseServer = await createServerSupabase();

        // 1. Validar Admin
        const { data: { user } } = await supabaseServer.auth.getUser();
        if (!user) return { error: "Não autenticado" };

        const { data: profile } = await supabaseServer.from('profiles').select('is_labdiv').eq('id', user.id).single();
        if (!profile?.is_labdiv) return { error: "Acesso negado: Administrador necessário." };

        // 2. Buscar a mídia para deletar do Cloudinary
        const { data: sub } = await supabaseServer.from('submissions').select('media_url, media_type').eq('id', id).single();
        if (!sub) return { error: "Submissão não encontrada" };

        // 3. Deletar Arquivos Físicos de forma híbrida (Cloudinary + Fire Stick)
        if (sub.media_url && ['image', 'pdf', 'zip', 'sdocx'].includes(sub.media_type)) {
            await deletePhysicalMedia(supabaseServer, sub.media_url, sub.media_type);
        }

        // 4. Deletar do banco de dados Submissions
        const { error } = await supabaseServer.from('submissions').delete().eq('id', id);

        if (error) {
            if (process.env.NODE_ENV === 'development') console.error("Erro ao deletar submissão do banco:", error);
            return { error: error.message };
        }
        return { success: true };
    } catch (e: any) {
        return { error: e.message || "Erro desconhecido" };
    }
}

export async function deleteOwnSubmission(id: string) {
    try {
        const supabaseServer = await createServerSupabase();
        const { data: { user } } = await supabaseServer.auth.getUser();
        if (!user) return { error: "Não autenticado" };

        const { data: sub } = await supabaseServer.from('submissions').select('user_id, media_url, media_type').eq('id', id).single();
        if (!sub) return { error: "Submissão não encontrada" };
        if (sub.user_id !== user.id) return { error: "Acesso negado: Você não é o autor deste post." };

        // Deletar Arquivos Físicos de forma híbrida (Cloudinary + Fire Stick)
        if (sub.media_url && ['image', 'pdf', 'zip', 'sdocx'].includes(sub.media_type)) {
            await deletePhysicalMedia(supabaseServer, sub.media_url, sub.media_type);
        }

        const { error } = await supabaseServer.from('submissions').delete().eq('id', id);
        if (error) return { error: error.message };
        return { success: true };
    } catch (e: any) {
        return { error: e.message || "Erro desconhecido" };
    }
}

export async function revertSubmissionToDraft(id: string) {
    try {
        const supabaseServer = await createServerSupabase();
        const { data: { user } } = await supabaseServer.auth.getUser();
        if (!user) return { error: "Não autenticado" };

        const { data: sub } = await supabaseServer.from('submissions').select('user_id').eq('id', id).single();
        if (!sub) return { error: "Submissão não encontrada" };
        if (sub.user_id !== user.id) return { error: "Acesso negado: Você não é o autor deste post." };

        const { error } = await supabaseServer.from('submissions').update({ status: 'rascunho' }).eq('id', id);
        if (error) return { error: error.message };
        return { success: true };
    } catch (e: any) {
        return { error: e.message || "Erro desconhecido" };
    }
}

export async function saveDraftForShare(payload: {
    title: string;
    authors?: string;
    category?: string;
    institute?: string;
    description?: string;
    media_url?: string;
    media_type?: string;
    quiz?: any;
    reflexoes?: any;
    docs_link?: string;
    drive_link?: string;
    draftId?: string;
}) {
    try {
        const supabaseServer = await createServerSupabase();
        const { data: { user } } = await supabaseServer.auth.getUser();
        
        let client: any = supabaseServer;
        try {
            const { createAdminSupabase } = await import('@/lib/supabase/admin');
            client = createAdminSupabase();
        } catch {}

        const dataToSave: any = {
            title: payload.title || 'Rascunho Sem Título',
            authors: payload.authors || user?.user_metadata?.full_name || 'Autor(a)',
            category: payload.category || 'Outros',
            institute: (payload.institute && String(payload.institute).trim()) ? String(payload.institute).toLowerCase() : 'ifusp',
            description: payload.description || '',
            media_type: payload.media_type || 'sdocx',
            media_url: payload.media_url || '[]',
            quiz: payload.quiz || null,
            reflexoes: payload.reflexoes || null,
            docs_link: payload.docs_link || null,
            drive_link: payload.drive_link || null,
            expires_at: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString()
        };

        if (user) {
            dataToSave.user_id = user.id;
        }

        let targetId = payload.draftId;

        // 1. Tenta salvar / atualizar na tabela shared_drafts
        try {
            if (targetId && targetId !== 'new') {
                const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId);
                if (isUUID) {
                    const { data: existing } = await client
                        .from('shared_drafts')
                        .select('id')
                        .eq('id', targetId)
                        .maybeSingle();

                    if (existing) {
                        const { error: updateError } = await client
                            .from('shared_drafts')
                            .update(dataToSave)
                            .eq('id', targetId);

                        if (!updateError) {
                            return { success: true, draftId: targetId };
                        }
                    }
                }
            }

            const { data: newShared, error: insertSharedError } = await client
                .from('shared_drafts')
                .insert([dataToSave])
                .select('id')
                .single();

            if (!insertSharedError && newShared?.id) {
                return { success: true, draftId: newShared.id };
            }
        } catch (sharedErr) {
            console.warn('Fallback para submissions ao salvar draft compartilhado:', sharedErr);
        }

        // 2. Fallback de contingência para submissions caso a tabela shared_drafts ainda não tenha sido executada
        const subData: any = {
            ...dataToSave,
            status: 'pendente'
        };

        if (targetId && targetId !== 'new') {
            const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId);
            if (isUUID) {
                const { data: existingSub } = await client
                    .from('submissions')
                    .select('id')
                    .eq('id', targetId)
                    .maybeSingle();

                if (existingSub) {
                    const { error: updateSubErr } = await client
                        .from('submissions')
                        .update(subData)
                        .eq('id', targetId);

                    if (!updateSubErr) {
                        return { success: true, draftId: targetId };
                    }
                }
            }
        }

        const { data: newSub, error: insertSubErr } = await client
            .from('submissions')
            .insert([subData])
            .select('id')
            .single();

        if (insertSubErr) {
            return { error: insertSubErr.message };
        }

        return { success: true, draftId: newSub.id };
    } catch (e: any) {
        return { error: e.message || "Erro ao salvar rascunho para compartilhamento" };
    }
}

export async function getDraftSubmission(id: string) {
    try {
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
        if (!isUUID) return { error: "ID de rascunho inválido" };

        const supabaseServer = await createServerSupabase();
        let client: any = supabaseServer;
        try {
            const { createAdminSupabase } = await import('@/lib/supabase/admin');
            client = createAdminSupabase();
        } catch {}

        // 1. Tenta buscar em shared_drafts
        try {
            const { data: sharedDraft, error: sharedErr } = await client
                .from('shared_drafts')
                .select('*')
                .eq('id', id)
                .maybeSingle();

            if (sharedDraft && !sharedErr) {
                // Checa se a prévia expirou (15 dias)
                if (sharedDraft.expires_at && new Date(sharedDraft.expires_at).getTime() < Date.now()) {
                    return { error: "Este link de pré-visualização expirou (limite de 15 dias). Peça ao autor para gerar um novo link de prévia." };
                }

                if (sharedDraft.user_id) {
                    try {
                        const { data: prof } = await client
                            .from('profiles')
                            .select('avatar_url, xp, level, is_labdiv')
                            .eq('id', sharedDraft.user_id)
                            .maybeSingle();
                        if (prof) {
                            sharedDraft.profiles = prof;
                        }
                    } catch {}
                }

                return { success: true, data: sharedDraft };
            }
        } catch (e) {
            console.error('Erro ao buscar em shared_drafts:', e);
        }

        // 2. Tenta buscar em submissions
        const { data: subData, error: subErr } = await client
            .from('submissions')
            .select('*, profiles(avatar_url, xp, level, is_labdiv)')
            .eq('id', id)
            .maybeSingle();

        if (subData && !subErr) {
            return { success: true, data: subData };
        }

        return { error: "Rascunho não encontrado ou indisponível" };
    } catch (e: any) {
        return { error: e.message || "Erro ao carregar rascunho" };
    }
}

export async function createPseudonym(name: string) {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: 'Unauthorized' };

    // Check if it already exists to avoid unique constraint error
    const { data: existing } = await serverSupabase
        .from('pseudonyms')
        .select('*')
        .eq('name', name)
        .single();

    if (existing) {
        return { success: true, data: existing };
    }

    const { data, error } = await serverSupabase
        .from('pseudonyms')
        .insert([{ name, user_id: user.id }])
        .select()
        .single();

    if (error) return { error: error.message };
    return { success: true, data };
}

export async function togglePseudonymActive(id: string, is_active: boolean) {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: 'Unauthorized' };

    const { data, error } = await serverSupabase
        .from('pseudonyms')
        .update({ is_active })
        .eq('id', id)
        .eq('user_id', user.id);

    if (error) return { error: error.message };
    return { success: true, data };
}

export async function deletePseudonym(id: string) {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: 'Unauthorized' };

    const { error } = await serverSupabase
        .from('pseudonyms')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);

    if (error) return { error: error.message };
    return { success: true };
}

export const getTrendingTags = unstable_cache(
    async () => {
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        const supabaseServer = await createSupabaseStatic();
        const { data, error } = await supabaseServer
            .from('submissions')
            .select('tags')
            .eq('status', 'aprovado')
            .gte('created_at', oneWeekAgo.toISOString());

        if (error || !data) return [];
        const tagCounts: Record<string, number> = {};
        data.forEach(sub => sub.tags?.forEach((tag: string) => {
            const t = tag.trim();
            if (t) tagCounts[t] = (tagCounts[t] || 0) + 1;
        }));
        return Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tag]) => tag);
    },
    ['trending-tags-v5'],
    { revalidate: 3600 }
);

export const getSidebarTags = unstable_cache(
    async () => {
        const supabaseServer = await createSupabaseStatic();
        const { data } = await supabaseServer.from('submissions').select('tags').eq('status', 'aprovado').limit(100);
        const tagCounts: Record<string, number> = {};
        data?.forEach(sub => sub.tags?.forEach((tag: string) => {
            const t = tag.trim();
            if (t) tagCounts[t] = (tagCounts[t] || 0) + 1;
        }));
        return Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count }));
    },
    ['sidebar-tags-v2'],
    { revalidate: 60 }
);

export const getUsersInOrbit = unstable_cache(
    async (limit = 5) => {
        const supabaseServer = await createSupabaseStatic();
        let query = supabaseServer
            .from('profiles')
            .select('id, full_name, username, use_nickname, email, avatar_url, xp, level, is_labdiv')
            .eq('review_status', 'approved')
            .eq('is_visible', true)
            .not('email', 'ilike', 'bento.teste%') // Esconde o perfil de teste
            .order('is_labdiv', { ascending: false })
            .order('created_at', { ascending: false });

        if (limit > 0) {
            query = query.limit(limit);
        }

        const { data: profiles } = await query;

        return profiles?.map(p => ({
            id: p.id,
            name: getProfileDisplayName(p),
            handle: p.username ? `@${p.username}` : '',
            avatar: p.avatar_url,
            xp: p.xp,
            level: p.level,
            is_labdiv: p.is_labdiv
        })) || [];
    },
    ['users-in-orbit-v4'],
    { revalidate: 60 }
);

export async function searchProfiles(query: string) {
    if (!query || query.length < 2) return [];

    const supabaseServer = await createServerSupabase();
    const { data: profiles, error } = await supabaseServer
        .from('profiles')
        .select('id, full_name, username, use_nickname, email, avatar_url, xp, level, is_labdiv')
        .eq('review_status', 'approved')
        .eq('is_visible', true)
        .or(`full_name.ilike.%${query}%,email.ilike.%${query}%,username.ilike.%${query}%`)
        .limit(10);

    if (error) return [];

    return profiles?.map(p => ({
        id: p.id,
        name: getProfileDisplayName(p),
        handle: p.username ? `@${p.username}` : '',
        avatar: p.avatar_url,
        xp: p.xp,
        level: p.level,
        is_labdiv: p.is_labdiv
    })) || [];
}

export async function followUser(followingId: string) {
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user) return { success: false, error: 'Não autorizado' };

    const { error } = await supabaseServer
        .from('follows')
        .insert([{ follower_id: user.id, following_id: followingId }]);

    if (error) return { success: false, error: error.message };
    
    // Notification
    const userName = user.user_metadata?.full_name || 'Alguém';
    sendAutomaticNotification({
        userId: followingId,
        type: 'social',
        title: 'Novo Seguidor!',
        message: `${userName} começou a te seguir.`,
        link: `/lab?user=${user.id}`
    }).catch(console.error);

    revalidatePath('/');
    return { success: true };
}

export async function unfollowUser(followingId: string) {
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user) return { success: false, error: 'Não autorizado' };

    const { error } = await supabaseServer
        .from('follows')
        .delete()
        .match({ follower_id: user.id, following_id: followingId });

    if (error) return { success: false, error: error.message };
    revalidatePath('/');
    return { success: true };
}

export async function checkIsFollowing(followingId: string) {
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user) return false;

    const { data } = await supabaseServer
        .from('follows')
        .select('id')
        .match({ follower_id: user.id, following_id: followingId })
        .single();

    return !!data;
}

export async function getFollowStats(userId: string) {
    const supabaseServer = await createServerSupabase();
    
    // Followers: count where following_id = userId
    const { count: followersCount } = await supabaseServer
        .from('follows')
        .select('*', { count: 'exact', head: true })
        .eq('following_id', userId);
        
    // Following: count where follower_id = userId
    const { count: followingCount } = await supabaseServer
        .from('follows')
        .select('*', { count: 'exact', head: true })
        .eq('follower_id', userId);

    return {
        followers: followersCount || 0,
        following: followingCount || 0
    };
}

export async function fetchFollowersList(userId: string) {
    const supabaseServer = await createServerSupabase();
    
    // Pega IDs de quem segue o userId
    const { data: follows } = await supabaseServer
        .from('follows')
        .select('follower_id')
        .eq('following_id', userId);

    if (!follows || follows.length === 0) return [];

    const followerIds = follows.map(f => f.follower_id);

    // Pega os perfis desses IDs
    const { data: profiles } = await supabaseServer
        .from('profiles')
        .select('id, full_name, username, avatar_url, use_nickname, review_status, role')
        .in('id', followerIds)
        .eq('is_visible', true);

    return profiles || [];
}

export async function fetchFollowingList(userId: string) {
    const supabaseServer = await createServerSupabase();
    
    // Pega IDs de quem o userId está seguindo
    const { data: follows } = await supabaseServer
        .from('follows')
        .select('following_id')
        .eq('follower_id', userId);

    if (!follows || follows.length === 0) return [];

    const followingIds = follows.map(f => f.following_id);

    // Pega os perfis desses IDs
    const { data: profiles } = await supabaseServer
        .from('profiles')
        .select('id, full_name, username, avatar_url, use_nickname, review_status, role')
        .in('id', followingIds)
        .eq('is_visible', true);

    return profiles || [];
}

export async function removeFollower(followerId: string) {
    // Current user that is being followed wants to remove someone from their followers list
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user) return { success: false, error: 'Não autorizado' };

    const { error } = await supabaseServer
        .from('follows')
        .delete()
        .match({ follower_id: followerId, following_id: user.id });

    if (error) return { success: false, error: error.message };
    
    revalidatePath('/lab');
    revalidatePath('/');
    return { success: true };
}

export async function getProfileById(id: string) {
    const supabaseServer = await createServerSupabase();
    const { data } = await supabaseServer
        .from('profiles')
        .select('id, full_name, username, use_nickname, email, avatar_url')
        .eq('id', id)
        .single();

    return data ? {
        id: data.id,
        name: getProfileDisplayName(data),
        handle: data.username ? `@${data.username}` : '',
        avatar: data.avatar_url,
    } : null;
}

export async function sendMessage(recipientId: string, content: string, attachmentId?: string) {
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user) return { success: false, error: 'Não autorizado' };

    const { error } = await supabaseServer
        .from('messages')
        .insert([{
            sender_id: user.id,
            recipient_id: recipientId,
            content,
            attachment_id: attachmentId || null,
            status: 'sent'
        }]);

    if (error) return { success: false, error: error.message };

    return { success: true };
}

export async function fetchMessages(recipientId: string) {
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user) return [];

    const { data, error } = await supabaseServer
        .from('messages')
        .select('*')
        .or(`and(sender_id.eq.${user.id},recipient_id.eq.${recipientId}),and(sender_id.eq.${recipientId},recipient_id.eq.${user.id})`)
        .order('created_at', { ascending: true });

    if (error) return [];

    return data || [];
}

export async function createSubmission(formData: z.infer<typeof SubmissionSchema>) {
    // createSubmission logic simplified (removed debug logs)
    const validated = SubmissionSchema.safeParse(formData);
    if (!validated.success) {
        const fieldErrors = validated.error.flatten().fieldErrors;
        // Validation Failed
        return {
            error: {
                validation: fieldErrors,
                message: "Falha na validação dos dados pelo servidor."
            }
        };
    }
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: { auth: ["Unauthorized"] } };

    // [GOLDEN MASTER] DB Mapping & Cleaning
    const {
        read_guide,
        accepted_cc,
        co_authors,
        event_year,
        pseudonym_id,
        new_pseudonym,
        quiz,
        video_url, // Excluded from DB insert as it has no column
        is_historical,
        is_golden_standard,
        selected_departments,
        selected_laboratories,
        selected_researchers,
        selected_research_lines,
        contexto_hsec,
        reflexoes,
        ...insertData
    } = validated.data as any;

    const co_author_ids = Array.isArray(co_authors)
        ? co_authors.map(u => typeof u === 'string' ? u : u.id).filter(Boolean)
        : [];

    // Map year to event_date
    const event_date = event_year ? `${event_year}-01-01T12:00:00Z` : null;

    // Fix: DB media_type enum is ['image', 'video', 'pdf', 'text', 'link', 'zip', 'sdocx']
    // Frontend uses 'text' for some links, but DB might expect 'link'
    let db_media_type = insertData.media_type;
    if (db_media_type as string === 'text' && (insertData.media_url?.startsWith('http') || insertData.external_link)) {
        // Only switch to 'link' if it's actually a link
    }

    // Determinar status inicial: Lab-Div aprovado automaticamente se for do time
    const { data: profile } = await serverSupabase.from('profiles').select('role, approved_at').eq('id', user.id).single();
    const isAuthorized = ['admin', 'labdiv', 'moderator', 'labdiv adm'].includes(profile?.role || '');
    const initialStatus = (validated.data.category === 'Lab-Div' && isAuthorized) ? 'aprovado' : 'pendente';

    const sanitizedTags = Array.isArray(insertData.tags)
        ? Array.from(new Set(insertData.tags.map((t: any) => String(t).trim().toLowerCase()).filter((t: string) => t.length > 0 && t.length <= 50)))
        : [];

    const safeAuthors = !profile?.approved_at ? 'Membro em verificação' : insertData.authors;

    const promotedPayload = await promoteCcAssetsBeforeSubmissionPersist({
        mediaUrl: insertData.media_url,
        contentBlocks: (formData as { content_blocks?: unknown }).content_blocks,
        hubPostId: null,
    });

    const insertPayload = {
        ...insertData,
        media_url: promotedPayload.mediaUrl,
        authors: safeAuthors,
        tags: sanitizedTags,
        co_author_ids,
        event_date,
        pseudonym_id,
        quiz,
        contexto_hsec,
        user_id: user.id,
        status: initialStatus,
        is_historical,
        is_golden_standard
    };

    // Attempting Insert

    const { data: newSub, error } = await serverSupabase.from('submissions').insert([insertPayload]).select().single();

    if (error) {
        // DB Insert Failed
        return { error: { database: [`Erro DB (${error.code}): ${error.message}`] } };
    }

    // Attempting Side Effects in Parallel (Optimizing performance)
    const sideEffects = [];

    // [Interactive V4.0] Insert Reflections
    if (reflexoes && Array.isArray(reflexoes) && reflexoes.length > 0) {
        sideEffects.push(
            serverSupabase.from('reflexoes_inline').insert(reflexoes.map(r => ({
                ...r,
                post_id: newSub.id
            }))).then(({ error }) => {
                if (error) console.error("Error inserting reflexoes_inline:", error);
            })
        );
    }

    // Revalidations
    sideEffects.push(Promise.resolve().then(() => revalidatePath('/')));
    sideEffects.push(Promise.resolve().then(() => revalidatePath('/admin/pendentes')));

    // Notifications
    const notificationPromise = (async () => {
        try {
            const { sendAdminNotification } = await import('@/lib/notifications.server');
            await sendAdminNotification({
                type: 'submission',
                title: newSub.title,
                authors: newSub.authors,
                category: newSub.category || 'Geral'
            });

            if (initialStatus === 'pendente') {
                after(async () => {
                    try {
                        const { notifyAdminsInApp } = await import('@/lib/notifications.server');
                        const { checkModerationQueueThresholds } = await import('@/lib/moderation-queue-monitor');
                        await notifyAdminsInApp({
                            title: `Nova submissão: ${newSub.title}`,
                            message: `Categoria: ${newSub.category || 'Geral'} • Autor: ${newSub.authors}`,
                            link: '/admin/moderacao',
                            type: 'submission',
                        });
                        await checkModerationQueueThresholds();
                    } catch (err) {
                        console.error('[submitContent after()] Erro no monitor de fila:', err);
                    }
                });

                await sendAutomaticNotification({
                    userId: user.id,
                    title: 'Conteúdo em Análise ⏳',
                    message: `Seu envio para a categoria [${newSub.category || 'Geral'}] foi recebido pelo Painel Administrativo e aguarda moderação. Avisaremos assim que for aprovado!`,
                    type: 'submission'
                });
            }
        } catch (e) {
            console.error('Error in side-effect notifications:', e);
        }
    })();
    sideEffects.push(notificationPromise);

    // Knowledge Graph Junctions
    if (selected_departments?.length > 0) {
        sideEffects.push(serverSupabase.from('submission_departments').insert(selected_departments.map((id: string) => ({ submission_id: newSub.id, department_id: id }))));
    }
    if (selected_laboratories?.length > 0) {
        sideEffects.push(serverSupabase.from('submission_laboratories').insert(selected_laboratories.map((id: string) => ({ submission_id: newSub.id, laboratory_id: id }))));
    }
    if (selected_researchers?.length > 0) {
        sideEffects.push(serverSupabase.from('submission_researchers').insert(selected_researchers.map((id: string) => ({ submission_id: newSub.id, researcher_id: id }))));
    }
    if (selected_research_lines?.length > 0) {
        sideEffects.push(serverSupabase.from('submission_research_lines').insert(selected_research_lines.map((id: string) => ({ submission_id: newSub.id, research_line_id: id }))));
    }

    // Wait for all non-critical work to complete or error out gracefully
    await Promise.allSettled(sideEffects);

    return { success: true, data: newSub };
}

export async function updateSubmission(id: string, formData: any) {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: { auth: ["Unauthorized"] } };

    // Validar se o usuário é o dono do post ou se é admin
    const { data: existingPost } = await serverSupabase
        .from('submissions')
        .select('user_id')
        .eq('id', id)
        .single();
        
    if (!existingPost) return { error: { message: "Post não encontrado" } };
    
    const { data: userProfile } = await serverSupabase.from('profiles').select('role').eq('id', user.id).single();
    const isAdmin = userProfile?.role === 'admin' || userProfile?.role === 'moderator';

    if (existingPost.user_id !== user.id && !isAdmin) {
        return { error: { message: "Você só pode editar seus próprios posts." } };
    }

    const {
        title, authors, category, institute, description, media_type, media_url,
        event_year, is_historical, is_golden_standard, accepted_cc,
        language_register, needs_moderation_help, reflexoes, quiz
    } = formData;

    const event_date = event_year ? `${event_year}-01-01T12:00:00Z` : null;

    const promotedPayload = await promoteCcAssetsBeforeSubmissionPersist({
        mediaUrl: media_url,
        contentBlocks: formData?.content_blocks,
        hubPostId: id,
    });

    const updatePayload = {
        title,
        authors,
        category,
        institute: (institute && String(institute).trim()) ? String(institute).toLowerCase() : 'ifusp',
        description,
        media_type,
        media_url: promotedPayload.mediaUrl,
        event_date,
        is_historical,
        is_golden_standard,
        language_register,
        needs_moderation_help,
        quiz
    };

    // Se for Administrador ou Moderador, aplica imediatamente no post público
    if (isAdmin) {
        const { data: updatedSub, error } = await serverSupabase
            .from('submissions')
            .update({
                ...updatePayload,
                pending_edits: null
            })
            .eq('id', id)
            .select()
            .single();

        if (error) {
            return { error: { database: [`Erro DB (${error.code}): ${error.message}`] } };
        }

        // Update Reflexoes
        if (reflexoes && Array.isArray(reflexoes)) {
            await serverSupabase.from('reflexoes_inline').delete().eq('post_id', id);
            if (reflexoes.length > 0) {
                await serverSupabase.from('reflexoes_inline').insert(reflexoes.map(r => ({
                    ...r,
                    post_id: id
                })));
            }
        }

        revalidatePath('/');
        revalidatePath(`/arquivo/${id}`);
        revalidatePath('/lab');

        return { success: true, data: updatedSub };
    }

    // Para usuários comuns (Autores), salva as edições em pending_edits (objeto JSON direto)
    // mantendo a postagem pública ativa inalterada até a validação na Torre de Controle
    const { data: stagedSub, error: stageError } = await serverSupabase
        .from('submissions')
        .update({
            pending_edits: updatePayload
        })
        .eq('id', id)
        .select()
        .single();

    if (stageError) {
        return { error: { database: [`Erro ao submeter edição (${stageError.code}): ${stageError.message}`] } };
    }

    // Notifica admins sobre a edição pendente via Sino In-App + Monitor pós-resposta
    after(async () => {
        try {
            const { notifyAdminsInApp } = await import('@/lib/notifications.server');
            const { checkModerationQueueThresholds } = await import('@/lib/moderation-queue-monitor');
            await notifyAdminsInApp({
                title: `Edição de post pendente: ${title || 'Post'}`,
                message: `Autor: ${authors || user.email?.split('@')[0] || 'Autor'}`,
                link: '/admin/moderacao',
                type: 'submission_edit',
            });
            await checkModerationQueueThresholds();
        } catch (e) {
            console.error('[submitSubmissionEdit after()] Erro ao notificar:', e);
        }
    });

    revalidatePath('/lab');
    revalidatePath('/admin');

    return { 
        success: true, 
        isPendingReview: true,
        message: 'Alterações enviadas para a Torre de Controle! Seu post atual continua visível enquanto a edição é revisada.',
        data: stagedSub 
    };
}

export async function fetchUserSubmissions(userId: string): Promise<{ post: PostDTO }[]> {
    const supabaseServer = await createServerSupabase();
    const { data: submissions, error } = await supabaseServer
        .from('submissions')
        .select('*, profiles(avatar_url, xp, level, is_labdiv), energy_reactions, atomic_excitation')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

    if (error || !submissions) return [];

    return submissions
        .filter(sub => 
            sub.status !== 'deleted' && 
            sub.status !== 'deletado' && 
            sub.moderation_status !== 'suspended' && 
            sub.moderation_status !== 'deleted'
        )
        .map(sub => ({
            post: mapToPostDTO(sub)
        }));
}

export async function updateSubmissionAdmin(id: string, updates: AdminUpdate) {
    const cookieStore = await cookies();
    const bypassCookie = cookieStore.get('admin_bypass')?.value;
    const sessionCookie = cookieStore.get('admin_session')?.value;
    const isTokenAdmin = (await verifyAdminToken(bypassCookie)).valid || (await verifyAdminToken(sessionCookie)).valid;

    if (!isTokenAdmin) {
        const serverSupabase = await createServerSupabase();
        const { data: { user } } = await serverSupabase.auth.getUser();
        if (!user) return { error: { message: 'Unauthorized' } };

        const { data: profile } = await serverSupabase.from('profiles').select('role').eq('id', user.id).single();
        if (profile?.role !== 'admin' && profile?.role !== 'moderator') return { error: { message: 'Forbidden' } };
    }

    const cleanUpdates = { ...updates };
    if (Array.isArray(cleanUpdates.tags)) {
        cleanUpdates.tags = Array.from(new Set(cleanUpdates.tags.map((t: any) => String(t).trim().toLowerCase()).filter((t: string) => t.length > 0 && t.length <= 50)));
    }

    const adminSupabase = createAdminSupabase();
    const { data, error } = await adminSupabase
        .from('submissions')
        .update(cleanUpdates)
        .eq('id', id)
        .select()
        .single();

    if (!error && data) {
        // Trigger Notifications for Author
        if (updates.status === 'aprovado') {
            const hasFeedback = !!updates.admin_feedback;
            const title = hasFeedback ? 'Conteúdo Aprovado com Review! 📝' : 'Conteúdo Aprovado! 🚀';
            let message = hasFeedback 
                ? 'Seu conteúdo foi aprovado e um revisor deixou um feedback para você.'
                : 'Seu envio saiu do Painel Adm e já está publicado na comunidade!';
            
            if (hasFeedback) {
                message += `\n\n"${updates.admin_feedback}"`;
            }

            await sendAutomaticNotification({
                userId: data.user_id,
                title,
                message,
                link: `/fluxo/${data.id}`, // Standard link to the post
                type: 'approval'
            });
        }

        revalidatePath('/');
        revalidatePath('/admin');
        revalidatePath('/admin/pendentes');
        revalidatePath('/admin/acervo');
        revalidatePath('/fluxo');
    }
    return { data, error };
}

export async function fetchAdminSubmissions(status: string) {
    const supabaseServer = await createServerSupabase();
    const { data: submissions, error } = await supabaseServer
        .from('submissions')
        .select('*')
        .eq('status', status)
        .order('created_at', { ascending: false });

    if (error || !submissions) return [];
    return submissions.map(sub => mapToAdminPostDTO(sub));
}

export async function fetchParticlePreview(id: string) {
    const supabaseServer = await createServerSupabase();
    const { data, error } = await supabaseServer
        .from('submissions')
        .select('title, authors, atomic_excitation')
        .eq('id', id)
        .single();

    if (error || !data) return null;

    return {
        title: data.title,
        author: data.authors,
        energy: data.atomic_excitation || 0
    };
}

export async function getCurrentUserId() {
    const supabaseServer = await createServerSupabase();
    const { data: { user } } = await supabaseServer.auth.getUser();
    return user?.id || null;
}
// deprecated_fetchRecentEntanglements REMOVED

export async function requestPostModeration(postId: string, type: 'edit' | 'delete', payload?: any) {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: 'Não autorizado' };

    // Validar se o post pertence ao usuário
    const { data: post, error: fetchError } = await serverSupabase
        .from('submissions')
        .select('user_id, status')
        .eq('id', postId)
        .single();

    if (fetchError || !post) return { error: 'Post não encontrado' };
    if (post.user_id !== user.id) return { error: 'Você não tem permissão para editar este post' };

    const moderation_request = {
        type,
        payload,
        status: 'pending',
        requested_at: new Date().toISOString()
    };

    const { error: updateError } = await serverSupabase
        .from('submissions')
        .update({ moderation_request })
        .eq('id', postId);

    if (updateError) return { error: updateError.message };

    revalidatePath('/lab');
    revalidatePath('/admin');
    
    // Notificar Admin
    try {
        const { sendAdminNotification } = await import('@/lib/notifications.server');
        await sendAdminNotification({
            type: 'bug_report', // Reusing report type for governance
            title: `Solicitação de ${type === 'edit' ? 'Edição' : 'Anonimização'}`,
            authors: user.email || 'Usuário',
            category: 'Governança'
        });
    } catch (e) {}

    return { success: true };
}

export async function getEstimatedAdminWaitTime() {
    try {
        const supabaseServer = await createServerSupabase();
        // Fetch last 5 approved submissions to estimate average moderation time
        const { data } = await supabaseServer
            .from('submissions')
            .select('created_at, updated_at')
            .eq('status', 'aprovado')
            .not('updated_at', 'is', null) // Avoid nulls
            .order('updated_at', { ascending: false })
            .limit(5);

        if (!data || data.length === 0) return 'alguns minutos';
        
        let totalTime = 0;
        let count = 0;
        data.forEach(item => {
            if (item.updated_at && item.created_at) {
                const up = new Date(item.updated_at).getTime();
                const cr = new Date(item.created_at).getTime();
                // Validar dados sãos (máximo 72h para não bagunçar a média com lixo)
                if (up > cr && (up - cr) < (72 * 60 * 60 * 1000)) {
                    totalTime += (up - cr);
                    count++;
                }
            }
        });
        
        if (count === 0) return 'alguns minutos';
        const avgMs = totalTime / count;
        const minutes = Math.round(avgMs / (1000 * 60));
        
        if (minutes < 1) return 'menos de 1 minuto';
        if (minutes === 1) return '1 minuto';
        return `${minutes} minutos`;
    } catch {
        return 'alguns minutos';
    }
}

export async function resolvePostModeration(postId: string, action: 'approve' | 'reject') {
    const serverSupabase = await createServerSupabase();
    const { data: { user } } = await serverSupabase.auth.getUser();
    if (!user) return { error: 'Não autorizado' };

    // Strict Admin Check
    const { data: profile } = await serverSupabase.from('profiles').select('role').eq('id', user.id).single();
    if (!['admin', 'labdiv adm', 'moderador'].includes(profile?.role || '')) return { error: 'Acesso negado' };

    const { data: post, error: fetchError } = await serverSupabase
        .from('submissions')
        .select('*, moderation_request')
        .eq('id', postId)
        .single();

    if (fetchError || !post || !post.moderation_request) return { error: 'Solicitação não encontrada' };

    const request = post.moderation_request as any;

    if (action === 'reject') {
        const { error } = await serverSupabase
            .from('submissions')
            .update({ moderation_request: null })
            .eq('id', postId);
        
        if (error) return { error: error.message };
        
        revalidatePath('/admin');
        return { success: true, message: 'Solicitação rejeitada' };
    }

    // Approve
    let updates: any = { moderation_request: null };

    if (request.type === 'delete') {
        // Anonimização solicitada
        updates.user_id = null;
        updates.authors = 'Anônimo';
    } else if (request.type === 'edit' && request.payload) {
        // Aplica os campos do payload
        updates = { ...updates, ...request.payload };
    }

    const { error: updateError } = await serverSupabase
        .from('submissions')
        .update(updates)
        .eq('id', postId);

    if (updateError) return { error: updateError.message };

    revalidatePath('/');
    revalidatePath('/lab');
    revalidatePath('/admin');
    revalidatePath(`/arquivo/${postId}`);

    return { success: true, message: 'Solicitação aprovada e aplicada!' };
}
