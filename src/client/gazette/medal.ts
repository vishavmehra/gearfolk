// Snoovatar medallions (P1.7). Every medal is a brass ringed disc holding a painted monogram (real DOM text, so it scales and is never missing);
// when the server knows a snoovatar image it is laid over the monogram. A blocked or broken image just disappears and the monogram shows.
// The server's URL is untrusted text: only an https image is ever used, and it is escaped. Never a Snoo.

/** The one letter (or emoji) on a medal: the first letter or digit of the name, upper-cased; the first character when there is none; `?` for nothing. */
export function monogram(name: string): string {
  const trimmed = name.trim();
  const chars = (text: string): string | undefined => Array.from(text)[0];
  const first = chars(trimmed.replace(/^[^\p{L}\p{N}]+/u, '')) ?? chars(trimmed);
  return first === undefined ? '?' : first.toUpperCase();
}

/** The image URL when it is a well-formed https URL, normalised; otherwise null (the medal then shows its monogram alone). */
export function safeImageUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

/** The medal's HTML for a player. `image` is the raw server value (a URL, null or missing). Decorative: the name is always written beside it. */
export function medalHtml(name: string, image: string | null | undefined): string {
  const src = safeImageUrl(image);
  const img = src === null ? '' : `<img class="gz-snoo" src="${esc(src)}" alt="" width="64" height="64" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  return `<span class="gz-medal" aria-hidden="true"><span class="gz-mono">${esc(monogram(name))}</span>${img}</span>`;
}

/**
 * Listens on `root` for the snoovatar images' `load` and `error` events (they do not bubble, so this is the capture phase; an inline `onerror`
 * attribute would need an unsafe CSP). A loaded image fades in over the monogram; a failed one is removed. Returns the stop function.
 */
export function watchMedals(root: HTMLElement): () => void {
  const onEvent = (event: Event): void => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains('gz-snoo')) return;
    if (event.type === 'error') img.remove();
    else img.classList.add('is-loaded');
  };
  root.addEventListener('error', onEvent, true);
  root.addEventListener('load', onEvent, true);
  return () => {
    root.removeEventListener('error', onEvent, true);
    root.removeEventListener('load', onEvent, true);
  };
}
