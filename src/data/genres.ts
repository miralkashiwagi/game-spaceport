/**
 * 商品ジャンル定義。
 * 新しいジャンルを追加する場合はこの配列にエントリを追加する。
 */
import type { GenreDef } from '../types.ts';

export const GENRES: readonly GenreDef[] = Object.freeze([
  Object.freeze({
    id: 'food',
    name: '食品',
    color: '#f59e0b',
  }),
  Object.freeze({
    id: 'med',
    name: '薬品',
    color: '#10b981',
  }),
  Object.freeze({
    id: 'arm',
    name: '武具',
    color: '#ef4444',
  }),
  Object.freeze({
    id: 'gad',
    name: '機械類',
    color: '#06b6d4',
  }),
]);
