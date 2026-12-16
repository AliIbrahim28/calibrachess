// Draws the original Pebble piece set into src/assets/pieces/pebble/ (run: npm run build:pieces).
// Pebble piece generator. Every shape is a convex "core" polygon grown by a radius,
// so the outline (radius + o) and the black inner rim (radius - r) are exact offsets.
import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? new URL('../src/assets/pieces/pebble', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const O = 1.7; // outline thickness outside the shape edge
const RIM = 1.0; // black pieces: lighter rim just inside the edge
const f = (n) => Number(n.toFixed(2));

function shapePath(core, R) {
  let pts = core.map(([x, y]) => ({ x, y }));
  if (pts.length === 1) {
    const { x, y } = pts[0];
    return `M${f(x - R)} ${f(y)}A${f(R)} ${f(R)} 0 1 1 ${f(x + R)} ${f(y)}A${f(R)} ${f(R)} 0 1 1 ${f(x - R)} ${f(y)}Z`;
  }
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  if (area < 0) pts = pts.reverse();
  const n = pts.length;
  const normal = (a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    return { x: dy / l, y: -dx / l };
  };
  let d = '';
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const nIn = normal(prev, cur);
    const nOut = normal(cur, next);
    const p1 = { x: cur.x + R * nIn.x, y: cur.y + R * nIn.y };
    const p2 = { x: cur.x + R * nOut.x, y: cur.y + R * nOut.y };
    d += i === 0 ? `M${f(p1.x)} ${f(p1.y)}` : `L${f(p1.x)} ${f(p1.y)}`;
    if (R > 0.01) d += `A${f(R)} ${f(R)} 0 0 1 ${f(p2.x)} ${f(p2.y)}`;
  }
  return d + 'Z';
}

const S = (core, R) => ({ core, R });
const circle = (x, y, R) => S([[x, y]], R);
const cap = (x1, y1, x2, y2, R) => S([[x1, y1], [x2, y2]], R);
const rect = (x1, y1, x2, y2, R) => S([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], R);

const PAL = {
  w: { body: '#F6EFE3', line: '#2A1D18', hl: '#FFFFFF', eye: '#2A1D18', slit: '#2A1D18' },
  b: { body: '#2B211D', line: '#120B08', rim: '#6B5A52', hl: '#6B5A52', eye: '#EFE4CD', slit: '#6B5A52' },
};

function render(piece, color) {
  const c = PAL[color];
  let out = '';
  for (const group of piece.groups) {
    out += `<path fill="${c.line}" d="${group.map((s) => shapePath(s.core, s.R + O)).join('')}"/>`;
    if (color === 'b') {
      out += `<path fill="${c.rim}" d="${group.map((s) => shapePath(s.core, s.R)).join('')}"/>`;
      out += `<path fill="${c.body}" d="${group.map((s) => shapePath(s.core, Math.max(s.R - RIM, 0.3))).join('')}"/>`;
    } else {
      out += `<path fill="${c.body}" d="${group.map((s) => shapePath(s.core, s.R)).join('')}"/>`;
    }
  }
  if (piece.slit) out += `<path fill="${c.slit}" d="${piece.slit.map((s) => shapePath(s.core, s.R)).join('')}"/>`;
  if (piece.hl) out += `<path fill="${c.hl}" opacity="${color === 'w' ? 1 : 0.9}" d="${piece.hl.map((s) => shapePath(s.core, s.R)).join('')}"/>`;
  if (piece.eyes) out += `<g class="pebble-eyes"><path fill="${c.eye}" d="${piece.eyes.map((s) => shapePath(s.core, s.R)).join('')}"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45">${out}</svg>\n`;
}

const base = [rect(13.5, 35.6, 31.5, 37, 2.4)];
const eyes = (y, gap = 2.3, cx = 22.5, h = 0.85, r = 0.95) => [
  cap(cx - gap, y - h, cx - gap, y + h, r),
  cap(cx + gap, y - h, cx + gap, y + h, r),
];

const PIECES = {
  P: {
    groups: [
      [S([[18.5, 28], [26.5, 28], [29.5, 34.5], [15.5, 34.5]], 2.4)],
      [circle(22.5, 19.5, 7.2)],
      base,
    ],
    hl: [cap(18.6, 16.6, 19.6, 15.2, 1)],
    eyes: eyes(20.2, 2.4),
  },
  R: {
    groups: [
      [
        rect(14.8, 15, 30.2, 33, 2.6),
        rect(13.2, 9.5, 15.4, 13, 1.9),
        rect(21.4, 9.5, 23.6, 13, 1.9),
        rect(29.6, 9.5, 31.8, 13, 1.9),
        rect(13.2, 13, 31.8, 15.5, 1.9),
      ],
      base,
    ],
    hl: [cap(15.4, 17.5, 15.4, 22, 0.9)],
    eyes: eyes(23, 2.5),
  },
  N: {
    groups: [
      [S([[24.6, 11], [27.4, 4.6], [29.2, 11.4]], 1.5)],
      [
        S([[22, 15], [28, 12], [31, 22], [31, 33], [19.5, 33], [20, 24.5]], 2.6),
        cap(24.5, 14.2, 12.8, 20.4, 4.7),
      ],
      base,
    ],
    hl: [cap(26.6, 16, 27.8, 20.5, 0.9)],
    eyes: [cap(16.6, 15.6, 16.6, 17.3, 0.9), cap(20.8, 13.6, 20.8, 15.3, 0.9)],
  },
  B: {
    groups: [
      [S([[22.5, 12.5], [26.4, 19.5], [25.8, 28.5], [19.2, 28.5], [18.6, 19.5]], 3)],
      [cap(18.6, 31.4, 26.4, 31.4, 1.7)],
      [circle(22.5, 7.6, 2.4)],
      base,
    ],
    slit: [cap(28.6, 14.6, 23.9, 19.6, 0.8)],
    hl: [cap(19.2, 19.2, 20.4, 16.6, 0.85)],
    eyes: eyes(23.8, 2.1),
  },
  Q: {
    groups: [
      [S([[17.5, 15.5], [27.5, 15.5], [29.8, 31], [15.2, 31]], 3)],
      [
        circle(12.6, 12.4, 2.1),
        circle(17.4, 9.6, 2.1),
        circle(22.5, 8.4, 2.1),
        circle(27.6, 9.6, 2.1),
        circle(32.4, 12.4, 2.1),
      ],
      base,
    ],
    hl: [cap(17.2, 19, 16.8, 24, 0.9)],
    eyes: eyes(23.2, 2.4),
  },
  K: {
    groups: [
      [cap(22.5, 3.6, 22.5, 11, 1.7), cap(18.9, 6.6, 26.1, 6.6, 1.7)],
      [S([[16.6, 16.5], [28.4, 16.5], [30.2, 31], [14.8, 31]], 3), circle(22.5, 14.3, 3.6)],
      base,
    ],
    hl: [cap(17, 19.8, 16.7, 24.5, 0.9)],
    eyes: eyes(23.6, 2.4),
  },
};

for (const color of ['w', 'b']) {
  for (const [t, piece] of Object.entries(PIECES)) {
    writeFileSync(`${OUT}/${color}${t}.svg`, render(piece, color));
  }
}
console.log('wrote 12 pieces to', OUT);
