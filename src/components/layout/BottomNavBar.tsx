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


import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useNavigationStore } from '@/store/useNavigationStore';
import { AppRoutes } from '@/types/navigation';
import { ColisorIcon } from '../icons/ColisorIcon';
import { useUserRoleNavigation } from '@/hooks/useUserRoleNavigation';

/**
 * V8.0 BottomNavBar - Fort Knox Edition
 * Implements Sharded State, Touch-Action Priority, and Defensive UI Hardening.
 */
export const BottomNavBar = () => {
    const pathname = usePathname();
    const router = useRouter();
    const { closeAll } = useNavigationStore();
    const { bottomNavThirdAxis, isAdult, userCategory, isLoggedIn } = useUserRoleNavigation();
    const [isLaunching, setIsLaunching] = useState(false);
    const [launchSheetPathname, setLaunchSheetPathname] = useState<string | null>(null);
    const isLaunchSheetOpen = launchSheetPathname === pathname;
    const studioLaunchHref = `/studio?returnTo=${encodeURIComponent(
        pathname && !pathname.startsWith('/studio') ? pathname : '/'
    )}`;
    const launchTriggerRef = useRef<HTMLButtonElement>(null);
    const launchSheetRef = useRef<HTMLDivElement>(null);

    const colorStyles: Record<string, { text: string; bg: string }> = {
        'brand-blue': { text: 'text-brand-blue', bg: 'bg-brand-blue' },
        'brand-red': { text: 'text-brand-red', bg: 'bg-brand-red' },
        'brand-yellow': { text: 'text-brand-yellow', bg: 'bg-brand-yellow' },
    };

    const dynamicNavItems = [
        { name: 'Social', href: '/', icon: 'groups', color: 'brand-blue', dataTour: 'mobile-eixo-comunidade' },
        { name: 'Informativo', href: '/informativo', icon: 'colisor', color: 'brand-red', dataTour: 'mobile-eixo-cgif' },
        ...(isLoggedIn
            ? ((isAdult || userCategory === 'pesquisador')
                ? [{ name: 'Lançar à Órbita', href: AppRoutes.ENVIAR, icon: 'rocket_launch', isAction: true, color: 'brand-blue' }]
                : [])
            : [{ name: 'Login', href: '/login', icon: 'login', isAction: true, color: 'brand-blue' }]
        ),
        bottomNavThirdAxis,
        { name: 'Interações', href: '/interacao?tab=emaranhamento', icon: 'hub', color: 'brand-blue', dataTour: 'mobile-eixo-interacoes' },
    ];

    // Close on route change
    useEffect(() => {
        closeAll();
    }, [pathname, closeAll]);

    useEffect(() => {
        if (!isLaunchSheetOpen) return;

        const handleClickOutside = (event: MouseEvent | TouchEvent) => {
            const target = event.target as Node;
            if (
                launchTriggerRef.current?.contains(target) ||
                launchSheetRef.current?.contains(target)
            ) {
                return;
            }
            setLaunchSheetPathname(null);
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setLaunchSheetPathname(null);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isLaunchSheetOpen]);

    const isItemActive = (itemHref: string) => {
        const baseHref = itemHref.split('?')[0];
        if (baseHref === '/gcif' || baseHref === '/informativo') {
            return pathname.startsWith('/informativo') || pathname.startsWith('/gcif') || pathname.startsWith('/wiki') || pathname.startsWith('/cgif');
        }
        if (baseHref === '/interacao') {
            return pathname.startsWith('/interacao') || pathname.startsWith('/emaranhamento');
        }
        if (baseHref === '/') {
            return pathname === '/';
        }
        return pathname === baseHref || pathname.startsWith(baseHref);
    };

    if (!dynamicNavItems?.length || pathname.startsWith('/gestao')) return null;

    return (
        <>
            {isLaunchSheetOpen && isLoggedIn && (
                <div
                    className="lg:hidden fixed inset-0 z-[99] bg-black/30 backdrop-blur-[1px]"
                    aria-hidden="true"
                    onClick={() => setLaunchSheetPathname(null)}
                />
            )}

            {isLaunchSheetOpen && isLoggedIn && (
                <div
                    ref={launchSheetRef}
                    role="dialog"
                    aria-label="Opções para Lançar à Órbita"
                    className="lg:hidden fixed left-1/2 -translate-x-1/2 z-[101] w-[calc(100%-2rem)] max-w-sm rounded-3xl bg-white/95 dark:bg-[#161b26]/95 backdrop-blur-2xl border border-gray-200/80 dark:border-white/15 p-3 shadow-[0_24px_60px_rgba(0,0,0,0.4)] animate-in fade-in slide-in-from-bottom-3 duration-150"
                    style={{
                        bottom: 'calc(5.75rem + env(safe-area-inset-bottom, 0px))',
                    }}
                >
                    <div className="flex items-center justify-between px-2 pb-2">
                        <div className="flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-base text-brand-blue">rocket_launch</span>
                            <span className="text-[11px] font-bukra font-black uppercase tracking-wider text-gray-800 dark:text-white">
                                Lançar à Órbita
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setLaunchSheetPathname(null)}
                            aria-label="Fechar opções de lançamento"
                            className="size-7 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
                        >
                            <span className="material-symbols-outlined text-base">close</span>
                        </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                        <Link
                            href="/enviar"
                            onClick={() => setLaunchSheetPathname(null)}
                            className="flex flex-col gap-1.5 p-3.5 rounded-2xl bg-brand-blue/10 dark:bg-brand-blue/20 border border-brand-blue/25 hover:border-brand-blue/50 active:scale-95 transition-all"
                        >
                            <div className="size-9 rounded-xl bg-brand-blue text-white flex items-center justify-center shadow-sm">
                                <span className="material-symbols-outlined text-xl">upload_file</span>
                            </div>
                            <span className="text-sm font-bukra font-black text-gray-900 dark:text-white">
                                Montar
                            </span>
                            <span className="text-[11px] text-gray-600 dark:text-gray-300 leading-tight">
                                Usar material pronto
                            </span>
                        </Link>
                        <Link
                            href={studioLaunchHref}
                            onClick={(e) => {
                                setLaunchSheetPathname(null);
                                if (typeof window !== 'undefined' && window.location.search) {
                                    e.preventDefault();
                                    const full = `${window.location.pathname}${window.location.search}`;
                                    const target = full.startsWith('/studio') ? '/' : full || '/';
                                    router.push(`/studio?returnTo=${encodeURIComponent(target)}`);
                                }
                            }}
                            className="flex flex-col gap-1.5 p-3.5 rounded-2xl bg-[#FFCC00]/15 dark:bg-[#FFCC00]/15 border border-[#FFCC00]/40 hover:border-[#FFCC00]/70 active:scale-95 transition-all"
                        >
                            <div className="size-9 rounded-xl bg-[#FFCC00] text-slate-950 flex items-center justify-center shadow-sm">
                                <span className="material-symbols-outlined text-xl">brush</span>
                            </div>
                            <span className="text-sm font-bukra font-black text-gray-900 dark:text-white">
                                Criar
                            </span>
                            <span className="text-[11px] text-gray-600 dark:text-gray-300 leading-tight">
                                Abrir o Studio
                            </span>
                        </Link>
                    </div>
                </div>
            )}

            <div
                className="lg:hidden fixed bottom-0 left-0 right-0 z-[100] px-4 pt-2 bg-gradient-to-t from-white/95 dark:from-background-dark/95 via-white/60 dark:via-background-dark/60 to-transparent pointer-events-none transition-all duration-300"
                style={{ 
                    touchAction: 'pan-y',
                    paddingBottom: 'max(1.25rem, calc(0.75rem + env(safe-area-inset-bottom, 0px)))'
                }} // V8.0 Native Scroll & Safe-Area Performance
            >
                <nav className="max-w-md mx-auto h-16 bg-white/70 dark:bg-[#1E1E1E]/80 backdrop-blur-3xl rounded-[32px] border border-white/30 dark:border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.35)] flex items-center justify-around px-1 pointer-events-auto overflow-visible">
                    {dynamicNavItems.map((item) => {
                        const isActive = isItemActive(item.href);
                        const activeColor = item.color || 'brand-blue';
                        const cStyle = colorStyles[activeColor] || colorStyles['brand-blue'];

                        {/* Central action button (Rocket for authenticated adults/researchers, Login for unauthenticated) */ }
                        if (item.isAction) {
                            const isLoginAlert = item.name === 'Login';
                            if (isLoginAlert) {
                                return (
                                    <Link
                                        key={item.name}
                                        href={item.href}
                                        data-tour="mobile-action-launch"
                                        className="group relative -top-6 flex flex-col items-center"
                                    >
                                        <div
                                            className="relative size-14 bg-[#0F4780] rounded-2xl flex items-center justify-center text-white shadow-xl shadow-[#0F4780]/30 transform transition-transform active:scale-90 group-hover:-translate-y-1 border-4 border-white dark:border-gray-900 ring-2 ring-[#FFCC00]/80 ring-offset-2 ring-offset-transparent"
                                            style={{ animation: 'login-soft-pulse 2.2s ease-in-out infinite' }}
                                        >
                                            <span className="absolute -top-1 -right-1 size-3 rounded-full bg-[#FFCC00] animate-ping" />
                                            <span className="absolute -top-1 -right-1 size-2.5 rounded-full bg-[#FFCC00] border border-gray-900" />
                                            <span className="material-symbols-outlined text-3xl font-black">{item.icon}</span>
                                        </div>
                                        <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5 text-[#FFCC00]">{item.name}</span>
                                    </Link>
                                );
                            }

                            return (
                                <button
                                    key={item.name}
                                    ref={launchTriggerRef}
                                    type="button"
                                    data-tour="mobile-action-launch"
                                    aria-expanded={isLaunchSheetOpen}
                                    aria-haspopup="dialog"
                                    onClick={() => {
                                        setIsLaunching(true);
                                        setTimeout(() => setIsLaunching(false), 450);
                                        setLaunchSheetPathname((prev) => (prev === pathname ? null : pathname));
                                    }}
                                    className="group relative -top-6 flex flex-col items-center cursor-pointer"
                                >
                                    <div
                                        className={`relative size-14 bg-[#0F4780] rounded-2xl flex items-center justify-center text-white shadow-xl shadow-[#0F4780]/30 transform transition-transform active:scale-90 group-hover:-translate-y-1 border-4 border-white dark:border-gray-900 ${isLaunchSheetOpen ? 'ring-2 ring-[#1F9FCF] ring-offset-2 ring-offset-transparent' : ''}`}
                                    >
                                        <span className={`material-symbols-outlined text-3xl font-black ${isLaunching ? 'animate-rocket-launch' : ''}`}>{item.icon}</span>
                                    </div>
                                    <span className="text-[8px] font-black uppercase tracking-tighter mt-0.5 text-[#0F4780] dark:text-[#1F9FCF]">{item.name}</span>
                                </button>
                            );
                        }

                        {/* Normal nav item */ }
                        return (
                            <Link
                                key={item.name}
                                href={item.href}
                                data-tour={item.dataTour}
                                className={`flex flex-col items-center justify-center gap-0.5 p-2 rounded-2xl transition-all relative ${isActive ? cStyle.text : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'}`}
                            >
                                <div className="size-[22px] flex items-center justify-center">
                                    {item.icon === 'colisor' ? (
                                        <ColisorIcon className="w-full h-full" animate={isActive} />
                                    ) : (
                                        <span className={`material-symbols-outlined text-[22px] ${isActive ? 'filled' : ''}`}>
                                            {item.icon === 'capelo' ? 'school' : item.icon}
                                        </span>
                                    )}
                                </div>
                                <span className="text-[8px] font-black uppercase tracking-tighter">
                                    {item.name}
                                </span>
                                {isActive && (
                                    <div
                                        className={`absolute -bottom-1 w-1 h-1 rounded-full ${cStyle.bg} animate-fade-in`}
                                    />
                                )}
                            </Link>
                        );
                    })}
                </nav>
            </div>

        </>
    );
};
