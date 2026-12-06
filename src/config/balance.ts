/**
 * ゲーム全体のバランス定数・ルール設定（v2）。
 * 数値を調整したい場合はこのファイルを変更するだけで全体に反映される。
 */
import type {
  AutoProducerDef,
  AutoProducerId,
  FacilityId,
  GameSpeed,
  GateStage,
  GateStageDef,
  ItemRoute,
  NewsPhase,
  SalvageZoneId,
  ShopId,
  TpUpgradeDef,
  TpUpgradeId,
  TraderRoute,
} from '../types.ts';

export const STORAGE_KEY = 'starport_rebuilder_v2';
export const SCHEMA_VERSION = 2;

export const INITIAL_STATE_CONFIG = Object.freeze({
  day: 1,
  credits: 3000,
  debt: 10000,
  partialRepayStep: 1000,
  debtCleared: false,
  gateStage: 0 as GateStage,
  baseShelfSlots: 2,
  baseStorageSlots: 8,
  baseMaxEn: 100,
  baseCustomers: 12,
  baseMaxPurchaseQty: 2,
  initialNewsId: 'calm_port',
  initialNewsPhase: 'calm' as NewsPhase,
  initialNewsDaysLeft: 2,
});

export const DEBT_CONFIG = Object.freeze({
  total: 10000,
  partialRepayStep: 1000,
  dueDay: 30,
  earlyRepayBonusTp: 30,
  overdueDeductionRate: 0.05,
  overdueDeductionRoundUnit: 10,
  overdueInterestRate: 0.01,
  overdueInterestDailyCap: 100,
  repayCalloutMinDay: 4,
  repayCalloutBuffer: 2000,
});

export const WAREHOUSE_CONFIG = Object.freeze({
  baseSlots: 8,
  slotsPerLevel: 4,
  maxSlots: 32,
  upgradeCosts: Object.freeze([1000, 4000, 12000, 35000, 100000, 300000] as const),
});

export const FACILITY_COSTS: Readonly<Record<FacilityId, readonly number[]>> = Object.freeze({
  shelf: Object.freeze([3000, 15000, 80000, 400000] as const),
  store: WAREHOUSE_CONFIG.upgradeCosts,
  reactor: Object.freeze([2500, 12000, 50000, 200000, 800000] as const),
  scan: Object.freeze([8000, 30000, 120000, 500000, 2000000] as const),
  drone: Object.freeze([10000, 150000] as const),
  mkt: Object.freeze([5000, 25000, 120000, 600000, 2500000] as const),
  probe: Object.freeze([15000, 100000, 600000] as const),
});

export interface ShopConfig {
  readonly id: ShopId;
  readonly route: Extract<ItemRoute, 'r1' | 'd1' | 'd2' | 'r2'>;
  readonly name: string;
  readonly unlockCost: number;
  readonly description: string;
}

export const SHOP_CONFIG: readonly ShopConfig[] = Object.freeze([
  Object.freeze({
    id: 'junk',
    route: 'r1',
    name: '辺境ジャンク屋',
    unlockCost: 0,
    description: '序盤の基本仕入れ先（初期解放）',
  }),
  Object.freeze({
    id: 'bio',
    route: 'd1',
    name: 'バイオ・メディカル商会',
    unlockCost: 15000,
    description: '食品・薬品（チューニング主力）の専門卸',
  }),
  Object.freeze({
    id: 'defense',
    route: 'd2',
    name: '軌道軍需払い下げデポ',
    unlockCost: 40000,
    description: '機器（高容量セル）・武具（高TP）の専門卸',
  }),
  Object.freeze({
    id: 'deepSpace',
    route: 'r2',
    name: '深宇宙ブローカー',
    unlockCost: 200000,
    description: '常設店舗の最上位仕入れ先',
  }),
]);

