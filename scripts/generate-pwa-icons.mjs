/**
 * スターポート・リビルダー PWA用アプリアイコン一式生成スクリプト
 *
 * 生成物 (public/assets/icons/):
 * - app-icon.svg            (512x512 通常用 / favicon)
 * - icon-192.png            (192x192 PNG)
 * - icon-512.png            (512x512 PNG)
 * - icon-512-maskable.png   (512x512 PNG, 中央80%安全領域=半径204px以内)
 * - apple-touch-icon.png    (180x180 PNG, 透過なし背景 #060a10)
 *
 * 実行: node scripts/generate-pwa-icons.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/assets/icons');

// src/styles/tokens.css 準拠のカラートークン
const COLORS = {
  bg: '#060a10',
  surface: '#0c131f',
  surfaceElevated: '#111d33',
  line: '#1c2b42',
  lineStrong: '#2b4266',
  accent: '#4de2c5',
  warn: '#f5c542',
};

/**
 * @param {string} hex
 * @returns {RgbTuple}
 */
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

const RGB = Object.fromEntries(
  Object.entries(COLORS).map(([k, v]) => [k, hexToRgb(v)]),
);

/** @typedef {'any' | 'maskable' | 'apple'} IconVariant */
/** @typedef {[number, number, number]} RgbTuple */
/** @typedef {[number, number, number, number]} RgbaTuple */
/** @typedef {ReturnType<typeof getSpec>} IconSpec */

const CX = 256;
const CY = 256;

// 幾何パラメータ（512x512基準空間）
/** @param {IconVariant} variant */
function getSpec(variant) {
  const isMaskable = variant === 'maskable';
  const isApple = variant === 'apple';
  // maskable: 全要素を半径204px以内（中央80%安全領域）に収める
  // apple: iOSの角丸クリップを考慮しつつ透過なし全面背景に大きく美しく配置
  const scale = isMaskable ? 0.78 : isApple ? 0.86 : 1.0;

  return {
    variant,
    isMaskable,
    isApple,
    scale,
    hexOuterR: 146 * scale,
    hexStroke: (isMaskable ? 12 : 14) * (isApple ? 1.05 : 1),
    hexInnerR: 118 * scale,
    hexInnerStroke: 4 * scale,
    orbitR: 88 * scale,
    orbitStroke: 5 * scale,
    starOuterR: 74 * scale,
    starWaistR: 25 * scale,
    coreSocketR: 24 * scale,
    coreRingR: 15.5 * scale,
    coreRingStroke: 6.5 * scale,
    corePipR: 4.2 * scale,
    bracketOffset: 168 * scale, // maskable時 131px -> 対角185px < 204px
    bracketLen: 40 * scale,
    bracketThick: 7 * scale,
    tickInnerR: 176 * scale,
    tickOuterR: 194 * scale,
    tickThick: 5 * scale,
    goldBeaconAngle: (-42 * Math.PI) / 180,
    goldBeaconHaloR: 17 * scale,
    goldBeaconR: 11.5 * scale,
    cyanBeaconAngle: (138 * Math.PI) / 180,
    cyanBeaconHaloR: 13 * scale,
    cyanBeaconR: 8 * scale,
  };
}

/** @param {number} n */
function fmt(n) {
  return Number(n.toFixed(2)).toString();
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 */
function hexPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 6; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    pts.push(`${fmt(cx + r * Math.cos(a))},${fmt(cy + r * Math.sin(a))}`);
  }
  return pts.join(' ');
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} outerR
 * @param {number} waistR
 */
function star4Points(cx, cy, outerR, waistR) {
  const w = waistR / Math.SQRT2;
  const pts = [
    [cx, cy - outerR],
    [cx + w, cy - w],
    [cx + outerR, cy],
    [cx + w, cy + w],
    [cx, cy + outerR],
    [cx - w, cy + w],
    [cx - outerR, cy],
    [cx - w, cy - w],
  ];
  return pts.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ');
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} startDeg
 * @param {number} endDeg
 */
