// A tiny SVG toolkit for the Gearfolk diagrams: boxes, groups, cylinders, pills and routed arrows in the game's palette.
// Each diagram file in this folder describes one picture with these calls; `build.mjs` writes the SVG and renders the PNG.

export const PAPER = '#FAF3E3';
export const INK = '#3B2617';
export const MUTED = '#6E5A47';
export const BRASS = '#C9A227';
export const WALNUT = '#5B3A24';
export const CREAM = '#F2E6CF';
export const TEAL = '#1F5C5C';
export const LAMP = '#FFC66D';

// Fill, stroke and text colour for each kind of node. The legend in the footer names them.
export const KINDS = {
  client: {
    fill: '#E1EEEC',
    stroke: TEAL,
    text: INK,
    label: 'Client code (runs in the post)',
  },
  server: {
    fill: '#F8EBBE',
    stroke: '#A8861A',
    text: INK,
    label: 'Server code (Hono)',
  },
  shared: {
    fill: '#FFFFFF',
    stroke: WALNUT,
    text: INK,
    label: 'Shared pure code',
  },
  data: { fill: '#EDDCC5', stroke: WALNUT, text: INK, label: 'Data store' },
  reddit: {
    fill: '#EFE9DD',
    stroke: '#8A7B66',
    text: INK,
    label: 'Reddit platform',
  },
  key: {
    fill: '#FFE2A6',
    stroke: '#C98A00',
    text: INK,
    label: 'Key step or result',
  },
  warn: {
    fill: '#F5DAD0',
    stroke: '#A24A34',
    text: INK,
    label: 'Untrusted or refused',
  },
  plain: { fill: '#FFFFFF', stroke: '#B8A88F', text: INK, label: 'Other' },
};

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const NARROW = new Set("il.,:;'|!()[]/ ".split(''));
const MID = new Set('fjrtI-'.split(''));
const WIDE = new Set('mwMW@'.split(''));
/** Width estimate in px of a string set in Cabin (a little generous, so the PNG and any fallback font both fit). */
export function tw(s, size, bold = false) {
  let w = 0;
  for (const ch of String(s)) {
    if (NARROW.has(ch)) w += 0.29;
    else if (MID.has(ch)) w += 0.38;
    else if (WIDE.has(ch)) w += 0.8;
    else if (ch >= 'A' && ch <= 'Z') w += 0.63;
    else if (ch >= '0' && ch <= '9') w += 0.56;
    else w += 0.52;
  }
  return w * size * (bold ? 1.07 : 1);
}