export const TRADER_CONFIG = Object.freeze({
  beaconCost: 2000,
  cycleDaysByGateStage: Object.freeze<Record<GateStage, number>>({
    0: 10,
    1: 7,
    2: 5,
    3: 5,
    4: 3,
    5: 3,
  }),
  e2UnlockGateStage: 2 as GateStage,
  bothRoutesUnlockGateStage: 4 as GateStage,
  normalSlotCount: 4,
  stockByRoute: Object.freeze<Record<TraderRoute, Readonly<{ min: number; max: number }>>>({
    e1: Object.freeze({ min: 6, max: 12 }),
    e2: Object.freeze({ min: 6, max: 12 }),
  }),
  bargainCountRange: Object.freeze({ min: 1, max: 2 }),
  bargainStockRange: Object.freeze({ min: 2, max: 5 }),
  bargainBuyPriceRateRange: Object.freeze({ min: 0.9, max: 1.0 }),
  bargainSellPriceRate: 0.72,
});

export const MARKET_STOCK_CONFIG = Object.freeze({
  debtRepayingDailyStock: 15,
  dailyStockByGateStage: Object.freeze<Record<GateStage, number>>({
    0: 25,
    1: 40,
    2: 60,
    3: 90,
    4: 120,
    5: 200,
  }),
});

export interface SalvageZoneConfig {
  readonly id: SalvageZoneId;
  readonly name: string;
  readonly description: string;
  readonly durationDays: number;
  readonly dispatchCost: number;
  readonly unlockZone: SalvageZoneId | null;
  readonly unlockDispatches: number;
  readonly normalQtyRange: readonly [number, number];
  readonly deepQtyRange: readonly [number, number];
  readonly deepMaxProbeBonus: number;
  readonly deepMidChance: number;
  readonly deepUpperZone: SalvageZoneId | null;
  readonly deepUpperChance: number;
}

export const SALVAGE_CONFIG = Object.freeze({
  maxMissionSlots: 3,
  probeBonusPerLevel: 1,
  gateStage4DeepBonusChance: 0.15,
  zones: Object.freeze<Record<SalvageZoneId, SalvageZoneConfig>>({
    f1: Object.freeze({
      id: 'f1',
      name: '近宙域',
      description: '軌道周辺のデブリ帯。1日で安全に素材を回収できる。',
      durationDays: 1,
      dispatchCost: 150,
      unlockZone: null,
      unlockDispatches: 0,
      normalQtyRange: Object.freeze([3, 5] as const),
      deepQtyRange: Object.freeze([2, 3] as const),
      deepMaxProbeBonus: 1,
      deepMidChance: 0.25,
      deepUpperZone: 'f2',
      deepUpperChance: 0.05,
    }),
    f2: Object.freeze({
      id: 'f2',
      name: '中宙域',
      description: '難破船が漂う調査宙域。高価値な光学部品や軍需残骸が眠る。',
      durationDays: 2,
      dispatchCost: 600,
      unlockZone: 'f1',
      unlockDispatches: 5,
      normalQtyRange: Object.freeze([3, 5] as const),
      deepQtyRange: Object.freeze([2, 3] as const),
      deepMaxProbeBonus: 1,
      deepMidChance: 0.25,
      deepUpperZone: 'f3',
      deepUpperChance: 0.05,
    }),
    f3: Object.freeze({
      id: 'f3',
      name: '深宙域',
      description: '古代ゲートの残骸が漂う最深宙域。ゲート最終パーツの素材が出土する。',
      durationDays: 3,
      dispatchCost: 1950,
      unlockZone: 'f2',
      unlockDispatches: 10,
      normalQtyRange: Object.freeze([3, 5] as const),
      deepQtyRange: Object.freeze([2, 3] as const),
      deepMaxProbeBonus: 1,
      deepMidChance: 0.25,
      deepUpperZone: null,
      deepUpperChance: 0,
    }),
  }),
});

export const BUSINESS_DAY_CONFIG = Object.freeze({
  startMinute: 10 * 60, // 10:00
  totalTicks: 120,
  minutesPerTick: 6, // 120 * 6 = 720分 (10:00 - 22:00)
  tickMsBySpeed: Object.freeze<Record<GameSpeed, number>>({
    1: 42,
    2: 21,
  }),
  customerVarianceMin: 0.8,
  customerVarianceRange: 0.4, // 0.8 .. 1.2
  bigSaleHighlightAmount: 10000,
  bulkSaleHighlightQty: 5,
});

