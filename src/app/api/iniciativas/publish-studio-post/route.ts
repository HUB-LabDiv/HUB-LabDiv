/*!
 * Hub de Comunicação Científica Lab-Div V3.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 * Licença Pública Geral Affero GNU (AGPLv3)
 */
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { v2 as cloudinary } from 'cloudinary';
import { blockSchema, type Block } from '@/app/enviar/schema';
import type { HubCcPromoteResponse } from '@/lib/aurtistic-union-contracts';
import { resolveAurtisticServerBaseUrl } from '@/lib/aurtistic-base-url';

export const dynamic = 'force-dynamic';

interface VerifiedPublishToken {
  sub?: string;
  aurtistic_user_id?: string;
  email?: string;
  full_name?: string;
  orgId?: string;
  orgSlug?: string;
  org_slug?: string;
  projectId?: string | null;
  hub_channel?: 'fluxo' | 'arte' | 'logs';
  target?: 'hub_feed' | 'hub_draft';
  wasApproved?: boolean;
  wasOverride?: boolean;
  nonce?: string;
  exp?: number;
}

function getHubSharedSecret(): string {
  return (
    process.env.HUB_SSO_SECRET ||
    process.env.ADMIN_SECRET_KEY ||
    process.env.EDGE_HMAC_SECRET ||
    ''
  ).trim();
}

function verifyS2SSignature(request: Request, rawBody: string): boolean {
  const sig = request.headers.get('x-hub-sso-signature');
  const ts = request.headers.get('x-hub-sso-timestamp');
  const secret = getHubSharedSecret();
  if (!sig || !ts || !secret) return false;

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(ageSec) || ageSec > 300) return false;

  const expected = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}

function verifyPublishToken(token: unknown): VerifiedPublishToken | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const secret = getHubSharedSecret();
  if (!secret) return null;

  const [payloadB64, providedSig] = token.split('.');
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  try {
    const a = Buffer.from(expectedSig, 'utf8');
    const b = Buffer.from(providedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as VerifiedPublishToken;

    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getAdminDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function uploadDataUrlSlide(
  rawData: string,
  orgSlug: string,
  idx: number,
  adminSupabase: ReturnType<typeof getAdminDb>
): Promise<string | null> {
  if (!rawData) return null;
  if (rawData.startsWith('http://') || rawData.startsWith('https://')) return rawData;

  const match = rawData.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
  if (!match) return null;

  const buffer = Buffer.from(match[2], 'base64');
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (cloudName && apiKey && apiSecret) {
    try {
      cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
      const cldUrl = await new Promise<string>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: 'assets/submissions', resource_type: 'image' },
          (err, res) => (err ? reject(err) : res?.secure_url ? resolve(res.secure_url) : reject(new Error('No URL')))
        );
        stream.end(buffer);
      });
      if (cldUrl) return cldUrl;
    } catch {
      // Fallback para Supabase Storage
    }
  }

  if (adminSupabase) {
    try {
      const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace(/[^a-z0-9]/gi, '') || 'png';
      const fileName = `studio_${orgSlug || 'org'}_${Date.now()}_${idx}.${ext}`;
      const { data: uploadRes, error: uploadErr } = await adminSupabase.storage
        .from('posts')
        .upload(fileName, buffer, {
          contentType: `image/${match[1]}`,
          upsert: true,
        });
      if (!uploadErr && uploadRes) {
        const { data: pubUrl } = adminSupabase.storage.from('posts').getPublicUrl(uploadRes.path);
        if (pubUrl?.publicUrl) return pubUrl.publicUrl;
      }
    } catch {}
  }

  return null;
}

function collectCcAssetIds(blocks: Block[]): string[] {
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
    if (!block.content || typeof block.content !== 'object') continue;
    const content = block.content as Record<string, unknown>;
    collectFromObj(content);

    if (block.type === 'carousel') {
      for (const listKey of ['urls', 'items', 'images', 'slides'] as const) {
        const list = content[listKey];
        if (Array.isArray(list)) {
          for (const entry of list) {
            collectFromObj(entry);
          }
        }
      }
    }
  }

  return Array.from(assetIds);
}

function rewriteBlocksWithPromotedUrls(blocks: Block[], promoteRes: HubCcPromoteResponse): Block[] {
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
    if (!block.content || typeof block.content !== 'object') return block;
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
    }

    return { ...block, content: nextContent };
  });
}

