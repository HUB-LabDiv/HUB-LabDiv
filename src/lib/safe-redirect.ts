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

/**
 * Sanitiza caminhos relativos de retorno (`returnTo`) para evitar Open Redirect
 * ou injeção de esquemas perigosos (ex.: `//evil.com`, `javascript:`, `http:`).
 */
export function sanitizeReturnToPath(raw?: string | null, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;

  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Rejeita protocol-relative, barras invertidas, caracteres de controle e esquemas URI
  if (
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return fallback;
  }

  // Aceita a raiz '/' ou caminhos relativos internos iniciados por '/' seguido de caractere não-'/' e não-'\'
  if (trimmed === '/') {
    return '/';
  }
  if (!/^\/[^/\\]/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}
