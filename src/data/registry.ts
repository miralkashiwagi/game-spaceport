/**
 * マスターデータのレジストリ（高速ルックアップ＆整合性保証）。
 * すべての参照はこのレジストリ経由で行い、データの追加・変更に強い構成にする。
 */
import { UI_CONFIG } from '../config/balance.ts';
import type { FacilityDef, FacilityId, GenreDef, GenreId, ItemDef, NewsEventDef } from '../types.ts';
import { FACILITIES } from './facilities.ts';
import { GENRES } from './genres.ts';
import { ITEMS } from './items.ts';
import { NEWS_EVENTS } from './news.ts';

export const genreMap = new Map<GenreId, GenreDef>(GENRES.map((g) => [g.id, g]));
export const itemMap = new Map<string, ItemDef>(ITEMS.map((item) => [item.id, item]));
export const legacyItemMap = new Map<number, ItemDef>(
  ITEMS.filter((item): item is ItemDef & { legacyId: number } => item.legacyId !== null).map(
    (item) => [item.legacyId, item]
  )
);
export const facilityMap = new Map<FacilityId, FacilityDef>(FACILITIES.map((f) => [f.id, f]));
export const newsMap = new Map<string, NewsEventDef>(NEWS_EVENTS.map((n) => [n.id, n]));
export const legacyNewsMap = new Map<number, NewsEventDef>(
  NEWS_EVENTS.filter(
    (n): n is NewsEventDef & { legacyIndex: number } => n.legacyIndex !== undefined
  ).map((n) => [n.legacyIndex, n])
);

export function getGenre(genreId: GenreId): GenreDef | null {
  return genreMap.get(genreId) ?? null;
}

export function getItem(itemId: string): ItemDef | null {
  return itemMap.get(itemId) ?? null;
}

export function getFacility(facilityId: FacilityId): FacilityDef | null {
  return facilityMap.get(facilityId) ?? null;
}

export function getNews(newsId: string): NewsEventDef {
  return newsMap.get(newsId) ?? NEWS_EVENTS[0];
}

export function getItemIconUrl(itemOrId: ItemDef | string): string {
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
export function validateMasterData(): string[] {
  const errors: string[] = [];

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
      ...Object.keys(news.buyPriceMultipliers ?? {}),
    ]) {
      if (!genreMap.has(key as GenreId)) {
        errors.push(`News "${news.id}" references unknown genre "${key}"`);
      }
    }
    if (news.durationDays !== undefined) {
      const [minDays, maxDays] = news.durationDays;
      if (
        !Number.isInteger(minDays) ||
        !Number.isInteger(maxDays) ||
        minDays < 1 ||
        minDays > maxDays
      ) {
        errors.push(`News "${news.id}" has invalid durationDays`);
      }
    }
    if (news.weight !== undefined && (!Number.isFinite(news.weight) || news.weight <= 0)) {
      errors.push(`News "${news.id}" has invalid weight "${news.weight}"`);
    }
  }

  return errors;
}

export { GENRES, ITEMS, FACILITIES, NEWS_EVENTS };