export const BUSTLE_CONFIG = Object.freeze({
  bustleMin: 0,
  bustleMax: 100,
  bustleGainPerSold: 0.8,
  bustleGenreMultipliers: Object.freeze([0.85, 1.05, 1.35, 1.75] as const),
  bustleMaxCustomerBonus: 0.5, // 最大1.5倍
  bustleMaxBuyProbBonus: 0.2,
  bustleDailyCarryoverRate: 0.9,
  bustleBoomDurationDays: Object.freeze([2, 4] as const), // 到達日含む2〜4日持続
  bustlePostBoomValue: 10, // ブーム終了後に10%へリセット
});

export const MARKET_CONFIG = Object.freeze({
  baseCustomers: INITIAL_STATE_CONFIG.baseCustomers,
  baseMaxPurchaseQty: INITIAL_STATE_CONFIG.baseMaxPurchaseQty,
  marketingCustomerBonusPerLv: 0.2, // +20%/Lv
  marketingMaxQtyBonusPerLv: 1, // +1/Lv
  gateStage1CustomerBonus: 0.2, // ゲート修復20%で来客数+20%
  gateStage2MaxQtyBonus: 1, // ゲート修復40%でまとめ買い上限+1
  minBuyProbability: 0.05,
  maxBuyProbability: 0.95,
});

export const NEWS_CONFIG = Object.freeze({
  historySize: 5,
  calmNewsId: 'calm_port',
  calmDurationDays: Object.freeze([2, 3] as const),
  rumorChanceAfterCalm: 0.8, // 80% -> rumor, 20% -> surprise
  rumorDurationDays: 2,
  activeDurationDays: Object.freeze([2, 3] as const),
  surpriseDurationDays: 1,
  defaultWeight: 10,
});

export const REBUILD_ENERGY_CONFIG = Object.freeze({
  baseMaxEn: INITIAL_STATE_CONFIG.baseMaxEn,
  reactorBonusPerLevel: 40,
  enCostPerDifficulty: 6, // 難度1=6EN 〜 難度5=30EN
  baseEnChargesPerDay: 3,
  reactorExtraChargeLevels: Object.freeze([2, 4] as const),
  gateExtraChargeStage: 3 as GateStage,
});

export const REBUILD_CONFIG = Object.freeze({
  baseSuccessRateAtDifficulty1: 95,
  successRatePenaltyPerDifficulty: 20, // 95 - (difficulty - 1) * 20
  minSuccessRate: 10,
  maxSuccessRate: 100,
  baseMutationRate: 0.05, // 5%
  scannerBonusPerLevel: 0.05, // +5%/Lv
  failByproductLowDifficultyMax: 3, // 難度1〜3: g base, 難度4〜5: g mid
});

export const SUPPLY_CONFIG = Object.freeze({
  autoMorningUnlockSold: 30,
  rebuildUnlockSold: 60,
  rebuildMaterialCountBase: 3,
  rebuildEfficiencyUnlockSold: 150,
  rebuildMaterialCountEfficient: 2,
  autoRealtimeAndWholesaleUnlockSold: 300,
  normalBuyPriceRate: 0.7, // 売値の70%
  wholesaleBuyPriceRate: 0.55, // 売値の55%
  overflowJunkDisposeRate: 0.5, // 一時保管ドックのジャンク処分：売値の50%
  defaultTargetQty: 20,
  minTargetQty: 1,
  maxTargetQty: 999,
  targetQtyPresets: Object.freeze([10, 20, 50] as const),
});

export const USE_EFFECT_DEFAULTS = Object.freeze({
  chargeEnByBand: Object.freeze({
    early: Object.freeze({ base: 20, mid: 50, final: 90 }),
    mid: Object.freeze({ base: 35, mid: 90, final: 150 }),
    late: Object.freeze({ base: 50, mid: 120, final: 200 }),
  }),
  chargeEnRouteBand: Object.freeze<Record<ItemRoute, 'early' | 'mid' | 'late'>>({
    g: 'early',
    r1: 'early',
    f1: 'early',
    p1: 'early',
    d1: 'mid',
    e1: 'mid',
    d2: 'mid',
    f2: 'mid',
    r2: 'late',
    e2: 'late',
    f3: 'late',
    p2: 'late',
  }),
  boostBuzz: Object.freeze({ mid: 30, final: 50 }),
  tuneSuccess: Object.freeze({ base: 10, mid: 20, final: 30 }),
});

