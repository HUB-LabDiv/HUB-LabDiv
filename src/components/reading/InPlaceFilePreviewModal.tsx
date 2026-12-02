'use client';

/*!
 * Hub de Comunicação Científica Lab-Div V4.0
 * Copyright (C) 2026 João Paulo Stangorlini de Carvalho
 *
 * Este programa é software livre: você pode redistribuí-lo e/ou modificá-lo
 * sob os termos da Licença Pública Geral Affero GNU (AGPLv3) conforme
 * publicada pela Free Software Foundation.
 */

import React, { useEffect } from 'react';
import { AurtisticFileViewer } from '@/components/reading/AurtisticFileViewer';
import { AurtisticStreamPlayer, isAurtisticStreamUrl } from '@/components/reading/AurtisticStreamPlayer';

export interface InPlaceFilePreviewModalProps {
  open: boolean;
  onClose: () => void;
  url: string;
  title?: string;
  mimeType?: string;
}

export function InPlaceFilePreviewModal({
  open,
  onClose,
  url,
  title = 'Visualização de Arquivo',
  mimeType,
}: InPlaceFilePreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !url) return null;

  const isStream = isAurtisticStreamUrl(url);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-card-dark border border-white/10 shadow-2xl p-4 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <h3 className="text-sm sm:text-base font-bukra font-bold text-white truncate">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar visualização"
            className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div className="w-full">
          {isStream ? (
            <AurtisticStreamPlayer url={url} title={title} />
          ) : (
            <AurtisticFileViewer content={{ url, fileName: title, mimeType: mimeType ?? '' }} />
          )}
        </div>
      </div>
    </div>
  );
}
