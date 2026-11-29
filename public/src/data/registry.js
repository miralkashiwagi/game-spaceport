/**
 * マスターデータのレジストリ（高速ルックアップ＆整合性保証）。
 * すべての参照はこのレジストリ経由で行い、データの追加・変更に強い構成にする。
 */
import { GENRES } from './genres.js';
import { ITEMS } from './items.js';
import { FACILITIES } from './facilities.js';
import { NEWS_EVENTS } from './news.js';
import { UI_CONFIG } from '../config/balance.js';

export const genreMap = new Map(GENRES.map((g) => [g.id, g]));
export const itemMap = new Map(ITEMS.map((item) => [item.id, item]));
export const legacyItemMap = new Map(
  ITEMS.filter((item) => item.legacyId !== null).map((item) => [item.legacyId, item])
);
export const facilityMap = new Map(FACILITIES.map((f) => [f.id, f]));
export const newsMap = new Map(NEWS_EVENTS.map((n) => [n.id, n]));
export const legacyNewsMap = new Map(
  NEWS_EVENTS.filter((n) => n.legacyIndex !== undefined).map((n) => [n.legacyIndex, n])
);

export function getGenre(genreId) {
  return genreMap.get(genreId) ?? null;
}

export function getItem(itemId) {
  return itemMap.get(itemId) ?? null;
}

export function getFacility(facilityId) {
  return facilityMap.get(facilityId) ?? null;
}

export function getNews(newsId) {
  return newsMap.get(newsId) ?? NEWS_EVENTS[0];
}

export function getItemIconUrl(itemOrId) {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return '';
  if (item.icon.includes('/') || item.icon.includes('.')) {
    return item.icon;
  }
  return `${UI_CONFIG.itemIconBasePath}/${item.icon}.${UI_CONFIG.itemIconExt}`;
}

/**
 * マスターデータの整合性検証（テストや開発時チェック用）。
 * 問題があればエラー文字列配列を返す。
 */
export function validateMasterData() {
  const errors = [];

  for (const item of ITEMS) {
    if (!genreMap.has(item.genre)) {
      errors.push(`Item "${item.id}" references unknown genre "${item.genre}"`);
    }
    if (item.rebuild) {
      if (!itemMap.has(item.rebuild.to)) {
        errors.push(`Item "${item.id}" rebuild target "${item.rebuild.to}" does not exist`);
      }
      if (item.rebuild.mutation && !itemMap.has(item.rebuild.mutation.itemId)) {
        errors.push(
          `Item "${item.id}" mutation target "${item.rebuild.mutation.itemId}" does not exist`
        );
      }
    }
  }

  for (const news of NEWS_EVENTS) {
    for (const key of [
      ...Object.keys(news.priceMultipliers),
      ...Object.keys(news.turnoverMultipliers),
      ...Object.keys(news.mutationBonus),
    ]) {
      if (!genreMap.has(key)) {
        errors.push(`News "${news.id}" references unknown genre "${key}"`);
      }
    }
  }

  return errors;
}

export { GENRES, ITEMS, FACILITIES, NEWS_EVENTS };