export const ANALYZE_TP_CONFIG = Object.freeze({
  sellPriceDivisor: 40,
  minTp: 1,
  mutationMultiplier: 1.5,
});

export const AUTO_PRODUCER_MAX_COUNT = 5;

export const AUTO_PRODUCERS: readonly AutoProducerDef[] = Object.freeze([
  Object.freeze({
    id: 'hydroponic' as AutoProducerId,
    name: '水耕バイオ培養槽',
    description: '毎朝「軌道スピルリナ株」×4〜6を自動生産（定額・最大5台・維持費 0 CR）',
    baseCost: 1000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([4, 6] as const),
    outputItemIds: Object.freeze(['food_p1_base']),
  }),
  Object.freeze({
    id: 'solar' as AutoProducerId,
    name: 'ソーラー蓄電ラック',
    description: '毎朝「太陽光蓄電セル」×3〜5を自動生産（定額・最大5台・維持費 0 CR）',
    baseCost: 2000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([3, 5] as const),
    outputItemIds: Object.freeze(['gad_p1_base']),
  }),
  Object.freeze({
    id: 'scrap' as AutoProducerId,
    name: 'スクラップ回収ドローン',
    description: '毎朝「gルート base（ランダム）」×3〜5を自動回収（定額・最大5台・維持費 0 CR）',
    baseCost: 12000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([3, 5] as const),
    outputItemIds: Object.freeze(['food_g_base', 'med_g_base', 'gad_g_base', 'arm_g_base']),
  }),
  Object.freeze({
    id: 'nano' as AutoProducerId,
    name: '無重力菌糸ラボ',
    description: '毎朝「発光マイセリウム」×1〜3を自動培養（定額・最大5台・維持費 0 CR）',
    baseCost: 35000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([1, 3] as const),
    outputItemIds: Object.freeze(['med_p1_base']),
  }),
  Object.freeze({
    id: 'debris' as AutoProducerId,
    name: '星間ダスト凝縮炉',
    description: '毎朝「星間ダスト結晶塊」×1〜3を自動凝縮（ゲート修復60%で解禁・定額・最大5台）',
    baseCost: 150000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 3,
    outputQtyRange: Object.freeze([1, 3] as const),
    outputItemIds: Object.freeze(['arm_p2_base']),
  }),
]);

export const TP_UPGRADES: readonly TpUpgradeDef[] = Object.freeze([
  Object.freeze({
    id: 'techCraft' as TpUpgradeId,
    name: '加工技術',
    description: '全リビルド成功率 +2% / Lv',
    effectPerLevel: 2,
    effectUnit: '%',
    maxLevel: 50,
    baseCost: 10,
    costStep: 5,
  }),
  Object.freeze({
    id: 'techEnergy' as TpUpgradeId,
    name: 'リアクター最適化',
    description: '最大EN +10 / Lv',
    effectPerLevel: 10,
    effectUnit: 'EN',
    maxLevel: 20,
    baseCost: 15,
    costStep: 10,
  }),
  Object.freeze({
    id: 'techReputation' as TpUpgradeId,
    name: '工房の評判',
    description: '基礎来客数 +1人 / Lv',
    effectPerLevel: 1,
    effectUnit: '人',
    maxLevel: 15,
    baseCost: 20,
    costStep: 15,
  }),
  Object.freeze({
    id: 'techMutation' as TpUpgradeId,
    name: '変異解析',
    description: '変異発生率 +1% / Lv',
    effectPerLevel: 0.01,
    effectUnit: '%',
    maxLevel: 10,
    baseCost: 30,
    costStep: 20,
  }),
]);

