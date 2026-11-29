/**
 * 再利用可能なUIパーツ生成関数群。
 */
import { UI_CONFIG } from '../config/balance.js';
import { getGenre, getItem, getItemIconUrl } from '../data/registry.js';
import { escapeHtml } from './format.js';

export function renderGauge(value, max, color, text, fillId = '') {
  const ratio = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const idAttr = fillId ? ` id="${escapeHtml(fillId)}"` : '';
  return `<div class="gauge">
    <i${idAttr} class="gauge-fill" style="width:${ratio}%;background:linear-gradient(90deg,${color}66,${color}aa)"></i>
    <b class="gauge-text">${escapeHtml(text)}</b>
  </div>`;
}

export function renderGenreBadge(genreId) {
  const genre = getGenre(genreId);
  if (!genre) return '';
  return `<span class="badge" style="--c:${genre.color}">${escapeHtml(genre.name)}</span>`;
}

export function renderItemLabel(itemId, { small = false } = {}) {
  const item = getItem(itemId);
  if (!item) return '';
  const iconUrl = getItemIconUrl(item);
  const size = small ? 18 : UI_CONFIG.itemIconSize;
  const iconClass = small ? 'item-icon item-icon--sm' : 'item-icon';
  return `<span class="item-label">
    <img class="${iconClass}" src="${escapeHtml(iconUrl)}" width="${size}" height="${size}" alt="" decoding="async">
    <span class="item-name">${escapeHtml(item.name)}</span>
  </span>`;
}

export function renderSection(sectionKey, title, bodyHtml, closedSections) {
  const openAttr = closedSections[sectionKey] ? '' : ' open';
  return `<details class="sec" id="sec-${escapeHtml(sectionKey)}" data-sec="${escapeHtml(sectionKey)}"${openAttr}>
    <summary class="sec-hd">
      <span class="sec-title">${escapeHtml(title)}</span>
      <span class="sec-caret" aria-hidden="true">▼</span>
    </summary>
    <div class="sec-body">${bodyHtml}</div>
  </details>`;
}
