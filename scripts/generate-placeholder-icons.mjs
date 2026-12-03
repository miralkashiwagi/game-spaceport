/**
 * 仮アイテムアイコン（24x24px シンプル幾何学SVG）生成スクリプト。
 * 既存ファイルはデフォルトで上書きしない（--force で上書き）。
 * 後からアイテムを追加した際の仮画像生成にも利用できる。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENRES, ITEMS } from '../src/data/registry.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/assets/icons/items');
const force = process.argv.includes('--force');

const genreColor = Object.fromEntries(GENRES.map((g) => [g.id, g.color]));

function getTier(item) {
  if (item.isMutation) return 'mut';
  if (/_base\d*$/.test(item.id) || /_by\d+$/.test(item.id)) return 'base';
  if (item.id.endsWith('_mid') || item.id.endsWith('_step1')) return 'step1';
  if (item.id.endsWith('_step2')) return 'step2';
  return 'final';
}

function renderMotif(genre, route, tier, color) {
  const accent = tier === 'mut' ? '#ff5ccf' : color;
  const sub = route === 'r2' ? '#f5c542' : route === 'special' ? '#4de2c5' : color;

  const shapes = {
    food: {
      base: `<rect x="6" y="7" width="12" height="10" rx="2" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
             <line x1="9" y1="12" x2="15" y2="12" stroke="${sub}" stroke-width="1.5"/>`,
      step1: `<circle cx="12" cy="12" r="5.5" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
              <circle cx="12" cy="12" r="2" fill="${sub}"/>`,
      step2: `<polygon points="12,5 18,12 12,19 6,12" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <circle cx="12" cy="12" r="2.2" fill="${sub}"/>`,
      final: `<circle cx="12" cy="12" r="6.5" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.5"/>
              <polygon points="12,6.5 14.5,11 17.5,12 14.5,13 12,17.5 9.5,13 6.5,12 9.5,11" fill="${sub}"/>`,
      mut: `<polygon points="12,4.5 14.2,9.8 19.5,12 14.2,14.2 12,19.5 9.8,14.2 4.5,12 9.8,9.8" fill="${accent}" fill-opacity="0.3" stroke="${accent}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="2.2" fill="#fff"/>`,
    },
    med: {
      base: `<rect x="9" y="5.5" width="6" height="13" rx="3" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
             <line x1="9" y1="12" x2="15" y2="12" stroke="${sub}" stroke-width="1.5"/>`,
      step1: `<path d="M10.5 6h3v4.5H18v3h-4.5V18h-3v-4.5H6v-3h4.5z" fill="${color}" fill-opacity="0.25" stroke="${color}" stroke-width="1.4"/>`,
      step2: `<polygon points="12,5 18,8.5 18,15.5 12,19 6,15.5 6,8.5" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <path d="M12 8.5v7M8.5 12h7" stroke="${sub}" stroke-width="1.6"/>`,
      final: `<circle cx="12" cy="12" r="6.5" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <path d="M12 7.5v9M7.5 12h9" stroke="${sub}" stroke-width="1.8"/>`,
      mut: `<polygon points="12,4.5 18.5,8.5 18.5,15.5 12,19.5 5.5,15.5 5.5,8.5" fill="${accent}" fill-opacity="0.25" stroke="${accent}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="3" fill="${color}" stroke="#fff" stroke-width="1.2"/>`,
    },
    arm: {
      base: `<polygon points="12,5.5 18,17.5 6,17.5" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
             <circle cx="12" cy="13.5" r="1.5" fill="${sub}"/>`,
      step1: `<polygon points="12,4.5 17.5,12 12,19.5 6.5,12" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="1.5"/>
              <line x1="12" y1="7" x2="12" y2="17" stroke="${sub}" stroke-width="1.4"/>`,
      step2: `<path d="M12 5l6.5 3v4.5c0 3.5-2.8 5.8-6.5 7-3.7-1.2-6.5-3.5-6.5-7V8z" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.5"/>
              <circle cx="12" cy="11.5" r="2" fill="${sub}"/>`,
      final: `<circle cx="12" cy="12" r="6" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="1.5"/>
              <path d="M12 4.5v3M12 16.5v3M4.5 12h3M16.5 12h3" stroke="${sub}" stroke-width="1.6"/>
              <circle cx="12" cy="12" r="2" fill="${sub}"/>`,
      mut: `<polygon points="12,4 15,9 20,12 15,15 12,20 9,15 4,12 9,9" fill="${accent}" fill-opacity="0.26" stroke="${accent}" stroke-width="1.5"/>
            <circle cx="12" cy="12" r="2.5" fill="${color}" stroke="#fff" stroke-width="1.1"/>`,
    },
    gad: {
      base: `<rect x="6" y="6" width="12" height="12" rx="1.5" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
             <rect x="9.5" y="9.5" width="5" height="5" fill="${sub}"/>`,
      step1: `<rect x="5.5" y="7" width="13" height="10" rx="2" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <circle cx="9.5" cy="12" r="1.5" fill="${sub}"/><circle cx="14.5" cy="12" r="1.5" fill="${sub}"/>`,
      step2: `<circle cx="12" cy="12" r="6.5" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="1.5"/>
              <circle cx="12" cy="12" r="3" fill="none" stroke="${sub}" stroke-width="1.4"/>
              <circle cx="12" cy="12" r="1.2" fill="#fff"/>`,
      final: `<rect x="6" y="6" width="12" height="12" rx="2" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.5"/>
              <path d="M9 4v2M15 4v2M9 18v2M15 18v2M4 9h2M4 15h2M18 9h2M18 15h2" stroke="${sub}" stroke-width="1.4"/>
              <circle cx="12" cy="12" r="2.2" fill="${sub}"/>`,
      mut: `<circle cx="12" cy="12" r="6.5" fill="${accent}" fill-opacity="0.24" stroke="${accent}" stroke-width="1.5"/>
            <polygon points="12,6 17,12 12,18 7,12" fill="${color}" fill-opacity="0.5" stroke="#fff" stroke-width="1.1"/>`,
    },
  };

  return shapes[genre]?.[tier] ?? shapes.gad.base;
}

function buildSvg(item) {
  const color = genreColor[item.genre] ?? '#4de2c5';
  const tier = getTier(item);
  const borderColor = tier === 'mut' ? '#ff5ccf' : color;
  const routeBadge =
    item.route === 'r2'
      ? `<circle cx="19.5" cy="4.5" r="2" fill="#f5c542"/>`
      : item.route === 'special'
        ? `<rect x="17.8" y="2.8" width="3.4" height="3.4" rx="0.6" fill="#4de2c5"/>`
        : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <rect x="1" y="1" width="22" height="22" rx="4" fill="#0b1424" stroke="${borderColor}" stroke-opacity="0.7" stroke-width="1.2"/>
  ${renderMotif(item.genre, item.route, tier, color)}
  ${routeBadge}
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