async function promoteCcAssetsIfNeeded(blocks: Block[], request?: Request): Promise<Block[]> {
  const assetIds = collectCcAssetIds(blocks);
  if (assetIds.length === 0) return blocks;

  try {
    const aurtisticBase = resolveAurtisticServerBaseUrl(request);
    const s2sSecret =
      process.env.HUB_SSO_SECRET || process.env.ADMIN_SECRET_KEY || 'hub-default-sso-secret';
    const promotePayload = JSON.stringify({ assetIds, hubPostId: null });
    const hmac = crypto.createHmac('sha256', s2sSecret).update(promotePayload).digest('hex');

    const res = await fetch(`${aurtisticBase}/api/hub/cc-promote`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${s2sSecret}`,
        'x-hub-signature': hmac,
      },
      body: promotePayload,
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) return blocks;
    const promoteData = (await res.json().catch(() => null)) as HubCcPromoteResponse | null;
    if (!promoteData?.ok) return blocks;

    return rewriteBlocksWithPromotedUrls(blocks, promoteData);
  } catch {
    return blocks;
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text().catch(() => '');
  try {
    const body = (rawBody ? JSON.parse(rawBody) : {}) as Record<string, unknown>;
    const orgSlug = String(body.orgSlug || 'labdiv').trim() || 'labdiv';
    const isPersonalOrg = orgSlug.toLowerCase() === 'personal';
    const title = String(body.title || '').trim();
    const description = String(body.description || body.body || '').trim();
    const mode: 'publish' | 'draft' = body.mode === 'draft' ? 'draft' : 'publish';
    const hubChannel: 'fluxo' | 'arte' | 'logs' =
      body.hubChannel === 'arte' || body.hubChannel === 'logs' ? body.hubChannel : 'fluxo';

    const s2sValid = verifyS2SSignature(request, rawBody);
    const verifiedToken = body.publishToken ? verifyPublishToken(body.publishToken) : null;
    if (body.publishToken && !verifiedToken) {
      return NextResponse.json(
        { ok: false, error: 'publishToken HMAC inválido ou expirado.' },
        { status: 401 }
      );
    }

    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value;
          },
        },
      }
    );

    const {
      data: { user: cookieUser },
    } = await supabase.auth.getUser();

    if (!cookieUser && !s2sValid && !verifiedToken) {
      return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 });
    }

    const adminDb = getAdminDb();
    const db = adminDb || supabase;

    // Resolução de identidade SSO verificada (`email` -> `user_id`)
    let resolvedUserId: string | null = cookieUser?.id || null;
    let resolvedAuthorName = String(body.authors || '').trim();
    let resolvedRole = '';

    const tokenEmail = (verifiedToken?.email || '').trim().toLowerCase();
    const tokenUserId = (verifiedToken?.aurtistic_user_id || verifiedToken?.sub || '').trim();

    if (!resolvedUserId && (tokenEmail || tokenUserId)) {
      if (tokenEmail) {
        const { data: profByEmail } = await db
          .from('profiles')
          .select('id, full_name, role')
          .ilike('email', tokenEmail)
          .maybeSingle();
        if (profByEmail?.id) {
          resolvedUserId = profByEmail.id;
          resolvedRole = profByEmail.role || '';
          if (!resolvedAuthorName) resolvedAuthorName = profByEmail.full_name || '';
        }
      }
      if (!resolvedUserId && tokenUserId) {
        const { data: profById } = await db
          .from('profiles')
          .select('id, full_name, role')
          .eq('id', tokenUserId)
          .maybeSingle();
        if (profById?.id) {
          resolvedUserId = profById.id;
          resolvedRole = profById.role || '';
          if (!resolvedAuthorName) resolvedAuthorName = profById.full_name || '';
        }
      }
    } else if (resolvedUserId) {
      const { data: prof } = await db
        .from('profiles')
        .select('full_name, role')
        .eq('id', resolvedUserId)
        .maybeSingle();
      if (prof) {
        resolvedRole = prof.role || '';
        if (!resolvedAuthorName) resolvedAuthorName = prof.full_name || '';
      }
    }

    if (!resolvedAuthorName) {
      resolvedAuthorName =
        verifiedToken?.full_name ||
        cookieUser?.email?.split('@')[0] ||
        (isPersonalOrg ? 'Autor' : `@${orgSlug}`);
    }

    // Validação e normalização dos blocos
    const incomingBlocks = Array.isArray(body.contentBlocks) ? body.contentBlocks : [];
    const validatedBlocks: Block[] = [];
    for (const rawBlock of incomingBlocks) {
      const parsed = blockSchema.safeParse(rawBlock);
      if (parsed.success) {
        validatedBlocks.push(parsed.data);
      }
    }

    const slidesInput: string[] =
      Array.isArray(body.images) && body.images.length > 0
        ? (body.images as string[]).filter((s) => typeof s === 'string' && s.length > 0)
        : typeof body.imageDataUrl === 'string' && body.imageDataUrl
          ? [body.imageDataUrl]
          : [];

    if (!title || (validatedBlocks.length === 0 && slidesInput.length === 0)) {
      return NextResponse.json(
        { ok: false, error: 'Título e conteúdo (blocos ou imagem) são obrigatórios.' },
        { status: 400 }
      );
    }

    const uploadedUrls: string[] = [];
    for (let idx = 0; idx < slidesInput.length; idx++) {
      const uploaded = await uploadDataUrlSlide(slidesInput[idx], orgSlug, idx, adminDb);
      if (uploaded) uploadedUrls.push(uploaded);
    }

    // Constrói blocos finais se vieram apenas imagens do Canvas visual
    const finalBlocks: Block[] = [...validatedBlocks];
    if (uploadedUrls.length > 0 && !finalBlocks.some((b) => b.type === 'image' || b.type === 'carousel')) {
      if (uploadedUrls.length === 1) {
        finalBlocks.unshift({
          id: crypto.randomUUID(),
          type: 'image',
          content: { url: uploadedUrls[0], caption: title, altText: title },
        });
      } else {
        finalBlocks.unshift({
          id: crypto.randomUUID(),
          type: 'carousel',
          content: { urls: uploadedUrls, caption: title, altText: title },
        });
      }
    }
    if (finalBlocks.length === 0 && description) {
      finalBlocks.push({
        id: crypto.randomUUID(),
        type: 'text',
        content: { text: description },
      });
    }

    const rawCategory = typeof body.category === 'string' ? body.category.trim() : '';
    const resolvedCategory =
      hubChannel === 'arte'
        ? 'Arte'
        : hubChannel === 'logs'
          ? rawCategory || 'Bastidores da Ciência'
          : isPersonalOrg
            ? rawCategory && rawCategory !== 'Lab-Div'
              ? rawCategory
              : 'Outros'
            : rawCategory || 'Lab-Div';

    const resolvedLanguage =
      hubChannel === 'arte'
        ? 'artistica'
        : ['nerd_geek', 'artistica', 'jovem', 'academica'].includes(String(body.languageRegister || ''))
          ? String(body.languageRegister)
          : 'academica';

    const quizBlock = finalBlocks.find((b) => b.type === 'quiz');
    const reflectionBlocks = finalBlocks.filter((b) => b.type === 'reflection');
    const serializedBlocks = JSON.stringify(finalBlocks);

    if (mode === 'draft') {
      const draftPayload = {
        user_id: resolvedUserId,
        title: title.slice(0, 120),
        authors: resolvedAuthorName.slice(0, 80),
        category: resolvedCategory,
        institute: String(body.institute || 'ifusp').toLowerCase(),
        description: description || title,
        media_type: 'sdocx',
        media_url: serializedBlocks,
        quiz: quizBlock ? [quizBlock.content] : null,
        reflexoes:
          reflectionBlocks.length > 0
            ? reflectionBlocks.map((b) => ({
                pergunta: (b.content as { question?: string })?.question || '',
                tipo: (b.content as { questionType?: string })?.questionType || 'discursive',
                opcoes: (b.content as { options?: unknown[] })?.options || [],
              }))
            : null,
        docs_link: typeof body.docsLink === 'string' && body.docsLink ? body.docsLink : null,
        drive_link: typeof body.driveLink === 'string' && body.driveLink ? body.driveLink : null,
        expires_at: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      };

      const existingDraftId = typeof body.draftId === 'string' ? body.draftId : '';
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existingDraftId);

      let savedDraftId = '';
      if (isUuid) {
        const { data: existingDraft } = await db
          .from('shared_drafts')
          .select('id')
          .eq('id', existingDraftId)
          .maybeSingle();
        if (existingDraft?.id) {
          const { error: updErr } = await db
            .from('shared_drafts')
            .update(draftPayload)
            .eq('id', existingDraft.id);
          if (!updErr) savedDraftId = existingDraft.id;
        }
      }

      if (!savedDraftId) {
        const { data: insertedDraft, error: draftErr } = await db
          .from('shared_drafts')
          .insert([draftPayload])
          .select('id')
          .single();
        if (draftErr) {
          return NextResponse.json({ ok: false, error: draftErr.message }, { status: 500 });
        }
        savedDraftId = insertedDraft.id;
      }

      return NextResponse.json({
        ok: true,
        mode: 'draft',
        draftId: savedDraftId,
        postId: savedDraftId,
        openEnviarUrl: `/enviar?edit=${encodeURIComponent(savedDraftId)}`,
        uploadedUrls,
        message: 'Rascunho salvo no HUB! Você já pode continuar editando em /enviar.',
      });
    }

    // mode === 'publish'
    const promotedBlocks = await promoteCcAssetsIfNeeded(finalBlocks, request);
    const publishedSerializedBlocks = JSON.stringify(promotedBlocks);
    const publishedQuizBlock = promotedBlocks.find((b) => b.type === 'quiz');

    const isAutoApproved =
      !isPersonalOrg &&
      ['admin', 'labdiv', 'moderator', 'labdiv adm'].includes(resolvedRole) &&
      (resolvedCategory === 'Lab-Div' || hubChannel === 'fluxo');
    const submissionStatus = isAutoApproved ? 'aprovado' : 'pendente';

    const tagsArray = Array.isArray(body.tags)
      ? Array.from(
          new Set(
            body.tags
              .map((t) => String(t).trim().toLowerCase())
              .filter((t) => t.length > 0 && t.length <= 50)
          )
        )
      : [];

    const yearStr = String(body.eventYear || new Date().getFullYear());
    const eventDate = /^\d{4}$/.test(yearStr) ? `${yearStr}-01-01T12:00:00Z` : null;

    const submissionRecord = {
      user_id: resolvedUserId,
      title: title.slice(0, 120),
      authors: resolvedAuthorName.slice(0, 80),
      description: description || title,
      category: resolvedCategory,
      media_type: 'sdocx',
      media_url: publishedSerializedBlocks,
      status: submissionStatus,
      tags: tagsArray,
      event_date: eventDate,
      quiz: publishedQuizBlock ? [publishedQuizBlock.content] : null,
      language_register: resolvedLanguage,
    };

    const { data: newSub, error: insertErr } = await db
      .from('submissions')
      .insert([submissionRecord])
      .select('id, status')
      .single();

    if (insertErr || !newSub) {
      return NextResponse.json(
        { ok: false, error: insertErr?.message || 'Erro ao salvar publicação no HUB.' },
        { status: 500 }
      );
    }

    // Remove tag `studio_draft_pending` das mídias referenciadas (melhor esforço)
    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (cloudName && apiKey && apiSecret) {
      const publicIdMatches = Array.from(
        publishedSerializedBlocks.matchAll(/res\.cloudinary\.com\/[^/]+\/(?:image|video|raw)\/upload\/(?:v\d+\/)?([^"\\]+?)\.[a-z0-9]+/gi)
      ).map((m) => m[1]);
      if (publicIdMatches.length > 0) {
        try {
          cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
          await cloudinary.uploader.remove_tag('studio_draft_pending', publicIdMatches);
        } catch {}
      }
    }

    return NextResponse.json({
      ok: true,
      mode: 'publish',
      postId: newSub.id,
      status: newSub.status,
      slidesCount: slidesInput.length,
      blocksCount: promotedBlocks.length,
      uploadedUrls,
      message:
        submissionStatus === 'aprovado'
          ? `Publicação (${hubChannel.toUpperCase()}) publicada no feed do HUB!`
          : `Publicação (${hubChannel.toUpperCase()}) enviada para moderação do HUB!`,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao processar postagem.' },
      { status: 500 }
    );
  }
}
