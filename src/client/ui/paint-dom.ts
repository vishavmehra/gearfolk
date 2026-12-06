// DOM painters (contract C-STYLE): the 3D UI's own canvas painters (world/ui/paint.ts), drawn into a DPR-aware canvas that sits behind
// an element's content, so the panels and the in-world plaques look the same. A canvas layer rather than a `background-image` URL, because
// the webview's CSP for `data:` and `blob:` images is not documented. The element should use `.plaque`, `.medallion` or `.paper`
// (tokens.css), which give it the flat fallback and `isolation: isolate`.

import { ensureFonts, FONT_BODY, PALETTE } from '../world/ui/palette.js';
import {
  paintMedallion as drawMedallion,
  paintPaper as drawPaper,
  paintPlaque as drawPlaque,
  type Ctx,
  type PlaqueState,
} from '../world/ui/paint.js';

export type { PlaqueState };

/** The glyphs a medallion can carry. */
export type MedallionGlyph = 'pause' | 'gift' | 'repair' | 'lens' | 'helper';

export interface PlaqueOpts {
  /** The words on the plaque. */
  label: string;
  /** Idle, hover, disabled or lit. */
  state?: PlaqueState;
}

export interface MedallionOpts {
  /** The icon. */
  glyph: MedallionGlyph;
  /** The word under the icon. */
  label: string;
  /** Shows the hover look. */
  hover?: boolean;
  /** Shows the lit look (a control that is on). */
  active?: boolean;
}

export interface PaperOpts {
  /** The brass rule inset from the edge; default true. */
  rule?: boolean;
  /** How far in the outer rule sits, in CSS pixels; default 16 (the 3D card's). Compact panels use less, to keep their content room. */
  inset?: number;
}

export interface SealOpts {
  /** The small word above the figure. */
  label: string;
  /** The figure: a rank, a streak, a count. */
  figure: number;
}

/** The medallion painter draws on a fixed 256 px face; the canvas is scaled to the element. */
const MEDALLION_FACE = 256;

/**
 * Sizes the element's `.paint-bg` canvas to its box at the device pixel ratio, scales the context so `draw` works in a `logicalW` x
 * `logicalH` space, and calls it. Does nothing when the element has no size yet (call it again after layout).
 */
function paintInto(
  el: HTMLElement,
  logicalW: number,
  logicalH: number,
  draw: (ctx: Ctx, w: number, h: number) => void
): void {
  const box = el.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return;
  const dpr = window.devicePixelRatio || 1;
  let canvas = el.querySelector<HTMLCanvasElement>(':scope > canvas.paint-bg');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'paint-bg';
    canvas.setAttribute('aria-hidden', 'true');
    el.prepend(canvas);
  }
  canvas.width = Math.ceil(box.width * dpr);
  canvas.height = Math.ceil(box.height * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(
    canvas.width / logicalW,
    0,
    0,
    canvas.height / logicalH,
    0,
    0
  );
  draw(ctx, logicalW, logicalH);
}

/** A rounded-rectangle path from `arcTo`, which every browser has (`roundRect` is newer). */
function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Runs `paint` now, and again once the brand fonts have loaded (canvas text never waits for a font on its own). */
function withFonts(paint: () => void): void {
  paint();
  void ensureFonts().then(paint);
}

/** Paints a brass plaque with its label behind `el`. Logical size is the element's CSS size, so text and rules keep their CSS-pixel size. */
export function paintPlaque(el: HTMLElement, opts: PlaqueOpts): void {
  const go = (): void => {
    const { width, height } = el.getBoundingClientRect();
    paintInto(el, width, height, (ctx, w, h) =>
      drawPlaque(ctx, w, h, opts.label, opts.state ?? 'idle')
    );
  };
  withFonts(go);
}

/** Paints a round brass medallion with a glyph and a word behind `el` (a square element, 44 px or more). */
export function paintMedallion(el: HTMLElement, opts: MedallionOpts): void {
  const go = (): void =>
    paintInto(el, MEDALLION_FACE, MEDALLION_FACE, (ctx) =>
      drawMedallion(
        ctx,
        MEDALLION_FACE,
        opts.glyph,
        opts.label,
        opts.hover ?? false,
        opts.active ?? false
      )
    );
  withFonts(go);
}

/** Paints cream paper with a brass rule behind `el`. */
export function paintPaper(el: HTMLElement, opts: PaperOpts = {}): void {
  const go = (): void => {
    const { width, height } = el.getBoundingClientRect();
    paintInto(el, width, height, (ctx, w, h) => {
      const rule = opts.rule ?? true;
      if (opts.inset === undefined || !rule) return drawPaper(ctx, w, h, rule);
      drawPaper(ctx, w, h, false);
      ctx.strokeStyle = PALETTE.brass;
      for (const [offset, line, radius] of [
        [opts.inset, 3, 8],
        [opts.inset + 8, 1, 4],
      ] as const) {
        ctx.lineWidth = line;
        roundedRect(ctx, offset, offset, w - 2 * offset, h - 2 * offset, radius);
        ctx.stroke();
      }
    });
  };
  withFonts(go);
}

/** Paints a round brass seal (a rank stamp) with a small word and a figure behind `el` (a square element, 56 px or more). */
export function paintSeal(el: HTMLElement, opts: SealOpts): void {
  const S = 128;
  const go = (): void =>
    paintInto(el, S, S, (ctx) => {
      const c = S / 2;
      ctx.clearRect(0, 0, S, S);
      const g = ctx.createRadialGradient(c, c * 0.8, S * 0.05, c, c, c);
      g.addColorStop(0, PALETTE.brassLit);
      g.addColorStop(0.7, PALETTE.brass);
      g.addColorStop(1, PALETTE.brassDark);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c, c, c - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c, c, c - 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c, c, c - 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const figure = String(Math.max(0, Math.floor(opts.figure)));
      ctx.font = `700 18px ${FONT_BODY}`;
      ctx.fillText(opts.label.toUpperCase(), c, c - 28);
      ctx.font = `700 ${figure.length > 2 ? 40 : 54}px ${FONT_BODY}`;
      ctx.fillText(figure, c, c + 12);
    });
  withFonts(go);
}