function arcPath(cx, cy, r, startDeg, endDeg) {
  const s = (startDeg * Math.PI) / 180;
  const e = (endDeg * Math.PI) / 180;
  const x1 = cx + r * Math.cos(s);
  const y1 = cy + r * Math.sin(s);
  const x2 = cx + r * Math.cos(e);
  const y2 = cy + r * Math.sin(e);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${fmt(x1)} ${fmt(y1)} A ${fmt(r)} ${fmt(r)} 0 ${largeArc} 1 ${fmt(x2)} ${fmt(y2)}`;
}

/** @param {IconVariant} variant */
function buildSvg(variant) {
  const s = getSpec(variant);
  const bgLayer = s.isMaskable
    ? `<rect x="0" y="0" width="512" height="512" fill="${COLORS.bg}"/>
  <circle cx="256" cy="256" r="196" fill="${COLORS.surface}" stroke="${COLORS.line}" stroke-width="4"/>`
    : `<rect x="16" y="16" width="480" height="480" rx="104" fill="${COLORS.bg}"/>
  <rect x="30" y="30" width="452" height="452" rx="90" fill="${COLORS.surface}" stroke="${COLORS.line}" stroke-width="4"/>`;

  const glowR = s.isMaskable ? 175 : 210;

  const bo = s.bracketOffset;
  const bl = s.bracketLen;
  const bt = s.bracketThick;
  const bracketRects = [
    // 左上
    [CX - bo, CY - bo, bl, bt],
    [CX - bo, CY - bo, bt, bl],
    // 右上
    [CX + bo - bl, CY - bo, bl, bt],
    [CX + bo - bt, CY - bo, bt, bl],
    // 左下
    [CX - bo, CY + bo - bt, bl, bt],
    [CX - bo, CY + bo - bl, bt, bl],
    // 右下
    [CX + bo - bl, CY + bo - bt, bl, bt],
    [CX + bo - bt, CY + bo - bl, bt, bl],
  ]
    .map(
      ([x, y, w, h]) =>
        `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(bt * 0.25)}" fill="${COLORS.lineStrong}"/>`,
    )
    .join('\n  ');

  const ticks = [
    [CX - s.tickThick / 2, CY - s.tickOuterR, s.tickThick, s.tickOuterR - s.tickInnerR],
    [CX - s.tickThick / 2, CY + s.tickInnerR, s.tickThick, s.tickOuterR - s.tickInnerR],
    [CX - s.tickOuterR, CY - s.tickThick / 2, s.tickOuterR - s.tickInnerR, s.tickThick],
    [CX + s.tickInnerR, CY - s.tickThick / 2, s.tickOuterR - s.tickInnerR, s.tickThick],
  ]
    .map(
      ([x, y, w, h]) =>
        `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(s.tickThick * 0.25)}" fill="${COLORS.lineStrong}"/>`,
    )
    .join('\n  ');

  const gbx = CX + s.orbitR * Math.cos(s.goldBeaconAngle);
  const gby = CY + s.orbitR * Math.sin(s.goldBeaconAngle);
  const cbx = CX + s.orbitR * Math.cos(s.cyanBeaconAngle);
  const cby = CY + s.orbitR * Math.sin(s.cyanBeaconAngle);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none">
  <defs>
    <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${COLORS.accent}" stop-opacity="0.22"/>
      <stop offset="55%" stop-color="${COLORS.accent}" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="${COLORS.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  ${bgLayer}
  <circle cx="256" cy="256" r="${fmt(glowR)}" fill="url(#coreGlow)"/>

  <!-- コーナー計器ブラケット & 方位ティック -->
  ${bracketRects}
  ${ticks}

  <!-- 宇宙港ドッキング六角形フレーム -->
  <polygon points="${hexPoints(CX, CY, s.hexOuterR)}" fill="${COLORS.surfaceElevated}" stroke="${COLORS.accent}" stroke-width="${fmt(s.hexStroke)}" stroke-linejoin="round"/>
  <polygon points="${hexPoints(CX, CY, s.hexInnerR)}" fill="none" stroke="${COLORS.lineStrong}" stroke-width="${fmt(s.hexInnerStroke)}" stroke-linejoin="round"/>

  <!-- 軌道リング & ハイライトアーク -->
  <circle cx="256" cy="256" r="${fmt(s.orbitR)}" stroke="${COLORS.lineStrong}" stroke-width="${fmt(s.orbitStroke)}"/>
  <path d="${arcPath(CX, CY, s.orbitR, -82, -16)}" stroke="${COLORS.accent}" stroke-width="${fmt(s.orbitStroke)}" stroke-linecap="round"/>
  <path d="${arcPath(CX, CY, s.orbitR, 98, 164)}" stroke="${COLORS.accent}" stroke-width="${fmt(s.orbitStroke)}" stroke-linecap="round"/>

  <!-- 軌道ビーコンノード -->
  <circle cx="${fmt(gbx)}" cy="${fmt(gby)}" r="${fmt(s.goldBeaconHaloR)}" fill="${COLORS.bg}"/>
  <circle cx="${fmt(gbx)}" cy="${fmt(gby)}" r="${fmt(s.goldBeaconR)}" fill="${COLORS.warn}"/>
  <circle cx="${fmt(cbx)}" cy="${fmt(cby)}" r="${fmt(s.cyanBeaconHaloR)}" fill="${COLORS.bg}"/>
  <circle cx="${fmt(cbx)}" cy="${fmt(cby)}" r="${fmt(s.cyanBeaconR)}" fill="${COLORS.accent}"/>

  <!-- 中央スターポート・ビーコン星 & リビルドコア -->
  <polygon points="${star4Points(CX, CY, s.starOuterR, s.starWaistR)}" fill="${COLORS.accent}"/>
  <circle cx="256" cy="256" r="${fmt(s.coreSocketR)}" fill="${COLORS.bg}"/>
  <circle cx="256" cy="256" r="${fmt(s.coreRingR)}" fill="${COLORS.surfaceElevated}" stroke="${COLORS.warn}" stroke-width="${fmt(s.coreRingStroke)}"/>
  <circle cx="256" cy="256" r="${fmt(s.corePipR)}" fill="${COLORS.warn}"/>
