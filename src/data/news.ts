/**
 * 銀河ニュース定義。
 * 新しいニュースイベントを追加する場合はこの配列にオブジェクトを追加するだけで反映される。
 */
import type { NewsEventDef } from '../types.ts';

export const NEWS_EVENTS: readonly NewsEventDef[] = Object.freeze([
  Object.freeze({
    id: 'pirate_fleet',
    legacyIndex: 0,
    text: '海賊艦隊が接近中！【武具】売値1.6倍',
    priceMultipliers: Object.freeze({ arm: 1.6 }),
    turnoverMultipliers: Object.freeze({}),
    mutationBonus: Object.freeze({}),
  }),
  Object.freeze({
    id: 'interstellar_virus',
    legacyIndex: 1,
    text: '未知の星間ウイルス発生！【メディカル】売値1.7倍＆変異率+10pt',
    priceMultipliers: Object.freeze({ med: 1.7 }),
    turnoverMultipliers: Object.freeze({}),
    mutationBonus: Object.freeze({ med: 0.1 }),
  }),
  Object.freeze({
    id: 'cargo_convoy',
    legacyIndex: 2,
    text: '長距離貨物船団が寄港！【宇宙食・ガジェット】回転率2倍',
    priceMultipliers: Object.freeze({}),
    turnoverMultipliers: Object.freeze({ food: 2, gad: 2 }),
    mutationBonus: Object.freeze({}),
  }),
  Object.freeze({
    id: 'gourmet_fest',
    legacyIndex: 3,
    text: '宇宙港グルメフェス開催！【宇宙食】売値1.5倍',
    priceMultipliers: Object.freeze({ food: 1.5 }),
    turnoverMultipliers: Object.freeze({}),
    mutationBonus: Object.freeze({}),
  }),
  Object.freeze({
    id: 'new_comm_protocol',
    legacyIndex: 4,
    text: '新通信規格が発表！【ガジェット】売値1.8倍',
    priceMultipliers: Object.freeze({ gad: 1.8 }),
    turnoverMultipliers: Object.freeze({}),
    mutationBonus: Object.freeze({}),
  }),
  Object.freeze({
    id: 'medical_corps',
    legacyIndex: 5,
    text: '巡回医療団が来港！【メディカル】回転率2倍',
    priceMultipliers: Object.freeze({}),
    turnoverMultipliers: Object.freeze({ med: 2 }),
    mutationBonus: Object.freeze({}),
  }),
  Object.freeze({
    id: 'frontier_conflict',
    legacyIndex: 6,
    text: '辺境で紛争勃発！【武具】回転率2倍＆【メディカル】売値1.5倍',
    priceMultipliers: Object.freeze({ med: 1.5 }),
    turnoverMultipliers: Object.freeze({ arm: 2 }),
    mutationBonus: Object.freeze({}),
  }),
]);
