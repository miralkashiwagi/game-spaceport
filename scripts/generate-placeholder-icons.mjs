/**
 * 仮アイテムアイコン（24x24px シンプル幾何学SVG）生成スクリプト（v2・全174種対応）。
 * 既存ファイルはデフォルトで上書きしない（--force で上書き）。
 * 後からアイテムを追加した際の仮画像生成にも利用できる。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENRES, ITEMS } from '../src/data/registry.ts';

/** @typedef {import('../src/types.ts').ItemDef} ItemDef */
/** @typedef {import('../src/types.ts').ItemRoute} ItemRoute */
/** @typedef {import('../src/types.ts').MutationKind} MutationKind */
/** @typedef {'base' | 'mid' | 'final' | 'mut_profit' | 'mut_use' | 'mut_key'} IconTier */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/assets/icons/items');
const force = process.argv.includes('--force');

const genreColor = Object.fromEntries(GENRES.map((g) => [g.id, g.color]));

const SPARKLE_PALETTE = {
  profit: {
    primary: '#f5c542',
    highlight: '#fde68a',
  },
  use: {
    primary: '#22d3ee',
    highlight: '#a5f3fc',
  },
};

const ROUTE_SUB_COLOR = {
  g: '#94a3b8',
  r1: '#cbd5e1',
  d1: '#34d399',
  d2: '#fb923c',
  r2: '#f5c542',
  e1: '#38bdf8',
  e2: '#c084fc',
  f1: '#4de2c5',
  f2: '#60a5fa',
  f3: '#ff5ccf',
  p1: '#86efac',
  p2: '#a78bfa',
};

/**
 * @param {ItemDef} item
 * @returns {MutationKind | null}
 */
function resolveMutationKind(item) {
  if (item.mutationKind === 'profit' || item.mutationKind === 'use' || item.mutationKind === 'key') {
    return item.mutationKind;
  }
  return null;
}

/**
 * @param {ItemDef} item
 * @returns {IconTier}
 */
function getTier(item) {
  const mutKind = resolveMutationKind(item);
  if (mutKind === 'key') return 'mut_key';
  if (mutKind === 'use') return 'mut_use';
  if (mutKind === 'profit') return 'mut_profit';
  if (item.tier === 'base' || item.tier === 'mid' || item.tier === 'final') {
    return item.tier;
  }
  return 'base';
}

/** @param {ItemRoute} route */
function renderRouteBadge(route) {
  const fill = ROUTE_SUB_COLOR[route] ?? '#94a3b8';
  switch (route) {
    case 'g':
      return `<circle cx="19.4" cy="4.6" r="1.6" fill="#0b1424" stroke="${fill}" stroke-width="1.1"/>`;
    case 'r1':
    case 'd1':
    case 'd2':
    case 'r2':
      return `<rect x="17.8" y="3" width="3.2" height="3.2" rx="0.7" fill="${fill}"/>`;
    case 'e1':
    case 'e2':
      return `<polygon points="19.4,2.8 21.3,6.2 17.5,6.2" fill="${fill}"/>`;
    case 'f1':
    case 'f2':
    case 'f3':
      return `<polygon points="19.4,2.6 21.3,4.6 19.4,6.6 17.5,4.6" fill="${fill}"/>`;
    case 'p1':
    case 'p2':
      return `<polygon points="19.4,2.7 21.1,3.6 21.1,5.6 19.4,6.5 17.7,5.6 17.7,3.6" fill="${fill}"/>`;
    default:
      return '';
  }
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} [kRatio]
 */
