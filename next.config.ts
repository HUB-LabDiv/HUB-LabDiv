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

import type { NextConfig } from "next";
// Double-lock: Validate environment variables during Next.js config loading
// import "./src/env.mjs";

const nextConfig: NextConfig = {
  compress: true,
  devIndicators: false,
  images: {
    formats: ['image/webp', 'image/avif'],
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com', pathname: '/**' },
      { protocol: 'https', hostname: 'storage.hublabdiv.com.br', pathname: '/**' },
      { protocol: 'https', hostname: 'i.ytimg.com', pathname: '/**' },
      { protocol: 'https', hostname: 'img.youtube.com', pathname: '/**' },
      { protocol: 'https', hostname: 'images.unsplash.com', pathname: '/**' },
      { protocol: 'https', hostname: '*.googleusercontent.com', pathname: '/**' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com', pathname: '/**' },
      { protocol: 'https', hostname: 'avatars.githubusercontent.com', pathname: '/**' },
      { protocol: 'https', hostname: 'api.dicebear.com', pathname: '/**' },
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/**' },
      { protocol: 'https', hostname: 'bqszadfunqgtfpaorwvx.supabase.co', pathname: '/**' },
      { protocol: 'https', hostname: 'upload.wikimedia.org', pathname: '/**' },
      { protocol: 'https', hostname: 'portal.if.usp.br', pathname: '/**' },
    ],
  },
  experimental: {
    cpus: 1,
    workerThreads: false,
    optimizePackageImports: [
      'lucide-react',
      'recharts',
      'framer-motion',
      'date-fns',
      'clsx',
      'tailwind-merge',
      '@radix-ui/react-accordion',
      '@radix-ui/react-popover',
      '@radix-ui/react-tabs',
      'katex',
    ],
  },
  serverExternalPackages: ['puppeteer-core', '@sparticuz/chromium', 'nodemailer'],
  outputFileTracingIncludes: {
    '/api/**/*': ['./node_modules/@sparticuz/chromium/bin/**/*'],
  },
  transpilePackages: ['recharts', '@aurtistic/studio-core'],
  async rewrites() {
    return [
      {
        source: '/.well-known/assetlinks.json',
        destination: '/api/well-known/assetlinks',
      },
    ];
  },
  async redirects() {
    return [
      { source: '/perfil', destination: '/lab', permanent: true },
      { source: '/dms', destination: '/emaranhamento', permanent: true },
      { source: '/timeline', destination: '/', permanent: true },
      { source: '/guia', destination: '/manual', permanent: true },
      { source: '/labdiv', destination: '/sobre', permanent: true },
      { source: '/colisor', destination: '/informativo', permanent: true },
      { source: '/gcif', destination: '/informativo/wiki', permanent: true },
      { source: '/gcif/:path*', destination: '/informativo/:path*', permanent: true },
      { source: '/fluxo', destination: '/', permanent: true },
      { source: '/comunidade', destination: '/', permanent: true },
      { source: '/drops', destination: '/?tab=updates', permanent: true },
      { source: '/trilhas', destination: '/ferramentas/trilhas', permanent: true },
      { source: '/trilhas/:id', destination: '/ferramentas/trilhas/:id', permanent: true },
      { source: '/register', destination: '/login', permanent: true },
      { source: '/privacy-policy', destination: '/privacy', permanent: true },
      { source: '/mapa', destination: '/ferramentas/mapa', permanent: true },
      { source: '/leaderboard', destination: '/lab', permanent: true },
      { source: '/auth/parent', destination: '/', permanent: true },
      { source: '/auth/parent/:path*', destination: '/', permanent: true },
      { source: '/ifusp-101', destination: '/wiki/veteranos', permanent: true },
      { source: '/wiki/ifusp-101', destination: '/wiki/veteranos', permanent: true },
      {
        source: '/storage',
        destination: process.env.NEXT_PUBLIC_STORAGE_BASE_URL || 'https://storage.hublabdiv.com.br',
        permanent: false,
      },
    ];
  },
  async headers() {
    const isDev = process.env.NODE_ENV !== 'production';
    const rawEdgeUrl =
      process.env.EDGE_STORAGE_SERVER_URL ||
      process.env.NEXT_PUBLIC_STORAGE_BASE_URL ||
      'https://storage.hublabdiv.com.br';
    let edgeStorageOrigin = 'https://storage.hublabdiv.com.br';
    try {
      edgeStorageOrigin = new URL(rawEdgeUrl).origin;
    } catch {
      edgeStorageOrigin = 'https://storage.hublabdiv.com.br';
    }
    const cspHeader = `
      default-src 'self';
      script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' 'unsafe-inline' blob: https://ajax.googleapis.com https://cdn.jsdelivr.net https://*.supabase.co https://*.vercel-scripts.com https://*.vercel.app https://vlibras.gov.br https://*.google-analytics.com https://*.clarity.ms;
      worker-src 'self' blob:;
      style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://vlibras.gov.br;
      img-src 'self' blob: data: https://www.hublabdiv.com.br https://hublabdiv.com.br https://*.hublabdiv.com.br https://*.supabase.co https://res.cloudinary.com https://storage.hublabdiv.com.br ${edgeStorageOrigin} https://*.ytimg.com https://img.youtube.com https://images.unsplash.com https://*.googleusercontent.com https://*.google.com https://api.dicebear.com https://avatars.githubusercontent.com https://upload.wikimedia.org https://portal.if.usp.br https://vlibras.gov.br https://*.google-analytics.com https://*.clarity.ms;
      font-src 'self' data: https://fonts.gstatic.com;
      connect-src 'self' blob: data: https://www.hublabdiv.com.br https://hublabdiv.com.br https://*.hublabdiv.com.br https://*.supabase.co wss://*.supabase.co https://storage.hublabdiv.com.br ${edgeStorageOrigin} https://*.vercel.app https://vlibras.gov.br https://*.google-analytics.com https://*.clarity.ms https://*.bing.com https://*.visualstudio.com https://api.cloudinary.com https://res.cloudinary.com https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co http://localhost:3000 http://*.localhost:3000 http://127.0.0.1:3000 http://localhost:3001 https://aurtistic.vercel.app;
      media-src 'self' blob: https://*.supabase.co https://res.cloudinary.com https://storage.hublabdiv.com.br ${edgeStorageOrigin} https://*.youtube.com;
      frame-src 'self' http://localhost:3000 http://*.localhost:3000 http://127.0.0.1:3000 https://aurtistic.vercel.app https://*.vercel.app https://*.hublabdiv.com.br https://*.youtube.com https://*.youtube-nocookie.com;
      object-src 'none';
      base-uri 'self';
      form-action 'self';
      frame-ancestors 'self';
      block-all-mixed-content;
      ${isDev ? '' : 'upgrade-insecure-requests;'}
    `.replace(/\s{2,}/g, ' ').trim();

    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload', // 2 anos
          },
          {
            key: 'Content-Security-Policy',
            value: cspHeader,
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