export const GATE_STAGES: readonly GateStageDef[] = Object.freeze([
  Object.freeze({
    stage: 1,
    repairPercent: 20,
    name: '外縁ビーコン復旧',
    cost: 30000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '航路名物スパイス麺', itemId: 'food_r1_final', qty: 5 }),
      Object.freeze({ kind: 'specific', label: '総合コンディション薬', itemId: 'med_r1_final', qty: 5 }),
      Object.freeze({ kind: 'specific', label: '汎用マルチテスター', itemId: 'gad_r1_final', qty: 5 }),
      Object.freeze({ kind: 'specific', label: '港湾警備パルスガン', itemId: 'arm_r1_final', qty: 5 }),
    ]),
    rewardSummary: '定期行商の来航周期短縮（10日→7日）／ 来客数アップ ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 2,
    repairPercent: 40,
    name: '大型旅客ドック再生',
    cost: 150000,
    parts: Object.freeze([
      Object.freeze({
        kind: 'pool',
        label: 'g または f1 最終品',
        routes: Object.freeze(['g', 'f1'] as const),
        tiers: Object.freeze(['final'] as const),
        qty: 10,
      }),
    ]),
    rewardSummary: '定期行商の来航周期短縮（7日→5日・深域便解禁）／ 自動陳列Lv2解禁 ／ まとめ買い増 ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 3,
    repairPercent: 60,
    name: '主動力コンデンサ置換',
    cost: 800000,
    parts: Object.freeze([
      Object.freeze({
        kind: 'pool',
        label: 'd1/d2 食品最終品',
        routes: Object.freeze(['d1', 'd2'] as const),
        tiers: Object.freeze(['final'] as const),
        genre: 'food',
        qty: 10,
      }),
      Object.freeze({
        kind: 'pool',
        label: 'd1/d2 薬品最終品',
        routes: Object.freeze(['d1', 'd2'] as const),
        tiers: Object.freeze(['final'] as const),
        genre: 'med',
        qty: 10,
      }),
      Object.freeze({
        kind: 'pool',
        label: 'd1/d2 機器最終品',
        routes: Object.freeze(['d1', 'd2'] as const),
        tiers: Object.freeze(['final'] as const),
        genre: 'gad',
        qty: 10,
      }),
      Object.freeze({
        kind: 'pool',
        label: 'd1/d2 武具最終品',
        routes: Object.freeze(['d1', 'd2'] as const),
        tiers: Object.freeze(['final'] as const),
        genre: 'arm',
        qty: 10,
      }),
    ]),
    rewardSummary: '自動生産「星間ダスト凝縮炉」解禁 ／ 1日の給電スロット+1 ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 4,
    repairPercent: 80,
    name: '位相制御リング再構築',
    cost: 4000000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '貴族御用達スイーツ箱', itemId: 'food_r2_final', qty: 10 }),
      Object.freeze({ kind: 'specific', label: '限界突破チューン剤', itemId: 'med_r2_final', qty: 10 }),
      Object.freeze({ kind: 'specific', label: '自律思考AIコア', itemId: 'gad_r2_final', qty: 10 }),
      Object.freeze({ kind: 'specific', label: '空間歪曲バリア発生機', itemId: 'arm_r2_final', qty: 10 }),
      Object.freeze({
        kind: 'pool',
        label: '変異品（任意）',
        routes: Object.freeze(['g', 'r1', 'f1', 'd1', 'e1', 'd2', 'f2', 'r2', 'e2', 'f3', 'p1', 'p2'] as const),
        tiers: Object.freeze(['mut', 'mut_a', 'mut_b'] as const),
        qty: 10,
      }),
    ]),
    rewardSummary: '定期行商の来航周期短縮（5日→3日・両便同時陳列）／ サルベージ深宙域の効率UP ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 5,
    repairPercent: 100,
    name: '星間ゲート再起動',
    cost: 20000000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '永遠の生命維持エコシステム', itemId: 'food_f3_mut', qty: 1 }),
      Object.freeze({ kind: 'specific', label: '星間位相安定フィールド液', itemId: 'med_f3_mut', qty: 1 }),
      Object.freeze({ kind: 'specific', label: '古代星間ゲート主動力コア', itemId: 'gad_f3_mut', qty: 1 }),
      Object.freeze({ kind: 'specific', label: '次元航路防衛イージス主砲', itemId: 'arm_f3_mut', qty: 1 }),
    ]),
    rewardSummary: '星間ゲート再起動＆エンディング達成 ／ 市場の仕入れ枠拡大',
  }),
]);

export const UI_CONFIG = Object.freeze({
  maxLogEntries: 150,
  visibleLogEntries: 70,
  toastDurationMs: 2000,
  unlockToastDurationMs: 3500,
  confirmArmTimeoutMs: 2500,
  itemIconBasePath: './assets/icons/items',
  itemIconExt: 'svg',
  itemIconSize: 24,
});