</svg>
`;
}

// ---------- SDF ベースのアンチエイリアス PNG ラスタライザ ----------

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * @param {number} px
 * @param {number} py
 * @param {number} cx
 * @param {number} cy
 * @param {number} hw
 * @param {number} hh
 * @param {number} r
 */
function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Pointy-top regular hexagon SDF (R = circumradius)
const HEX_KX = -0.8660254037844386;
const HEX_KY = 0.5;
const HEX_KZ = 0.5773502691896257;
/**
 * @param {number} px
 * @param {number} py
 * @param {number} cx
 * @param {number} cy
 * @param {number} R
 */
function sdHexagonPointy(px, py, cx, cy, R) {
  const inradius = R * 0.8660254037844386;
  let x = Math.abs(py - cy);
  let y = Math.abs(px - cx);
  const dot = HEX_KX * x + HEX_KY * y;
  if (dot < 0) {
    x -= 2 * dot * HEX_KX;
    y -= 2 * dot * HEX_KY;
  }
  x -= clamp(x, -HEX_KZ * inradius, HEX_KZ * inradius);
  y -= inradius;
  return Math.hypot(x, y) * Math.sign(y);
}

/**
 * @param {number} px
 * @param {number} py
 * @param {number} cx
 * @param {number} cy
 * @param {number} outerR
 * @param {number} waistR
 */
function sdStar4(px, py, cx, cy, outerR, waistR) {
  let ax = Math.abs(px - cx);
  let ay = Math.abs(py - cy);
  if (ay > ax) {
    const tmp = ax;
    ax = ay;
    ay = tmp;
  }
  const w = waistR / Math.SQRT2;
  const ex = w - outerR;
  const ey = w;
  const t = clamp(((ax - outerR) * ex + ay * ey) / (ex * ex + ey * ey), 0, 1);
  const dx = ax - (outerR + t * ex);
  const dy = ay - t * ey;
  const dist = Math.hypot(dx, dy);
  const inside = ex * ay - ey * (ax - outerR) >= 0;
  return inside ? -dist : dist;
}

/**
 * @param {number} px
 * @param {number} py
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} startDeg
 * @param {number} endDeg
 */
function sdArc(px, py, cx, cy, r, startDeg, endDeg) {
  const dx = px - cx;
  const dy = py - cy;
  const s = (startDeg * Math.PI) / 180;
  const e = (endDeg * Math.PI) / 180;
  let angle = Math.atan2(dy, dx);
  // Normalize angle relative to mid-angle
  const mid = (s + e) / 2;
  while (angle - mid > Math.PI) angle -= 2 * Math.PI;
  while (angle - mid < -Math.PI) angle += 2 * Math.PI;
  if (angle >= s && angle <= e) {
    return Math.abs(Math.hypot(dx, dy) - r);
  }
  const x1 = cx + r * Math.cos(s);
  const y1 = cy + r * Math.sin(s);
  const x2 = cx + r * Math.cos(e);
  const y2 = cy + r * Math.sin(e);
  return Math.min(Math.hypot(px - x1, py - y1), Math.hypot(px - x2, py - y2));
}

/**
 * @param {number} dstR
 * @param {number} dstG
 * @param {number} dstB
 * @param {number} dstA
 * @param {RgbTuple} srcRgb
 * @param {number} srcA
 * @returns {RgbaTuple}
 */
function blendOver(dstR, dstG, dstB, dstA, srcRgb, srcA) {
  if (srcA <= 0) return [dstR, dstG, dstB, dstA];
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 1e-6) return [0, 0, 0, 0];
  const outR = (srcRgb[0] * srcA + dstR * dstA * (1 - srcA)) / outA;
  const outG = (srcRgb[1] * srcA + dstG * dstA * (1 - srcA)) / outA;
  const outB = (srcRgb[2] * srcA + dstB * dstA * (1 - srcA)) / outA;
  return [outR, outG, outB, outA];
}

/**
 * @param {number} d
 * @param {number} aaWidth
 */
function cov(d, aaWidth) {
  return clamp(0.5 - d / aaWidth, 0, 1);
}

/**
 * @param {number} px
 * @param {number} py
 * @param {IconSpec} s
 * @param {number} aaWidth
 * @returns {RgbaTuple}
 */
function renderSample(px, py, s, aaWidth) {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;

  if (s.isMaskable || s.isApple) {
    // 透過なし全面 #060a10 背景
    [r, g, b] = RGB.bg;
    a = 1;

    if (s.isMaskable) {
      const dPlate = sdRoundedBox(px, py, CX, CY, 196, 196, 196);
      const cPlate = cov(dPlate, aaWidth);
      if (cPlate > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.surface, cPlate);
      const dPlateRing = Math.abs(dPlate) - 2;
      const cRing = cov(dPlateRing, aaWidth);
      if (cRing > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.line, cRing);
    } else {
      // apple-touch-icon: 内側角丸計器盤プレート（透過なし）
      const dPlate = sdRoundedBox(px, py, CX, CY, 224, 224, 88);
      const cPlate = cov(dPlate, aaWidth);
      if (cPlate > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.surface, cPlate);
      const dBorder = Math.abs(dPlate) - 2;
      const cBorder = cov(dBorder, aaWidth);
      if (cBorder > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.line, cBorder);
    }
  } else {
    // 通常用アイコン: 角丸パネル外枠
    const dOuter = sdRoundedBox(px, py, CX, CY, 240, 240, 104);
    const cOuter = cov(dOuter, aaWidth);
    if (cOuter > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.bg, cOuter);

    const dPlate = sdRoundedBox(px, py, CX, CY, 226, 226, 90);
    const cPlate = cov(dPlate, aaWidth);
    if (cPlate > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.surface, cPlate);

    const dBorder = Math.abs(dPlate) - 2;
    const cBorder = cov(dBorder, aaWidth);
    if (cBorder > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.line, cBorder);
  }

  // 中央ラジアルグロー
  const glowR = s.isMaskable ? 175 : 210;
  const distCenter = Math.hypot(px - CX, py - CY);
  if (distCenter < glowR && a > 0) {
    const t = distCenter / glowR;
    const glowAlpha =
      t < 0.55 ? 0.22 * (1 - t / 0.55) + 0.06 * (t / 0.55) : 0.06 * (1 - (t - 0.55) / 0.45);
    [r, g, b, a] = blendOver(r, g, b, a, RGB.accent, glowAlpha * a);
  }

  // コーナー計器ブラケット & 方位ティック
  const bo = s.bracketOffset;
  const bl = s.bracketLen;
  const bt = s.bracketThick;
  const brR = bt * 0.25;
  const bracketBoxes = [
    [CX - bo, CY - bo, bl, bt],
    [CX - bo, CY - bo, bt, bl],
    [CX + bo - bl, CY - bo, bl, bt],
    [CX + bo - bt, CY - bo, bt, bl],
    [CX - bo, CY + bo - bt, bl, bt],
    [CX - bo, CY + bo - bl, bt, bl],
    [CX + bo - bl, CY + bo - bt, bl, bt],
    [CX + bo - bt, CY + bo - bl, bt, bl],
  ];
  let dBrackets = Infinity;
  for (const [bx, by, bw, bh] of bracketBoxes) {
    dBrackets = Math.min(dBrackets, sdRoundedBox(px, py, bx + bw / 2, by + bh / 2, bw / 2, bh / 2, brR));
  }
  const tr = s.tickThick * 0.25;
  const tickBoxes = [
    [CX - s.tickThick / 2, CY - s.tickOuterR, s.tickThick, s.tickOuterR - s.tickInnerR],
    [CX - s.tickThick / 2, CY + s.tickInnerR, s.tickThick, s.tickOuterR - s.tickInnerR],
    [CX - s.tickOuterR, CY - s.tickThick / 2, s.tickOuterR - s.tickInnerR, s.tickThick],
    [CX + s.tickInnerR, CY - s.tickThick / 2, s.tickOuterR - s.tickInnerR, s.tickThick],
  ];
  for (const [tx, ty, tw, th] of tickBoxes) {
    dBrackets = Math.min(dBrackets, sdRoundedBox(px, py, tx + tw / 2, ty + th / 2, tw / 2, th / 2, tr));
  }
  const cBrackets = cov(dBrackets, aaWidth);
  if (cBrackets > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.lineStrong, cBrackets);

  // 六角形本体
  const dHex = sdHexagonPointy(px, py, CX, CY, s.hexOuterR);
  const cHexFill = cov(dHex, aaWidth);
  if (cHexFill > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.surfaceElevated, cHexFill);

  const dHexInner = Math.abs(sdHexagonPointy(px, py, CX, CY, s.hexInnerR)) - s.hexInnerStroke / 2;
  const cHexInner = cov(dHexInner, aaWidth);
  if (cHexInner > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.lineStrong, cHexInner);

  const dHexStroke = Math.abs(dHex) - s.hexStroke / 2;
  const cHexStroke = cov(dHexStroke, aaWidth);
  if (cHexStroke > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.accent, cHexStroke);

  // 軌道リング & ハイライトアーク
  const dOrbit = Math.abs(distCenter - s.orbitR) - s.orbitStroke / 2;
  const cOrbit = cov(dOrbit, aaWidth);
  if (cOrbit > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.lineStrong, cOrbit);

  const dArc1 = sdArc(px, py, CX, CY, s.orbitR, -82, -16) - s.orbitStroke / 2;
  const dArc2 = sdArc(px, py, CX, CY, s.orbitR, 98, 164) - s.orbitStroke / 2;
  const cArc = cov(Math.min(dArc1, dArc2), aaWidth);
  if (cArc > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.accent, cArc);

  // 軌道ビーコンノード
  const gbx = CX + s.orbitR * Math.cos(s.goldBeaconAngle);
  const gby = CY + s.orbitR * Math.sin(s.goldBeaconAngle);
  const dGoldHalo = Math.hypot(px - gbx, py - gby) - s.goldBeaconHaloR;
  const cGoldHalo = cov(dGoldHalo, aaWidth);
  if (cGoldHalo > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.bg, cGoldHalo);
  const dGold = Math.hypot(px - gbx, py - gby) - s.goldBeaconR;
  const cGold = cov(dGold, aaWidth);
  if (cGold > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.warn, cGold);

  const cbx = CX + s.orbitR * Math.cos(s.cyanBeaconAngle);
  const cby = CY + s.orbitR * Math.sin(s.cyanBeaconAngle);
  const dCyanHalo = Math.hypot(px - cbx, py - cby) - s.cyanBeaconHaloR;
  const cCyanHalo = cov(dCyanHalo, aaWidth);
  if (cCyanHalo > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.bg, cCyanHalo);
  const dCyan = Math.hypot(px - cbx, py - cby) - s.cyanBeaconR;
  const cCyan = cov(dCyan, aaWidth);
  if (cCyan > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.accent, cCyan);

  // 中央4点スター & リビルドコア
  const dStar = sdStar4(px, py, CX, CY, s.starOuterR, s.starWaistR);
  const cStar = cov(dStar, aaWidth);
  if (cStar > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.accent, cStar);

  const dSocket = distCenter - s.coreSocketR;
  const cSocket = cov(dSocket, aaWidth);
  if (cSocket > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.bg, cSocket);

  const dCoreFill = distCenter - s.coreRingR;
  const cCoreFill = cov(dCoreFill, aaWidth);
  if (cCoreFill > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.surfaceElevated, cCoreFill);

  const dCoreRing = Math.abs(distCenter - s.coreRingR) - s.coreRingStroke / 2;
  const cCoreRing = cov(dCoreRing, aaWidth);
  if (cCoreRing > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.warn, cCoreRing);

  const dCorePip = distCenter - s.corePipR;
  const cCorePip = cov(dCorePip, aaWidth);
  if (cCorePip > 0) [r, g, b, a] = blendOver(r, g, b, a, RGB.warn, cCorePip);

  return [r, g, b, a];
}

// CRC32 テーブル
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

/** @param {Uint8Array} buf */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @param {string} type
 * @param {Buffer} data
 */
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * @param {number} width
 * @param {number} height
 * @param {Uint8ClampedArray} rgba
 * @param {boolean} [opaque]
 */
function encodePng(width, height, rgba, opaque = false) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = opaque ? 2 : 6; // 2 = RGB (透過なし), 6 = RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const channels = opaque ? 3 : 4;
  const stride = 1 + width * channels;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (y * width + x) * 4;
      const dstIdx = rowStart + 1 + x * channels;
      raw[dstIdx] = rgba[srcIdx];
      raw[dstIdx + 1] = rgba[srcIdx + 1];
      raw[dstIdx + 2] = rgba[srcIdx + 2];
      if (!opaque) {
        raw[dstIdx + 3] = rgba[srcIdx + 3];
      }
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * @param {number} size
 * @param {IconVariant} variant
 * @param {boolean} [opaque]
 */
function rasterizePng(size, variant, opaque = false) {
  const spec = getSpec(variant);
  const rgba = new Uint8ClampedArray(size * size * 4);
  const ss = 4; // 4x4 スーパーサンプリング + SDFアンチエイリアス
  const invSs = 1 / ss;
  const scaleFactor = 512 / size;
  const aaWidth = scaleFactor * 1.1;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < ss; sy += 1) {
        const py = (y + (sy + 0.5) * invSs) * scaleFactor;
        for (let sx = 0; sx < ss; sx += 1) {
          const px = (x + (sx + 0.5) * invSs) * scaleFactor;
          const [sr, sg, sb, sa] = renderSample(px, py, spec, aaWidth);
          accR += sr * sa;
          accG += sg * sa;
          accB += sb * sa;
          accA += sa;
        }
      }

      const samples = ss * ss;
      const avgA = accA / samples;
      const idx = (y * size + x) * 4;
      if (opaque) {
        rgba[idx] = Math.round(clamp(accR / samples, 0, 255));
        rgba[idx + 1] = Math.round(clamp(accG / samples, 0, 255));
        rgba[idx + 2] = Math.round(clamp(accB / samples, 0, 255));
        rgba[idx + 3] = 255;
      } else if (avgA > 1e-6) {
        rgba[idx] = Math.round(clamp(accR / accA, 0, 255));
        rgba[idx + 1] = Math.round(clamp(accG / accA, 0, 255));
        rgba[idx + 2] = Math.round(clamp(accB / accA, 0, 255));
        rgba[idx + 3] = Math.round(clamp(avgA * 255, 0, 255));
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return encodePng(size, size, rgba, opaque);
}

await fs.mkdir(OUT_DIR, { recursive: true });

await Promise.all([
  fs.writeFile(path.join(OUT_DIR, 'app-icon.svg'), buildSvg('any'), 'utf8'),
  fs.writeFile(path.join(OUT_DIR, 'icon-192.png'), rasterizePng(192, 'any', false)),
  fs.writeFile(path.join(OUT_DIR, 'icon-512.png'), rasterizePng(512, 'any', false)),
  fs.writeFile(path.join(OUT_DIR, 'icon-512-maskable.png'), rasterizePng(512, 'maskable', false)),
  fs.writeFile(path.join(OUT_DIR, 'apple-touch-icon.png'), rasterizePng(180, 'apple', true)),
]);

console.log(`PWA icons generated in ${OUT_DIR}`);
