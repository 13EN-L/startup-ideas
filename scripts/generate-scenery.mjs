// Draws the scenery as pixel art, to match the animals and plants:
//
//   npm run assets:scenery
//
// Writes public/assets/clouds/cloud.png and public/assets/scenery/*.png at one
// file pixel per art pixel; the app scales every art pixel up to a 4x4 block
// (image-rendering: pixelated keeps the edges crisp). Ground and fence images
// are tiles that repeat. Edit a drawing or palette below and re-run.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');

// ---------- PNG writing ----------

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255];

/** rows: arrays of '#rrggbb' or null (transparent). */
function toPng(rows) {
  const h = rows.length;
  const w = rows[0].length;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  rows.forEach((row, y) => {
    raw[y * (1 + w * 4)] = 0; // no filter
    row.forEach((c, x) => {
      const [r, g, b, a] = c ? hex(c) : [0, 0, 0, 0];
      raw.set([r, g, b, a], y * (1 + w * 4) + 1 + x * 4);
    });
  });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function write(path, rows) {
  const file = join(assets, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, toPng(rows));
  console.log(`wrote ${path} (${rows[0].length}x${rows.length})`);
}

/** A drawing from a character map: each character is a palette key; '.' and ' ' use `base` (null: clear). */
function fromMap(lines, palette, base = null) {
  return lines.map((line) => [...line].map((ch) => (ch === '.' || ch === ' ' ? base : palette[ch] ?? base)));
}

// ---------- Palette (the app's design colours plus a few shades) ----------

const C = {
  darkBrown: '#4c2802',
  lightBrown: '#8c4c0c',
  woodLight: '#a8642a',
  straw: '#b07a3f',
  // Plot soil: a mid brown, so both the near-black early sprouts (pine, lilac,
  // carrot, basil) and the pale ones (succulent, monkeygrass) stand out.
  soil: '#7a5230',
  soilFurrow: '#674322',
  soilCrumb: '#8d6340',
  grass: '#7ab85f',
  grassDark: '#5e9a45',
  grassLight: '#95cc74',
  beige: '#f7f3ec',
  beigeShade: '#d6c7ad',
  white: '#ffffff',
  cloudShade: '#e2eef4',
  cloudEdge: '#c3d7e2',
  sun: '#ffd23f',
  sunLight: '#ffe680',
  sunEdge: '#f2a33a',
};

// ---------- Ground tiles (repeat seamlessly) ----------

// Grass (32x32): the design green with scattered tufts and light specks,
// placed unevenly so the repeat is hard to spot.
write(
  'scenery/grass.png',
  fromMap(
    [
      '................................',
      '..g.......................l.....',
      '.gg...........g.................',
      '..............gg.........g......',
      '.......l.................gg.....',
      '................................',
      '...........................g....',
      '....g......l..............gg....',
      '....gg..........................',
      '...................g............',
      '...................gg......l....',
      '..l.............................',
      '...........g....................',
      '..........gg.............g......',
      '.........................gg.....',
      '...g............l...............',
      '...gg...........................',
      '.......................g........',
      '...........l...........gg.......',
      '................................',
      '.............g..................',
      '.g...........gg.............l...',
      '.gg.............................',
      '.........................g......',
      '.......l.................gg.....',
      '................................',
      '..................g.............',
      '....g.............gg.......l....',
      '....gg..........................',
      '..............l.................',
      '..........................g.....',
      '..........................gg....',
    ],
    { g: C.grassDark, l: C.grassLight },
    C.grass,
  ),
);

// Pen dirt with straw.
write(
  'scenery/dirt.png',
  fromMap(
    [
      's...........t...',
      '.s..............',
      '..s.......s.....',
      '...........s....',
      '.....t......s...',
      '................',
      '.t........t.....',
      '..t.............',
      '...t.....s......',
      '..........s.....',
      '......s....s....',
      '.......s........',
      '..s.............',
      '...........t....',
      '.........s..t...',
      '................',
    ],
    { s: C.lightBrown, t: C.straw },
    C.darkBrown,
  ),
);

// Garden plot soil (8x8): tilled rows with a few lighter crumbs.
write(
  'scenery/soil.png',
  fromMap(
    ['........', '.kk...kk', '........', '....l...', '........', 'k...kk..', '........', '.l......'],
    { k: C.soilFurrow, l: C.soilCrumb },
    C.soil,
  ),
);

// ---------- Fence and gate (10 rows high, repeat across) ----------

// One post and the rails to the next post.
write(
  'scenery/fence.png',
  fromMap(
    [
      '.p..............',
      'hpp.............',
      'hpp.............',
      'hppHHHHHHHHHHHHH',
      'hppRRRRRRRRRRRRR',
      'hpp.............',
      'hpp.............',
      'hppHHHHHHHHHHHHH',
      'hppRRRRRRRRRRRRR',
      'hpp.............',
    ],
    { p: C.lightBrown, h: C.woodLight, H: C.woodLight, R: C.lightBrown },
  ),
);

// The pale gate: two uprights, two rails and a brace.
write(
  'scenery/gate.png',
  fromMap(
    [
      'FF....................FF',
      'Ff....................Ff',
      'Ff..................bbFf',
      'FFFFFFFFFFFFFFFFFFFFFFFF',
      'Ffffffffffffffffffffffff',
      'Ff.........bbb........Ff',
      'Ff.....bbb............Ff',
      'FFFFFFFFFFFFFFFFFFFFFFFF',
      'Ffffffffffffffffffffffff',
      'Ff....................Ff',
    ],
    { F: C.beige, f: C.beigeShade, b: C.beigeShade },
  ),
);

// ---------- Cloud and sun (drawn from shapes) ----------

function canvas(w, h) {
  const px = Array.from({ length: h }, () => Array(w).fill(null));
  const set = (x, y, c) => {
    if (x >= 0 && x < w && y >= 0 && y < h) px[y][x] = c;
  };
  const oval = (cx, cy, rx, ry, c) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / (rx + 0.35);
        const dy = (y - cy) / (ry + 0.35);
        if (dx * dx + dy * dy <= 1) set(x, y, c);
      }
    }
  };
  /** A one-pixel edge around everything drawn so far. */
  const outline = (c) => {
    const edge = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (px[y][x]) continue;
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => px[y + dy]?.[x + dx]);
        if (near) edge.push([x, y]);
      }
    }
    for (const [x, y] of edge) set(x, y, c);
  };
  return { px, set, oval, outline, w, h };
}

