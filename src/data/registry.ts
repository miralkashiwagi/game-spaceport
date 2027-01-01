/**
 * マスターデータのレジストリ（高速ルックアップ＆整合性保証）。
 * すべての参照はこのレジストリ経由で行い、データの追加・変更に強い構成にする。
 */
import {
  AUTO_PRODUCERS,
  BONUS_BANQUET_CONFIG,
  GATE_MAX_STAGE,
  GATE_STAGES,
  NEWS_CONFIG,
  UI_CONFIG,
} from '../config/balance.ts';
import type {
  AutoProducerDef,
  AutoProducerId,
  FacilityDef,
  FacilityId,
  GenreDef,
  GenreId,
  ItemDef,
  NewsEventDef,
} from '../types.ts';
import { FACILITIES } from './facilities.ts';
import { GENRES } from './genres.ts';
import { ITEMS } from './items.ts';
import { NEWS_EVENTS } from './news.ts';
import { STORY_BEATS, STORY_SPEAKERS } from './stories.ts';

const genreMap = new Map<GenreId, GenreDef>(GENRES.map((g) => [g.id, g]));
const itemMap = new Map<string, ItemDef>(ITEMS.map((item) => [item.id, item]));
const finalMutationSourceIds = new Set<string>();
const finalMutationItemIds = new Set<string>();
for (const item of ITEMS) {
  const mutationIds = item.rebuild?.mutationIds;
  if (!item.rebuild || !mutationIds?.length || itemMap.get(item.rebuild.to)?.tier !== 'final') continue;
  finalMutationSourceIds.add(item.id);
  for (const mutationId of mutationIds) {
    finalMutationItemIds.add(mutationId);
  }
}
const facilityMap = new Map<FacilityId, FacilityDef>(FACILITIES.map((f) => [f.id, f]));
const autoProducerMap = new Map<AutoProducerId, AutoProducerDef>(
  AUTO_PRODUCERS.map((p) => [p.id, p])
);
export const newsMap = new Map<string, NewsEventDef>(NEWS_EVENTS.map((n) => [n.id, n]));

export function getGenre(genreId: GenreId): GenreDef | null {
  return genreMap.get(genreId) ?? null;
}

export function getItem(itemId: string): ItemDef | null {
  return itemMap.get(itemId) ?? null;
}

export function hasFinalMutation(itemId: string): boolean {
  return finalMutationSourceIds.has(itemId);
}

export function isFinalMutationItem(itemId: string): boolean {
  return finalMutationItemIds.has(itemId);
}

export function getFacility(facilityId: FacilityId): FacilityDef | null {
  return facilityMap.get(facilityId) ?? null;
}