export function wrap(text, maxW, size, bold = false) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (line && tw(t, size, bold) > maxW) {
        out.push(line);
        line = word;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

function roundedPath(pts, r = 10) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(x - px, y - py);
    const l2 = Math.hypot(nx - x, ny - y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const ax = x - ((x - px) / l1) * rr;
    const ay = y - ((y - py) / l1) * rr;
    const bx = x + ((nx - x) / l2) * rr;
    const by = y + ((ny - y) / l2) * rr;
    d += ` L${ax} ${ay} Q${x} ${y} ${bx} ${by}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last[0]} ${last[1]}`;
}

export class Diagram {
  constructor({
    id,
    title,
    subtitle,
    w = 1440,
    h = 900,
    legend = ['client', 'server', 'shared', 'data', 'reddit'],
  }) {
    Object.assign(this, { id, title, subtitle, w, h, legend });
    this.parts = [];
    this.warnings = [];
    this.markers = new Set();
  }

  add(s) {
    this.parts.push(s);
  }

  /** A node. `lines` is body text (auto-wrapped); `title` is bold. Returns anchors for arrows. */
  box(x, y, w, h, title, lines = [], o = {}) {
    const k = KINDS[o.kind ?? 'plain'];
    const ts = o.titleSize ?? 17;
    const bs = o.size ?? 14;
    const pad = o.pad ?? 12;
    const left = o.align === 'left';
    const padL = o.padL ?? pad;
    const inner = w - padL - pad;
    const tl = title ? wrap(title, inner, ts, true) : [];
    const paras = lines.map((l) => wrap(l, inner, bs));
    const pgap = o.pgap ?? 0;
    const body = paras.flat();
    const lh = bs * 1.32;
    const th = ts * 1.25;
    const total =
      tl.length * th +
      body.length * lh +
      (tl.length && body.length ? 4 : 0) +
      Math.max(0, paras.length - 1) * pgap;
    if (total > h - 8)
      this.warnings.push(
        `${this.id}: text overflows box "${title}" (${Math.round(total)} > ${h - 8})`
      );
    let ty = o.top ? y + pad + 2 : y + (h - total) / 2;
    const cx = left ? x + padL : x + padL + inner / 2;
    const anchor = left ? 'start' : 'middle';
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 12}" fill="${k.fill}" stroke="${k.stroke}" stroke-width="${o.sw ?? 2}"${o.dashed ? ' stroke-dasharray="7 5"' : ''}/>`;
    for (const t of tl) {
      s += `<text x="${cx}" y="${ty + ts * 0.95}" text-anchor="${anchor}" font-size="${ts}" font-weight="700" fill="${k.text}">${esc(t)}</text>`;
      ty += th;
    }
    if (tl.length && body.length) ty += 4;
    paras.forEach((para, pi) => {
      if (pi > 0) ty += pgap;
      for (const t of para) {
        s += `<text x="${cx}" y="${ty + bs * 0.95}" text-anchor="${anchor}" font-size="${bs}" fill="${o.muted === false ? k.text : '#4A3727'}">${esc(t)}</text>`;
        ty += lh;
      }
    });
    this.add(s);
    return anchors(x, y, w, h);
  }

  /** A cylinder for a data store. */
  cyl(x, y, w, h, title, lines = [], o = {}) {
    const k = KINDS[o.kind ?? 'data'];
    const e = 12;
    let s = `<path d="M${x} ${y + e} A${w / 2} ${e} 0 0 1 ${x + w} ${y + e} V${y + h - e} A${w / 2} ${e} 0 0 1 ${x} ${y + h - e} Z" fill="${k.fill}" stroke="${k.stroke}" stroke-width="2"${o.dashed ? ' stroke-dasharray="7 5"' : ''}/>`;
    s += `<path d="M${x} ${y + e} A${w / 2} ${e} 0 0 0 ${x + w} ${y + e}" fill="none" stroke="${k.stroke}" stroke-width="2"/>`;
    const ts = o.titleSize ?? 16;
    const bs = o.size ?? 13.5;
    const inner = w - 20;
    const tl = wrap(title, inner, ts, true);
    const body = lines.flatMap((l) => wrap(l, inner, bs));
    const lh = bs * 1.3;
    const th = ts * 1.25;
    const total = tl.length * th + body.length * lh + (body.length ? 3 : 0);
    if (total > h - 2 * e - 4)
      this.warnings.push(
        `${this.id}: text overflows cylinder "${title}" (${Math.round(total)} > ${h - 2 * e - 4})`
      );
    let ty = y + e + 4 + (h - 2 * e - 4 - total) / 2;
    for (const t of tl) {
      s += `<text x="${x + w / 2}" y="${ty + ts * 0.95}" text-anchor="middle" font-size="${ts}" font-weight="700" fill="${k.text}">${esc(t)}</text>`;
      ty += th;
    }
    if (body.length) ty += 3;
    for (const t of body) {
      s += `<text x="${x + w / 2}" y="${ty + bs * 0.95}" text-anchor="middle" font-size="${bs}" fill="#4A3727">${esc(t)}</text>`;
      ty += lh;
    }
    this.add(s);
    return anchors(x, y, w, h);
  }

  /** A labelled container that sits behind its children (call it first). */
  group(x, y, w, h, label, o = {}) {
    const k = KINDS[o.kind ?? 'plain'];
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 18}" fill="${o.fill ?? k.fill}" fill-opacity="${o.opacity ?? 0.38}" stroke="${k.stroke}" stroke-width="1.6"${o.solid ? '' : ' stroke-dasharray="3 5"'}/>`;
    if (label)
      s += `<text x="${x + 16}" y="${y + 24}" font-size="13.5" font-weight="700" letter-spacing="0.9" fill="${k.stroke}">${esc(label.toUpperCase())}</text>`;
    this.add(s);
    return anchors(x, y, w, h);
  }

  /** A small rounded tag whose width follows its text. */
  pill(x, y, text, o = {}) {
    const k = KINDS[o.kind ?? 'plain'];
    const size = o.size ?? 13;
    const w = Math.ceil(tw(text, size, o.bold ?? true) + 22);
    const h = size + 14;
    this.add(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${k.fill}" stroke="${k.stroke}" stroke-width="1.6"/><text x="${x + w / 2}" y="${y + h / 2 + size * 0.35}" text-anchor="middle" font-size="${size}" font-weight="${o.bold === false ? 400 : 700}" fill="${k.text}">${esc(text)}</text>`
    );
    return anchors(x, y, w, h);
  }

  /** Free text; `\n` breaks lines. */
  text(x, y, str, o = {}) {
    const size = o.size ?? 14;
    const lh = size * 1.32;
    const lines = o.wrap
      ? wrap(str, o.wrap, size, o.bold)
      : String(str).split('\n');
    let s = '';
    lines.forEach((l, i) => {
      s += `<text x="${x}" y="${y + size * 0.95 + i * lh}" text-anchor="${o.anchor ?? 'start'}" font-size="${size}" font-weight="${o.bold ? 700 : 400}" ${o.italic ? 'font-style="italic" ' : ''}fill="${o.fill ?? MUTED}"${o.spacing ? ` letter-spacing="${o.spacing}"` : ''}>${esc(l)}</text>`;
    });
    this.add(s);
    return { lines: lines.length, h: lines.length * lh };
  }

  /** A numbered step badge. */
  num(x, y, n, o = {}) {
    this.add(
      `<circle cx="${x}" cy="${y}" r="${o.r ?? 13}" fill="${o.fill ?? WALNUT}"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="${CREAM}">${n}</text>`
    );
  }

  /** An arrow through `pts` ([x,y] pairs) with an optional label. */
  arrow(pts, o = {}) {
    const col = o.color ?? WALNUT;
    const id = `ah${col.replace('#', '')}`;
    this.markers.add(col);
    const path = roundedPath(pts, o.r ?? 10);
    let s = `<path d="${path}" fill="none" stroke="${col}" stroke-width="${o.sw ?? 2}"${o.dashed ? ' stroke-dasharray="7 5"' : ''}${o.noHead ? '' : ` marker-end="url(#${id})"`}${o.both ? ` marker-start="url(#${id}s)"` : ''}/>`;
    if (o.both) this.markers.add(`s${col}`);
    if (o.label) {
      let lx;
      let ly;
      if (o.at) [lx, ly] = o.at;
      else {
        // the middle of the longest segment
        let best = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          const l = Math.hypot(
            pts[i + 1][0] - pts[i][0],
            pts[i + 1][1] - pts[i][1]
          );
          if (l > best) {
            best = l;
            lx = (pts[i][0] + pts[i + 1][0]) / 2;
            ly = (pts[i][1] + pts[i + 1][1]) / 2;
          }
        }
      }
      const size = o.lsize ?? 13;
      const lines = String(o.label).split('\n');
      lines.forEach((l, i) => {
        s += `<text x="${lx}" y="${ly + size * 0.35 + (i - (lines.length - 1) / 2) * size * 1.25 - (o.lift ?? 0)}" text-anchor="${o.lanchor ?? 'middle'}" font-size="${size}" font-weight="${o.lbold ? 700 : 400}" fill="${o.lcolor ?? INK}" stroke="${PAPER}" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${esc(l)}</text>`;
      });
    }
    this.add(s);
  }

  svg(fontCss) {
    const defs = [...this.markers]
      .map((c) => {
        const start = c.startsWith('s');
        const col = start ? c.slice(1) : c;
        const id = `ah${col.replace('#', '')}${start ? 's' : ''}`;
        return start
          ? `<marker id="${id}" viewBox="0 0 12 12" refX="2" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto"><path d="M12 1 L2 6 L12 11 Z" fill="${col}"/></marker>`
          : `<marker id="${id}" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 1 L10 6 L0 11 Z" fill="${col}"/></marker>`;
      })
      .join('');
    const legendItems = this.legend.map((n) => KINDS[n]);
    let lx = this.w - 40;
    let legend = '';
    for (const it of [...legendItems].reverse()) {
      const wtxt = tw(it.label, 13);
      lx -= wtxt + 34;
      legend += `<rect x="${lx}" y="${this.h - 40}" width="22" height="16" rx="5" fill="${it.fill}" stroke="${it.stroke}" stroke-width="1.8"/><text x="${lx + 30}" y="${this.h - 27}" font-size="13" fill="${MUTED}">${esc(it.label)}</text>`;
      lx -= 14;
    }
    const sub = this.subtitle
      ? wrap(this.subtitle, this.w - 140, 17)
          .map(
            (l, i) =>
              `<text x="58" y="${99 + i * 23}" font-size="17" fill="${MUTED}">${esc(l)}</text>`
          )
          .join('')
      : '';
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" font-family="Cabin, 'Segoe UI', Helvetica, Arial, sans-serif" role="img" aria-labelledby="t d">
<title id="t">${esc(this.title)}</title>
<desc id="d">${esc(this.subtitle ?? '')}</desc>
<style>${fontCss}</style>
<defs>${defs}</defs>
<rect width="${this.w}" height="${this.h}" fill="${PAPER}"/>
<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" fill="none" stroke="${BRASS}" stroke-width="2" opacity="0.55"/>
<rect x="36" y="34" width="7" height="${this.subtitle && wrap(this.subtitle, this.w - 140, 17).length > 1 ? 84 : 66}" rx="3.5" fill="${BRASS}"/>
<text x="58" y="66" font-family="Elsie, Georgia, serif" font-size="36" fill="${WALNUT}">${esc(this.title)}</text>
${sub}
${this.parts.join('\n')}
<text x="40" y="${this.h - 27}" font-size="13" fill="${MUTED}">Gearfolk | a daily clockwork repair race for Reddit | diagram ${this.id}</text>
${legend}
</svg>
`;
  }
}

function anchors(x, y, w, h) {
  return {
    x,
    y,
    w,
    h,
    l: [x, y + h / 2],
    r: [x + w, y + h / 2],
    t: [x + w / 2, y],
    b: [x + w / 2, y + h],
    cx: x + w / 2,
    cy: y + h / 2,
  };
}
