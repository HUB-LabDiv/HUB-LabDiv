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
    Loader2,
    Maximize,
    Minimize,
    Pause,
    PictureInPicture2,
    Play,
    Radio,
    RotateCcw,
    Volume2,
    VolumeX,
} from 'lucide-react';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export function isAurtisticStreamUrl(url?: string | null): boolean {
    if (!url || typeof url !== 'string') return false;
    return (
        url.includes('storage.hublabdiv.com.br') ||
        url.includes('/public-cc/') ||
        url.includes('/api/internal/hub-cc/stage-preview/') ||
        url.includes('/stage-preview/')
    );
}

function formatTimecode(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const totalSeconds = Math.floor(seconds);
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const pad = (val: number) => String(val).padStart(2, '0');
    if (hrs > 0) {
        return `${hrs}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
}

export interface AurtisticStreamPlayerProps {
    url: string;
    posterUrl?: string | null;
    caption?: string | null;
    title?: string | null;
    className?: string;
}

export function AurtisticStreamPlayer({
    url,
    posterUrl,
    caption,
    title,
    className = '',
}: AurtisticStreamPlayerProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);

    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [volume, setVolume] = useState(1);
    const [isMuted, setIsMuted] = useState(false);
    const [playbackRate, setPlaybackRate] = useState<number>(1);
    const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [pipSupported, setPipSupported] = useState(false);
    const [isPipActive, setIsPipActive] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    const hasExplicitPoster = Boolean(posterUrl && posterUrl.trim().length > 0);
    const resolvedSrc = useMemo(() => {
        if (!url) return '';
        if (hasExplicitPoster) return url;
        return url.includes('#') ? url : `${url}#t=0.5`;
    }, [url, hasExplicitPoster]);

    const updateBuffered = useCallback(() => {
        const video = videoRef.current;
        if (!video || !video.buffered || video.buffered.length === 0) {
            setBufferedEnd(0);
            return;
        }
        try {
            let maxEnd = 0;
            for (let i = 0; i < video.buffered.length; i += 1) {
                const start = video.buffered.start(i);
                const end = video.buffered.end(i);
                if (video.currentTime >= start && video.currentTime <= end) {
                    maxEnd = end;
                    break;
                }
                if (end > maxEnd) maxEnd = end;
            }
            setBufferedEnd(maxEnd);
        } catch {
            // Ignore transient buffered TimeRanges errors
        }
    }, []);

    useEffect(() => {
        const videoEl = videoRef.current;
        const supported =
            typeof document !== 'undefined' &&
            Boolean(document.pictureInPictureEnabled) &&
            Boolean(videoEl && !videoEl.disablePictureInPicture);
        setPipSupported(supported);

        if (!videoEl) return;

        const onEnterPip = () => setIsPipActive(true);
        const onLeavePip = () => setIsPipActive(false);

        videoEl.addEventListener('enterpictureinpicture', onEnterPip);
        videoEl.addEventListener('leavepictureinpicture', onLeavePip);

        return () => {
            videoEl.removeEventListener('enterpictureinpicture', onEnterPip);
            videoEl.removeEventListener('leavepictureinpicture', onLeavePip);
        };
    }, [reloadKey]);

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const handleFullscreenChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    const togglePlayPause = useCallback(async () => {
        const video = videoRef.current;
        if (!video || hasError) return;
        setSpeedMenuOpen(false);
        try {
            if (video.paused || video.ended) {
                await video.play();
            } else {
                video.pause();
            }
        } catch {
            // Ignore AbortError / autoplay policy rejection
        }
    }, [hasError]);

    const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const video = videoRef.current;
        const nextTime = Number(e.target.value);
        if (!video || !Number.isFinite(nextTime)) return;
        video.currentTime = nextTime;
        setCurrentTime(nextTime);
    }, []);

    const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const video = videoRef.current;
        const nextVol = Number(e.target.value);
        if (!video || !Number.isFinite(nextVol)) return;
        video.volume = nextVol;
        video.muted = nextVol === 0;
        setVolume(nextVol);
        setIsMuted(nextVol === 0);
    }, []);

    const toggleMute = useCallback(() => {
        const video = videoRef.current;
        if (!video) return;
        const nextMuted = !video.muted;
        video.muted = nextMuted;
        setIsMuted(nextMuted);
        if (!nextMuted && video.volume === 0) {
            video.volume = 0.7;
            setVolume(0.7);
        }
    }, []);

    const handleSelectRate = useCallback((rate: number) => {
        const video = videoRef.current;
        if (video) {
            video.playbackRate = rate;
        }
        setPlaybackRate(rate);
        setSpeedMenuOpen(false);
    }, []);

    const toggleFullscreen = useCallback(async () => {
        if (typeof document === 'undefined') return;
        const container = containerRef.current as (HTMLDivElement & {
            webkitRequestFullscreen?: () => Promise<void>;
        }) | null;
        if (!container) return;

        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else if (typeof container.requestFullscreen === 'function') {
                await container.requestFullscreen();
            } else if (typeof container.webkitRequestFullscreen === 'function') {
                await container.webkitRequestFullscreen();
            }
        } catch {
            // Guard against WebView / browser fullscreen restrictions
        }
    }, []);

    const togglePictureInPicture = useCallback(async () => {
        if (typeof document === 'undefined') return;
        const videoEl = videoRef.current;
        if (!videoEl || !document.pictureInPictureEnabled || videoEl.disablePictureInPicture) {
            return;
        }
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else if (typeof videoEl.requestPictureInPicture === 'function') {
                await videoEl.requestPictureInPicture();
            }
        } catch {
            // Ignore PiP rejection in restricted contexts
        }
    }, []);

    const handleRetry = useCallback(() => {
        const video = videoRef.current;
        setHasError(false);
        setIsBuffering(true);
        if (video) {
            video.load();
        } else {
            setReloadKey((prev) => prev + 1);
        }
    }, []);

    const playedPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
    const bufferedPct = duration > 0 ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;

    return (
        <figure className={`w-full flex flex-col gap-2 ${className}`}>
            <div
                ref={containerRef}
                className="group relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-white/10 shadow-xl select-none"
            >
                {/* Badge discreto de streaming direto */}
                <div className="pointer-events-none absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/10 px-2.5 py-1 text-[10px] font-medium text-gray-200 shadow-sm">
                    <Radio className="w-3 h-3 text-brand-yellow shrink-0" />
                    <span>Streaming Direto • Servidor Aurtistic</span>
                </div>

                {resolvedSrc ? (
                    <video
                        key={reloadKey}
                        ref={videoRef}
                        src={resolvedSrc}
                        poster={hasExplicitPoster ? posterUrl! : undefined}
                        playsInline
                        preload="metadata"
                        crossOrigin="anonymous"
                        aria-label={title || caption || 'Player de vídeo Aurtistic'}
                        className="w-full h-full object-contain bg-black cursor-pointer"
                        onClick={togglePlayPause}
                        onLoadedMetadata={(e) => {
                            const vid = e.currentTarget;
                            setDuration(Number.isFinite(vid.duration) ? vid.duration : 0);
                            vid.playbackRate = playbackRate;
                            setIsBuffering(false);
                            setHasError(false);
                            updateBuffered();
                        }}
                        onTimeUpdate={(e) => {
                            setCurrentTime(e.currentTarget.currentTime);
                            updateBuffered();
                        }}
                        onProgress={updateBuffered}
                        onPlay={() => {
                            setIsPlaying(true);
                            setHasError(false);
                        }}
                        onPause={() => setIsPlaying(false)}
                        onEnded={() => setIsPlaying(false)}
                        onWaiting={() => setIsBuffering(true)}
                        onCanPlay={() => {
                            setIsBuffering(false);
                            setHasError(false);
                        }}
                        onPlaying={() => {
                            setIsBuffering(false);
                            setHasError(false);
                        }}
                        onLoadedData={() => setIsBuffering(false)}
                        onVolumeChange={(e) => {
                            setIsMuted(e.currentTarget.muted);
                            setVolume(e.currentTarget.volume);
                        }}
                        onRateChange={(e) => setPlaybackRate(e.currentTarget.playbackRate)}
                        onError={() => {
                            setIsPlaying(false);
                            setIsBuffering(false);
                            setHasError(true);
                        }}
                    />
                ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 text-xs p-6">
                        URL de streaming indisponível.
                    </div>
                )}

                {/* Spinner de buffering */}
                {isBuffering && !hasError && (
                    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
                        <Loader2 className="w-10 h-10 text-brand-yellow animate-spin" />
                    </div>
                )}

                {/* Botão central Play/Pause */}
                {!hasError && resolvedSrc && !isBuffering && (
                    <button
                        type="button"
                        onClick={togglePlayPause}
                        aria-label={isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo'}
                        className={`absolute inset-0 m-auto z-10 w-16 h-16 rounded-full bg-black/70 hover:bg-brand-yellow text-white hover:text-gray-950 border border-white/20 flex items-center justify-center transition-all duration-200 shadow-2xl ${
                            isPlaying ? 'opacity-0 group-hover:opacity-100 scale-95 group-hover:scale-100' : 'opacity-100 scale-100'
                        }`}
                    >
                        {isPlaying ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-0.5" />}
                    </button>
                )}

                {/* Tela limpa de resiliência (503 / offline) */}
                {hasError && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[#101217]/95 backdrop-blur-md p-6 text-center">
                        <div className="w-12 h-12 rounded-2xl bg-brand-red/15 border border-brand-red/30 flex items-center justify-center text-brand-red">
                            <AlertTriangle className="w-6 h-6" />
                        </div>
                        <p className="text-sm font-semibold text-white max-w-sm">
                            Servidor de mídia temporariamente indisponível ou offline
                        </p>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-yellow hover:bg-[#E5B800] text-gray-950 text-xs font-bold uppercase tracking-wider transition-colors shadow"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Tentar novamente</span>
                        </button>
                    </div>
                )}

                {/* Barra de controles inferior estilo YouTube */}
                {!hasError && resolvedSrc && (
                    <div
                        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-8 pb-2.5 px-3 sm:px-4 transition-opacity duration-200 ${
                            isPlaying ? 'opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100' : 'opacity-100'
                        }`}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Barra dupla de buffered + progresso interativo */}
                        <div className="relative w-full h-3 flex items-center mb-2 group/seek">
                            <div className="w-full h-1 group-hover/seek:h-1.5 transition-all rounded-full bg-white/20 overflow-hidden relative">
                                <div
                                    className="absolute inset-y-0 left-0 bg-white/40 transition-all duration-150"
                                    style={{ width: `${bufferedPct}%` }}
                                />
                                <div
                                    className="absolute inset-y-0 left-0 bg-brand-yellow transition-all duration-75"
                                    style={{ width: `${playedPct}%` }}
                                />
                            </div>
                            <input
                                type="range"
                                min={0}
                                max={duration > 0 ? duration : 100}
                                step={0.1}
                                value={Math.min(currentTime, duration > 0 ? duration : 100)}
                                onChange={handleSeek}
                                aria-label="Linha do tempo do vídeo"
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                            />
                        </div>

                        <div className="flex items-center justify-between gap-2 text-white">
                            {/* Esquerda: Play/Pause + Volume + Timecode */}
                            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                                <button
                                    type="button"
                                    onClick={togglePlayPause}
                                    aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                                    className="p-1.5 rounded-lg hover:bg-white/10 transition-colors shrink-0"
                                >
                                    {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={toggleMute}
                                        aria-label={isMuted ? 'Ativar som' : 'Silenciar'}
                                        className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
                                    >
                                        {isMuted || volume === 0 ? (
                                            <VolumeX className="w-4 h-4 text-gray-300" />
                                        ) : (
                                            <Volume2 className="w-4 h-4" />
                                        )}
                                    </button>
                                    <input
                                        type="range"
                                        min={0}
                                        max={1}
                                        step={0.05}
                                        value={isMuted ? 0 : volume}
                                        onChange={handleVolumeChange}
                                        aria-label="Volume"
                                        className="hidden sm:block w-16 h-1 accent-brand-yellow cursor-pointer"
                                    />
                                </div>

                                <span className="text-[11px] font-mono text-gray-200 tabular-nums truncate">
                                    {formatTimecode(currentTime)} / {formatTimecode(duration)}
                                </span>
                            </div>

                            {/* Direita: Velocidade + PiP (feature-detected) + Fullscreen */}
                            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 relative">
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setSpeedMenuOpen((prev) => !prev)}
                                        aria-label="Velocidade de reprodução"
                                        className="px-2 py-1 rounded-lg hover:bg-white/10 text-[11px] font-mono font-bold text-gray-200 transition-colors"
                                    >
                                        {playbackRate}x
                                    </button>
                                    {speedMenuOpen && (
                                        <div className="absolute right-0 bottom-full mb-2 w-24 rounded-xl bg-[#181A20]/95 backdrop-blur-md border border-white/15 py-1 shadow-2xl z-30">
                                            {PLAYBACK_RATES.map((rate) => (
                                                <button
                                                    key={rate}
                                                    type="button"
                                                    onClick={() => handleSelectRate(rate)}
                                                    className={`w-full text-left px-3 py-1.5 text-xs font-mono flex items-center justify-between transition-colors ${
                                                        playbackRate === rate
                                                            ? 'text-brand-yellow font-bold bg-white/10'
                                                            : 'text-gray-200 hover:bg-white/10'
                                                    }`}
                                                >
                                                    <span>{rate}x</span>
                                                    {playbackRate === rate && <span className="w-1.5 h-1.5 rounded-full bg-brand-yellow" />}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {pipSupported && (
                                    <button
                                        type="button"
                                        onClick={togglePictureInPicture}
                                        aria-label={isPipActive ? 'Sair do Picture-in-Picture' : 'Picture-in-Picture'}
                                        title="Picture-in-Picture"
                                        className={`p-1.5 rounded-lg hover:bg-white/10 transition-colors ${
                                            isPipActive ? 'text-brand-yellow' : 'text-gray-200'
                                        }`}
                                    >
                                        <PictureInPicture2 className="w-4 h-4" />
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={toggleFullscreen}
                                    aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                                    title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                                    className="p-1.5 rounded-lg hover:bg-white/10 transition-colors text-gray-200"
                                >
                                    {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {caption && (
                <figcaption className="text-xs text-gray-400 text-center italic mt-1 font-sans">
                    {caption}
                </figcaption>
            )}
        </figure>
    );
}