export function getAutoProducer(producerId: AutoProducerId): AutoProducerDef | null {
  return autoProducerMap.get(producerId) ?? null;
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

  // 1. アイテム重複・整合性チェック
  const seenItemIds = new Set<string>();
  const referencedMutationIds = new Set<string>();

  for (const item of ITEMS) {
    if (seenItemIds.has(item.id)) {
      errors.push(`Duplicate item ID "${item.id}"`);
    }
    seenItemIds.add(item.id);

    if (!genreMap.has(item.genre)) {
      errors.push(`Item "${item.id}" references unknown genre "${item.genre}"`);
    }
    if (!item.icon) {
      errors.push(`Item "${item.id}" has empty icon`);
    }
    if (!Number.isFinite(item.sellPrice) || item.sellPrice <= 0) {
      errors.push(`Item "${item.id}" has invalid sellPrice "${item.sellPrice}"`);
    }
    if (!Number.isFinite(item.demand) || item.demand < 1 || item.demand > 100) {
      errors.push(`Item "${item.id}" has invalid demand "${item.demand}"`);
    }
    if (item.isMutation && item.mutationKind === null) {
      errors.push(`Mutation item "${item.id}" must specify mutationKind`);
    }
    if (!item.isMutation && item.mutationKind !== null) {
      errors.push(`Non-mutation item "${item.id}" must not have mutationKind`);
    }
    if (item.rebuild) {
      const target = itemMap.get(item.rebuild.to);
      if (!target) {
        errors.push(`Item "${item.id}" rebuild target "${item.rebuild.to}" does not exist`);
      } else if (target.genre !== item.genre || target.route !== item.route) {
        errors.push(
          `Item "${item.id}" rebuild target "${item.rebuild.to}" mismatches genre/route`
        );
      }
      if (
        !Number.isInteger(item.rebuild.difficulty) ||
        item.rebuild.difficulty < 1 ||
        item.rebuild.difficulty > 5
      ) {
        errors.push(`Item "${item.id}" has invalid rebuild difficulty "${item.rebuild.difficulty}"`);
      }
      for (const mutId of item.rebuild.mutationIds ?? []) {
        referencedMutationIds.add(mutId);
        const mutItem = itemMap.get(mutId);
        if (!mutItem) {
          errors.push(`Item "${item.id}" mutation target "${mutId}" does not exist`);
        } else if (!mutItem.isMutation) {
          errors.push(`Item "${item.id}" mutation target "${mutId}" is not marked as isMutation`);
        }
      }
    }
  }

  for (const item of ITEMS) {
    if (item.isMutation && !referencedMutationIds.has(item.id)) {
      errors.push(`Mutation item "${item.id}" is not referenced by any rebuild.mutationIds`);
    }
  }

  // 2. ニュース重複・4ステート整合性チェック
  const seenNewsIds = new Set<string>();
  let hasCalmNews = false;
  let activeNewsCount = 0;
  let surpriseNewsCount = 0;

  for (const news of NEWS_EVENTS) {
    if (seenNewsIds.has(news.id)) {
      errors.push(`Duplicate news ID "${news.id}"`);
    }
    seenNewsIds.add(news.id);

    if (news.phase === 'calm') hasCalmNews = true;
    if (news.phase === 'active') {
      activeNewsCount += 1;
      if (!news.rumorText || !news.activeText) {
        errors.push(`Active news "${news.id}" must define both rumorText and activeText`);
      }
    }
    if (news.phase === 'surprise') {
      surpriseNewsCount += 1;
    }

    for (const key of [
      ...Object.keys(news.priceMultipliers),
      ...Object.keys(news.demandMultipliers),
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

  if (!hasCalmNews || !newsMap.has(NEWS_CONFIG.calmNewsId)) {
    errors.push(`Missing calm news "${NEWS_CONFIG.calmNewsId}"`);
  }
  if (activeNewsCount === 0) {
    errors.push('No active news events defined');
  }
  if (surpriseNewsCount === 0) {
    errors.push('No surprise news events defined');
  }

  // 3. 設備・自動生産・ゲート修復パーツの参照チェック
  const seenFacilityIds = new Set<string>();
  for (const f of FACILITIES) {
    if (seenFacilityIds.has(f.id)) {
      errors.push(`Duplicate facility ID "${f.id}"`);
    }
    seenFacilityIds.add(f.id);
  }

  for (const producer of AUTO_PRODUCERS) {
    if (!Number.isInteger(producer.maxCount) || producer.maxCount < 1) {
      errors.push(`AutoProducer "${producer.id}" has invalid maxCount "${producer.maxCount}"`);
    }
    if (
      producer.maxCountWhileInDebt !== undefined &&
      (!Number.isInteger(producer.maxCountWhileInDebt) ||
        producer.maxCountWhileInDebt < 1 ||
        producer.maxCountWhileInDebt > producer.maxCount)
    ) {
      errors.push(
        `AutoProducer "${producer.id}" has invalid maxCountWhileInDebt "${producer.maxCountWhileInDebt}"`
      );
    }
    const [minQty, maxQty] = producer.outputQtyRange;
    if (
      !Number.isInteger(minQty) ||
      !Number.isInteger(maxQty) ||
      minQty < 1 ||
      minQty > maxQty
    ) {
      errors.push(`AutoProducer "${producer.id}" has invalid outputQtyRange`);
    }
    for (const itemId of producer.outputItemIds) {
      if (!itemMap.has(itemId)) {
        errors.push(`AutoProducer "${producer.id}" references unknown item "${itemId}"`);
      }
    }
  }

  for (const stage of GATE_STAGES) {
    for (const part of stage.parts) {
      if (part.kind === 'specific') {
        if (!itemMap.has(part.itemId)) {
          errors.push(`Gate stage ${stage.stage} references unknown item "${part.itemId}"`);
        }
      } else {
        if (!Number.isFinite(part.minSellPrice) || part.minSellPrice <= 0) {
          errors.push(
            `Gate stage ${stage.stage} category "${part.label}" has invalid minSellPrice "${part.minSellPrice}"`
          );
        }
        const hasMatchingItem = ITEMS.some(
          (item) =>
            item.rebuild === null &&
            item.sellPrice >= part.minSellPrice &&
            (!part.genre || item.genre === part.genre) &&
            !(
              part.excludeMutationKinds &&
              item.mutationKind &&
              part.excludeMutationKinds.includes(item.mutationKind)
            )
        );
        if (!hasMatchingItem) {
          errors.push(`Gate stage ${stage.stage} category "${part.label}" matches no items`);
        }
      }
    }
  }

  const storyBeatIdSet = new Set<string>(STORY_BEATS.map((beat) => beat.id));
  for (const req of BONUS_BANQUET_CONFIG.requiredItems) {
    if (!itemMap.has(req.itemId)) {
      errors.push(`Bonus banquet references unknown item "${req.itemId}"`);
    }
  }
  if (!storyBeatIdSet.has(BONUS_BANQUET_CONFIG.unlockStoryId)) {
    errors.push(
      `Bonus banquet references unknown unlockStoryId "${BONUS_BANQUET_CONFIG.unlockStoryId}"`
    );
  }
  if (!storyBeatIdSet.has(BONUS_BANQUET_CONFIG.clearStoryId)) {
    errors.push(
      `Bonus banquet references unknown clearStoryId "${BONUS_BANQUET_CONFIG.clearStoryId}"`
    );
  }

  return errors;
}

export {
  GENRES,
  ITEMS,
  FACILITIES,
  AUTO_PRODUCERS,
  GATE_MAX_STAGE,
  GATE_STAGES,
  NEWS_EVENTS,
  STORY_BEATS,
  STORY_SPEAKERS,
};
