// The Gazette entry. Inline: a compact podium and one button. Expanded (the same page, reopened by `requestExpandedMode`): the full edition.
// Plain DOM, no three.js. Inline taps only; the expanded page may scroll (see `.mode-expanded` in gazette.css).

import '../styles/tokens.css';
import './gazette.css';
import './league.css';
import { context, getWebViewMode, requestExpandedMode } from '@devvit/web/client';
import type { GazetteResponse } from '../../shared/api';
import { isDateKey } from '../../shared/game/date';
import { paintPaper, paintPlaque } from '../ui/paint-dom';
import { watchMedals } from './medal';
import { renderError, renderGazette, renderPending, type GazetteMode } from './render';

/** The `post.entrypoints` key of this page. */
const GAZETTE_ENTRY = 'gazette';

const root = document.getElementById('gazette') as HTMLElement;
watchMedals(root); // a snoovatar that fails to load drops away and leaves the painted monogram

function currentMode(): GazetteMode {
  try {
    return getWebViewMode();
  } catch {
    return 'inline'; // outside Reddit there is no host object
  }
}
const mode = currentMode();
document.documentElement.classList.add(`mode-${mode}`);

/** The day this post reports on, from the post's data; the server falls back to its own idea of "latest" when it is absent. */
function postDay(): string | null {
  const day = (context?.postData as { day?: unknown } | undefined)?.day;
  return isDateKey(day) ? day : null;
}

const paintAll = (): void => {
  const sheet = document.getElementById('gz-sheet');
  if (sheet) paintPaper(sheet, { rule: false });
  for (const id of ['gz-open', 'gz-retry']) {
    const button = document.getElementById(id);
    if (button) paintPlaque(button, { label: '' }); // the words stay DOM text, so they scale and read aloud
  }
};

let painting = 0;
const resizeObserver = new ResizeObserver(() => {
  cancelAnimationFrame(painting);
  painting = requestAnimationFrame(paintAll);
});

function show(html: string): void {
  root.innerHTML = html; // built by render.ts from escaped text only
  resizeObserver.disconnect();
  const sheet = document.getElementById('gz-sheet');
  if (sheet) resizeObserver.observe(sheet);
  paintAll();
}

async function load(): Promise<void> {
  const day = postDay();
  try {
    const res = await fetch(day ? `/api/gazette?day=${encodeURIComponent(day)}` : '/api/gazette', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`gazette: ${res.status}`);
    const { gazette, town } = (await res.json()) as GazetteResponse;
    show(gazette ? renderGazette(gazette, mode, town) : renderPending(town));
  } catch (err) {
    console.warn('gazette failed', err);
    show(renderError());
  }
}

// One delegated listener: the buttons come and go as the page re-renders. Both calls are synchronous inside the click.
root.addEventListener('click', (event) => {
  const button = (event.target as Element).closest('button');
  if (button?.id === 'gz-open') requestExpandedMode(event, GAZETTE_ENTRY);
  else if (button?.id === 'gz-retry') void load();
});

void load();