function sparklePath(cx, cy, r, kRatio = 0.26) {
  const k = +(r * kRatio).toFixed(2);
  const top = +(cy - r).toFixed(2);
  const bottom = +(cy + r).toFixed(2);
  const left = +(cx - r).toFixed(2);
  const right = +(cx + r).toFixed(2);
  const kx1 = +(cx - k).toFixed(2);
  const kx2 = +(cx + k).toFixed(2);
  const ky1 = +(cy - k).toFixed(2);
  const ky2 = +(cy + k).toFixed(2);
  return `M${cx} ${top}L${kx2} ${ky1}L${right} ${cy}L${kx2} ${ky2}L${cx} ${bottom}L${kx1} ${ky2}L${left} ${cy}L${kx1} ${ky1}Z`;
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {string} primary
 * @param {string} highlight
 */
function renderSparkle(cx, cy, r, primary, highlight) {
  const innerR = +(r * 0.48).toFixed(2);
  return `<path d="${sparklePath(cx, cy, r)}" fill="${primary}"/>
  <path d="${sparklePath(cx, cy, innerR)}" fill="${highlight}"/>`;
}

/** @param {MutationKind | null} mutKind */
function renderMutationSparkles(mutKind) {
  if (!mutKind) return '';
  if (mutKind === 'key') {
    return `${renderSparkle(5.2, 5.4, 2.6, SPARKLE_PALETTE.profit.primary, SPARKLE_PALETTE.profit.highlight)}
  ${renderSparkle(18.6, 17.8, 2.2, SPARKLE_PALETTE.use.primary, SPARKLE_PALETTE.use.highlight)}
  ${renderSparkle(5.0, 18.6, 1.6, '#fde68a', '#ffffff')}`;
  }
  const palette = SPARKLE_PALETTE[mutKind];
  if (!palette) return '';
  return `${renderSparkle(5.2, 5.4, 2.6, palette.primary, palette.highlight)}
  ${renderSparkle(18.6, 17.8, 2.1, palette.primary, palette.highlight)}`;
}

/**
 * @param {ItemDef} item
 * @param {IconTier} tier
 * @param {string} color
 */
function renderMotif(item, tier, color) {
  /** @type {Record<ItemRoute, string>} */
  const routeColors = ROUTE_SUB_COLOR;
  const sub = routeColors[item.route] ?? color;
  const glow = '#f8fafc';
  const isMut = tier.startsWith('mut_');

  const shapes = {
    food: {
      base: `<rect x="6" y="7" width="12" height="10" rx="2" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
             <line x1="9" y1="12" x2="15" y2="12" stroke="${sub}" stroke-width="1.5"/>`,
      mid: `<circle cx="12" cy="12" r="5.5" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="2.2" fill="${sub}"/>`,
      final: `<circle cx="12" cy="12" r="6.5" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.5"/>
              <polygon points="12,6.5 14.2,10.8 17.5,12 14.2,13.2 12,17.5 9.8,13.2 6.5,12 9.8,10.8" fill="${sub}"/>`,
      mut: `<polygon points="12,4.2 14.3,9.7 19.8,12 14.3,14.3 12,19.8 9.7,14.3 4.2,12 9.7,9.7" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="2.3" fill="${glow}"/>`,
    },
    med: {
      base: `<rect x="9" y="5.5" width="6" height="13" rx="3" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
             <line x1="9" y1="12" x2="15" y2="12" stroke="${sub}" stroke-width="1.5"/>`,
      mid: `<path d="M10.5 6h3v4.5H18v3h-4.5V18h-3v-4.5H6v-3h4.5z" fill="${color}" fill-opacity="0.25" stroke="${color}" stroke-width="1.4"/>`,
      final: `<circle cx="12" cy="12" r="6.5" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <path d="M12 7.5v9M7.5 12h9" stroke="${sub}" stroke-width="1.8"/>`,
      mut: `<polygon points="12,4.5 18.5,8.5 18.5,15.5 12,19.5 5.5,15.5 5.5,8.5" fill="${color}" fill-opacity="0.26" stroke="${color}" stroke-width="1.5"/>
            <path d="M12 8.5v7M8.5 12h7" stroke="${glow}" stroke-width="1.6"/>`,
    },
    arm: {
      base: `<polygon points="12,5.5 18,17.5 6,17.5" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
             <circle cx="12" cy="13.5" r="1.5" fill="${sub}"/>`,
      mid: `<path d="M12 5l6.5 3v4.5c0 3.5-2.8 5.8-6.5 7-3.7-1.2-6.5-3.5-6.5-7V8z" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
            <circle cx="12" cy="11.5" r="2" fill="${sub}"/>`,
      final: `<circle cx="12" cy="12" r="6" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.5"/>
              <path d="M12 4.5v3M12 16.5v3M4.5 12h3M16.5 12h3" stroke="${sub}" stroke-width="1.6"/>
              <circle cx="12" cy="12" r="2" fill="${sub}"/>`,
      mut: `<polygon points="12,4 15,9 20,12 15,15 12,20 9,15 4,12 9,9" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="2.5" fill="${color}" stroke="${glow}" stroke-width="1.2"/>`,
    },
    gad: {
      base: `<rect x="6" y="6" width="12" height="12" rx="1.5" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
             <rect x="9.5" y="9.5" width="5" height="5" fill="${sub}"/>`,
      mid: `<circle cx="12" cy="12" r="6" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="2.8" fill="none" stroke="${sub}" stroke-width="1.4"/>
            <circle cx="12" cy="12" r="1.2" fill="#ffffff"/>`,
      final: `<rect x="6" y="6" width="12" height="12" rx="2" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <path d="M9 4v2M15 4v2M9 18v2M15 18v2M4 9h2M4 15h2M18 9h2M18 15h2" stroke="${sub}" stroke-width="1.4"/>
              <circle cx="12" cy="12" r="2.2" fill="${sub}"/>`,
      mut: `<circle cx="12" cy="12" r="6.5" fill="${color}" fill-opacity="0.26" stroke="${color}" stroke-width="1.5"/>
            <polygon points="12,6.2 16.8,12 12,17.8 7.2,12" fill="${color}" fill-opacity="0.45" stroke="${glow}" stroke-width="1.2"/>`,
    },
  };

  /** @type {'base' | 'mid' | 'final' | 'mut'} */
  const shapeKey = isMut ? 'mut' : /** @type {'base' | 'mid' | 'final'} */ (tier);
  return shapes[item.genre]?.[shapeKey] ?? shapes.gad.base;
}

/** @param {ItemDef} item */
function buildSvg(item) {
  const color = genreColor[item.genre] ?? '#4de2c5';
  const tier = getTier(item);
  const mutKind = resolveMutationKind(item);
  const borderOpacity = mutKind ? '0.92' : '0.7';
  const borderWidth = mutKind ? '1.5' : '1.2';
  const sparkles = renderMutationSparkles(mutKind);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <rect x="1" y="1" width="22" height="22" rx="4" fill="#0b1424" stroke="${color}" stroke-opacity="${borderOpacity}" stroke-width="${borderWidth}"/>
  ${renderMotif(item, tier, color)}
  ${renderRouteBadge(item.route)}${sparkles ? `\n  ${sparkles}` : ''}
</svg>
`;
}

await fs.mkdir(OUT_DIR, { recursive: true });
let created = 0;
let skipped = 0;

for (const item of ITEMS) {
  const filePath = path.join(OUT_DIR, `${item.icon}.svg`);
  try {
    if (!force) {
      await fs.access(filePath);
      skipped += 1;
      continue;
    }
  } catch {
    // file does not exist
  }
  await fs.writeFile(filePath, buildSvg(item), 'utf8');
  created += 1;
}

console.log(`Placeholder icons generated: ${created}, skipped: ${skipped} (dir: ${OUT_DIR})`);