// Cloud, 44x20: puffs on a flat base, shaded underneath. Labels sit on it.
{
  const cl = canvas(44, 20);
  cl.oval(12.5, 11, 8, 6, C.white);
  cl.oval(22, 8, 10, 7, C.white);
  cl.oval(31.5, 11, 8, 6, C.white);
  for (let y = 11; y <= 17; y++) for (let x = 5; x <= 38; x++) cl.set(x, y, C.white);
  // Shade the bottom rows.
  for (let y = 15; y <= 17; y++) for (let x = 0; x < 44; x++) if (cl.px[y][x]) cl.set(x, y, C.cloudShade);
  cl.outline(C.cloudEdge);
  write('clouds/cloud.png', cl.px);
}

// Sun, 24x24: a round face with eight short rays.
{
  const s = canvas(24, 24);
  s.oval(11.5, 11.5, 6, 6, C.sun);
  s.oval(10, 10, 2.5, 2.5, C.sunLight);
  s.outline(C.sunEdge);
  const rays = [
    [11, 0], [12, 0], [11, 1], [12, 1],
    [11, 22], [12, 22], [11, 23], [12, 23],
    [0, 11], [0, 12], [1, 11], [1, 12],
    [22, 11], [22, 12], [23, 11], [23, 12],
    [3, 3], [4, 4], [20, 3], [19, 4], [3, 20], [4, 19], [20, 20], [19, 19],
  ];
  for (const [x, y] of rays) s.set(x, y, C.sunEdge);
  write('scenery/sun.png', s.px);
}
