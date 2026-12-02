export const SAVE_KEY = 'starport_svelte_v1';
export const SAVE_VERSION = 1;

export const INITIAL = {
  credits: 2000,
  debt: 10000,
  phase: 1,
  shelfSlots: 2,
  warehouseSlots: 3,
  news: 'cargo_convoy',
};

export const PHASES = [
  { rank: '無認可', customers: 14, maxPurchase: 1, caps: { r1: 12, special: 0, r2: 0 }, kind: 'debt' },
  { rank: 'ランクG', customers: 20, maxPurchase: 2, caps: { r1: 16, special: 6, r2: 0 }, kind: 'exam', sales: 40000, discovered: 14, fee: 5000 },
  { rank: 'ランクF', customers: 25, maxPurchase: 2, caps: { r1: 20, special: 8, r2: 0 }, kind: 'exam', sales: 95000, discovered: 22, fee: 12000 },
  { rank: 'ランクE', customers: 30, maxPurchase: 2, caps: { r1: 25, special: 10, r2: 0 }, kind: 'exam', sales: 220000, discovered: 32, fee: 28000 },
  { rank: 'ランクD', customers: 36, maxPurchase: 3, caps: { r1: 30, special: 13, r2: 0 }, kind: 'exam', sales: 500000, discovered: 44, fee: 65000 },
  { rank: 'ランクC', customers: 42, maxPurchase: 3, caps: { r1: 36, special: 16, r2: 4 }, kind: 'exam', sales: 1100000, discovered: 58, fee: 150000 },
  { rank: 'ランクB', customers: 48, maxPurchase: 3, caps: { r1: 42, special: 20, r2: 7 }, kind: 'exam', sales: 2400000, discovered: 72, fee: 350000 },
  { rank: 'ランクA', customers: 55, maxPurchase: 3, caps: { r1: 50, special: 25, r2: 10 }, kind: 'buyout', price: 3500000 },
] as const;

export type FacilityId = 'shelf' | 'store' | 'print' | 'scan' | 'drone' | 'reactor' | 'mkt' | 'salvage';

export interface FacilityRule {
  readonly id: FacilityId;
  readonly name: string;
  readonly costs: readonly number[];
  readonly maxPhase1?: boolean;
  readonly unlock?: number;
}

export const FACILITIES: readonly FacilityRule[] = [
  { id: 'shelf', name: '陳列棚拡張', costs: [800, 2500, 8000, 20000], maxPhase1: true },
  { id: 'store', name: '倉庫拡張', costs: [800, 1800, 3800, 7500, 15000, 30000, 55000, 95000, 150000, 230000, 340000, 470000, 620000, 780000, 980000, 1250000, 1550000, 1900000, 2350000, 2850000, 3450000, 4150000, 4950000, 5850000, 6850000], maxPhase1: true },
  { id: 'print', name: '量子3Dプリンタ', costs: [3000], unlock: 2 },
  { id: 'scan', name: '高精度スキャナ', costs: [2000, 6000, 20000], unlock: 3 },
  { id: 'drone', name: '自動陳列ドローン', costs: [4000], unlock: 3 },
  { id: 'reactor', name: '工房リアクター', costs: [2500, 7000, 18000, 45000, 100000], unlock: 2 },
  { id: 'mkt', name: '亜空間マーケティング', costs: [2500, 8000, 25000], unlock: 3 },
  { id: 'salvage', name: 'サルベージ管制卓', costs: [2000, 7000, 22000], unlock: 4 },
] as const;

export const SALVAGE_ZONES = [
  { id: 'nearbyDebris', name: '近傍デブリ帯', level: 1, cost: 200, weights: [0.55, 0.35, 0.1, 0, 0, 0, 0] },
  { id: 'derelictResearch', name: '廃艦・研究宙域', level: 2, cost: 800, weights: [0.3, 0.4, 0, 0.2, 0, 0.02, 0.08] },
  { id: 'deepRuin', name: '異星遺跡・深宙域', level: 3, cost: 2500, weights: [0, 0.35, 0, 0.35, 0.2, 0.1, 0] },
] as const;

export const BASE_ENERGY = [80, 100, 110, 120, 130, 145, 160, 180];
export const FACILITY_TOGGLE_DEFAULTS = { mutOff: false, droneOff: false };