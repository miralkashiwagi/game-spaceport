/**
 * 商品ジャンル定義。
 * 新しいジャンルを追加する場合はこの配列にエントリを追加する。
 */
import type { GenreDef } from '../types.ts';

export const GENRES: readonly GenreDef[] = Object.freeze([
  Object.freeze({
    id: 'food',
    name: '宇宙食',
    color: '#f59e0b',
    shortLabel: 'FOOD',
  }),
  Object.freeze({
    id: 'med',
    name: 'メディカル',
    color: '#10b981',
    shortLabel: 'MED',
  }),
  Object.freeze({
    id: 'arm',
    name: '武具',
    color: '#ef4444',
    shortLabel: 'ARM',
  }),
  Object.freeze({
    id: 'gad',
    name: 'ガジェット',
    color: '#06b6d4',
    shortLabel: 'GAD',
  }),
]);
