import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PHASE_CONFIG,
  SALVAGE_CONFIG,
  SCAVENGE_CONFIG,
} from '../src/config/balance.ts';
import { FACILITIES, ITEMS, getItem } from '../src/data/registry.ts';
import {
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  claimSalvageDockItem,
  discardInventoryItem,
  dispatchSalvage,
  promoteRank,
  purchaseInterstellarRoute,
  rebuildItem,
  removeShelfSlot,
  repayDebt,
  scavengeJunk,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  setShelfSlot,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  upgradeFacility,
} from '../src/engine/actions.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canBuyInterstellarRoute,
  canPromoteToNextRank,
  getCurrentBuyPrice,
  getCurrentNews,
  getCurrentPrice,
  getCurrentSalvageDispatchCost,
  getCurrentTraderPrice,
  getDiscoveredCount,
  getEffectivePhaseConfig,
  getMarketStock,
  getMassProdBonusChance,
  getMutationProbability,
  getRebuildCost,
  getRebuildEnergyCost,
  getSoldCount,
  getStorageCapacity,
  getStorageUsed,
  getTraderStock,
  getTurnover,
  isFacilityLocked,
  isItemAnalysisComplete,
  isMorningAutoUnlocked,
  isOnShelf,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from '../src/engine/selectors.ts';
import {
  createRuntimeState,
  hasAnyShelfStock,
  skipBusinessDay,
  startBusinessDay,
  stepBusinessTick,
} from '../src/engine/simulation.ts';
import { createDefaultState } from '../src/engine/state.ts';
import type {
  FacilityId,
  GameState,
  GenreId,
  ItemDef,
  PhaseNumber,
  RngFn,
  SalvageZoneId,
} from '../src/types.ts';

type StrategyName = 'casual' | 'standard' | 'optimal';

const MAX_SIM_DAYS = 365;
const SEEDS = [1, 2, 3] as const;

/**
 * 決定論的シード付き疑似乱数生成器 (Mulberry32)
 */
function createMulberry32(seed: number): RngFn {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimRunResult {
  readonly strategy: StrategyName;
  readonly seed: number;
  readonly cleared: boolean;
  readonly clearDay: number | null;
  readonly endDay: number;
  readonly finalPhase: PhaseNumber;
  readonly finalCr: number;
  readonly finalTotal: number;
  readonly finalDiscovered: number;
  readonly phaseDays: Record<PhaseNumber, number>;
  readonly firstRebuildUnlockDay: number | null;
  readonly firstMorningAutoUnlockDay: number | null;
  readonly firstCompleteAnalysisDay: number | null;
  readonly morningAutoUnlockedCount: number;
  readonly completeAnalysisCount: number;
  readonly salvageDispatches: number;
  readonly softlockCount: number;
}

function isSoftlocked(state: GameState): boolean {
  if (state.cr >= 30) return false;
  const shelfHasStock = state.shelf.some((slot) => slot.id !== null && slot.q > 0);
  if (shelfHasStock) return false;
  const invHasStock = Object.values(state.inv).some((qty) => qty > 0);
  if (invHasStock) return false;
  if (state.salvageMissions.length > 0) return false;
  const dockHasStock = Object.values(state.salvageDock).some((qty) => qty > 0);
  return !dockHasStock;
}

function cleanupZeroInventory(state: GameState, keepIds?: ReadonlySet<string>): void {
  for (const [id, qty] of Object.entries(state.inv)) {
    if (qty <= 0 && !keepIds?.has(id)) {
      discardInventoryItem(state, id, false);
    }
  }
}

function ensureStorageSlot(state: GameState, targetId: string): boolean {
  if (isOnShelf(state, targetId) || targetId in state.inv) return true;
  if (getStorageUsed(state) < getStorageCapacity(state)) return true;
  cleanupZeroInventory(state);
  return getStorageUsed(state) < getStorageCapacity(state);
}

function countFreeStorage(state: GameState): number {
  return Math.max(0, getStorageCapacity(state) - getStorageUsed(state));
}

function removeFromShelfIfPresent(state: GameState, itemId: string): boolean {
  const idx = state.shelf.findIndex((s) => s.id === itemId);
  if (idx < 0) return true;
  if (removeShelfSlot(state, idx, true, false).ok) return true;
  cleanupZeroInventory(state);
  return removeShelfSlot(state, idx, true, false).ok;
}

function tryBuyShopItem(state: GameState, itemId: string, desiredQty: number): number {
  const item = getItem(itemId);
  if (!item || desiredQty <= 0) return 0;
  const stock = getMarketStock(state, item);
  if (stock <= 0) return 0;
  const unitPrice = getCurrentBuyPrice(state, itemId);
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(desiredQty, stock, affordable);
  if (qty <= 0) return 0;
  if (!ensureStorageSlot(state, itemId)) return 0;
  return buyItem(state, itemId, qty, false).ok ? qty : 0;
}

function tryBuyWholesaleSafe(state: GameState, itemId: string, desiredQty: number): number {
  const item = getItem(itemId);
  if (!item || desiredQty <= 0 || !isWholesaleUnlocked(state, itemId)) return 0;
  const unitPrice = item.wholesalePrice;
  if (unitPrice <= 0) return 0;
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(desiredQty, affordable);
  if (qty <= 0) return 0;
  if (!ensureStorageSlot(state, itemId)) return 0;
  return buyWholesaleItem(state, itemId, qty, false).ok ? qty : 0;
}

function claimAllDockItems(state: GameState): void {
  const entries = Object.entries(state.salvageDock).sort((a, b) => {
    const va = getItem(a[0])?.sellPrice ?? 0;
    const vb = getItem(b[0])?.sellPrice ?? 0;
    return vb - va;
  });
  for (const [id, qty] of entries) {
    if (qty <= 0) continue;
    if (ensureStorageSlot(state, id)) {
      claimSalvageDockItem(state, id, qty);
    }
  }
}

function getShelfStockCount(state: GameState, itemId: string): number {
  return state.shelf.reduce((acc, s) => acc + (s.id === itemId ? s.q : 0), 0);
}

function getTotalOwned(state: GameState, itemId: string): number {
  return (state.inv[itemId] || 0) + getShelfStockCount(state, itemId);
}

function getTotalAllStock(state: GameState): number {
  let total = 0;
  for (const s of state.shelf) total += s.q;
  for (const q of Object.values(state.inv)) total += q;
  return total;
}

function runBusinessDayWithRestock(
  state: GameState,
  rng: RngFn,
  pickRestockItem: (s: GameState) => string | null
) {
  const runtime = createRuntimeState();
  startBusinessDay(state, runtime, rng);

  let guard = 0;
  while (runtime.running && guard < 300) {
    guard += 1;
    const res = stepBusinessTick(state, runtime, rng, { autoPauseOnSoldOut: true });
    if (res.ended && res.summary) {
      return res.summary;
    }
    if (res.pausedForSoldOut) {
      let placedAny = false;
      for (let i = 0; i < state.shelf.length; i += 1) {
        if (state.shelf[i].q > 0) continue;
        const nextId = pickRestockItem(state);
        if (!nextId) break;
        if (setShelfSlot(state, i, nextId, true).ok && state.shelf[i].q > 0) {
          placedAny = true;
        }
      }
      if (!placedAny) {
        return skipBusinessDay(state, runtime, rng);
      }
      runtime.paused = false;
      runtime.soldOutPaused = false;
    }
  }
  return skipBusinessDay(state, runtime, rng);
}

// =============================================================================
// 1. Casual Strategy (初心者寄り)
// =============================================================================
function prepCasual(state: GameState, rng: RngFn): void {
  // クリア可能なら買収
  if (canBuyInterstellarRoute(state)) {
    purchaseInterstellarRoute(state, false);
    return;
  }

  // Phase 1: 借金返済（余裕があれば1,000ずつ、完済＋運転資金があれば一括）
  if (state.phase === 1) {
    if (state.cr >= state.debt + 500) {
      repayDebt(state, true, false);
    } else if (state.cr >= 2200 || (state.cr >= 1500 && getTotalAllStock(state) >= 12)) {
      repayDebt(state, false, false);
    }
  }

  // 昇格: 運転資金を少し残しつつ昇格
  if (canPromoteToNextRank(state)) {
    const cfg = PHASE_CONFIG[state.phase];
    const examFee = cfg.kind === 'exam' ? cfg.examFee : 0;
    if (state.cr >= examFee + 600 || hasAnyShelfStock(state)) {
      promoteRank(state, false);
    }
  }

  // 設備投資: shelf, store, print, reactor を余裕があるときのみ
  const casualPriority: FacilityId[] = ['shelf', 'print', 'store', 'reactor'];
  for (const facId of casualPriority) {
    const fac = FACILITIES.find((f) => f.id === facId);
    if (!fac || isFacilityLocked(state, fac)) continue;
    const lv = state.lv[facId] || 0;
    if (lv >= fac.costs.length) continue;
    if (facId === 'store' && lv >= 8) continue;
    if (facId === 'reactor' && lv >= 3) continue;
    const cost = fac.costs[lv];
    const minMargin = Math.max(1200, cost * 1.8);
    if (state.cr >= cost + minMargin) {
      upgradeFacility(state, facId, false);
    }
  }

  // 在庫整理（0個スロット除去）
  cleanupZeroInventory(state);

  // 単純リビルド: すでに手持ちでリビルド可能なものを1段階ずつ加工
  const rebuildable = ITEMS.filter(
    (item) =>
      item.rebuild &&
      isRebuildUnlocked(state, item.id) &&
      (state.inv[item.id] || 0) >= getRebuildCost(state, item.id)
  ).sort((a, b) => a.sellPrice - b.sellPrice);

  for (const item of rebuildable) {
    if (state.en < getRebuildEnergyCost(state, item.id)) continue;
    const k = getRebuildCost(state, item.id);
    if ((state.inv[item.id] || 0) < k) continue;
    const outId = item.rebuild!.to;
    if (!ensureStorageSlot(state, outId)) continue;
    const mode = state.lv.print > 0 ? 'all' : 1;
      if (mode === 'all') {
      rebuildItem(state, item.id, 'all', false, rng);
    } else {
      while (
        (state.inv[item.id] || 0) >= getRebuildCost(state, item.id) &&
        state.en >= getRebuildEnergyCost(state, item.id) &&
        ensureStorageSlot(state, outId)
      ) {
        if (!rebuildItem(state, item.id, 1, false, rng).ok) break;
      }
    }
  }

  // 市場仕入れ: 解放されているshopアイテムから予算内でバランスよく買う（在庫過多なら控える）
  const shopCandidates = ITEMS.filter((item) => canBuyFromMarket(state, item))
    .sort((a, b) => b.buyPrice - a.buyPrice);

  const desiredTotalStock = state.shelf.length * 16;
  const currentTotalStock = getTotalAllStock(state);
  const budget = currentTotalStock >= desiredTotalStock ? 0 : Math.floor(state.cr * 0.65);
  let spent = 0;
  // 高価すぎず買えるものを上から最大3〜4種選ぶ
  for (const item of shopCandidates) {
    if (spent >= budget) break;
    if (getTotalOwned(state, item.id) >= 16) continue;
    const price = getCurrentBuyPrice(state, item.id);
    if (price > state.cr * 0.45 && state.cr > 500) continue;
    const stock = getMarketStock(state, item);
    if (stock <= 0) continue;
    const targetBuy = Math.min(stock, Math.max(2, Math.floor((budget - spent) / Math.max(1, price) / 2)));
    const want = Math.min(targetBuy, 12);
    if (want <= 0) continue;
    const bought = tryBuyShopItem(state, item.id, want);
    if (bought > 0) {
      spent += bought * price;
    }
  }
  // もし1個も買えておらず棚も空なら買える最安のものを買う（資金もなければゴミ回収）
  if (!hasAnyShelfStock(state) && Object.values(state.inv).every((q) => q <= 0)) {
    const cheapest = [...shopCandidates].reverse().find((it) => getMarketStock(state, it) > 0);
    if (cheapest) {
      const price = getCurrentBuyPrice(state, cheapest.id);
      const qty = Math.min(getMarketStock(state, cheapest), Math.floor(state.cr / price));
      if (qty > 0) tryBuyShopItem(state, cheapest.id, qty);
    }
    while (state.en >= SCAVENGE_CONFIG.energyCost && getTotalAllStock(state) < 4) {
      if (!scavengeJunk(state, false, rng).ok) break;
    }
  }

  // もしリビルド解放済みの素材が棚に残っていたら下ろして次日の加工に回す
  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (!slot.id) continue;
    const item = getItem(slot.id);
    if (item?.rebuild && isRebuildUnlocked(state, item.id) && slot.q >= getRebuildCost(state, item.id)) {
      if (getStorageUsed(state) < getStorageCapacity(state) || item.id in state.inv) {
        removeShelfSlot(state, i, true, false);
      }
    }
  }

  // 棚配置: 空き棚または在庫0棚に、倉庫にある売価の高い順（またはリビルド未解放品）をセット
  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (slot.id !== null && slot.q > 0) continue;
    const candidates = Object.entries(state.inv)
      .filter(([id, q]) => q > 0 && !isOnShelf(state, id))
      .sort((a, b) => {
        const ia = getItem(a[0])!;
        const ib = getItem(b[0])!;
        return ib.sellPrice - ia.sellPrice;
      });
    if (candidates.length > 0) {
      setShelfSlot(state, i, candidates[0][0], true);
    }
  }
}

// =============================================================================
// 2. Standard Strategy (標準プレイヤー)
// =============================================================================
function scoreShelfItemStandard(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const price = getCurrentPrice(state, itemId);
  const turnover = getTurnover(state, item.genre) * item.turnoverRate;
  let score = price * Math.pow(turnover, 0.7);
  if (item.rebuild && !isRebuildUnlocked(state, itemId)) {
    score *= 1.6; // リビルド解放のため優先陳列
  }
  return score;
}

function prepStandard(state: GameState, stats: { salvageDispatches: number }, rng: RngFn): void {
  if (canBuyInterstellarRoute(state)) {
    purchaseInterstellarRoute(state, false);
    return;
  }

  // 1. サルベージドック受け取り
  claimAllDockItems(state);
  cleanupZeroInventory(state);

  // 2. 借金返済・ランク昇格
  if (state.phase === 1) {
    if (state.cr >= state.debt + 500) {
      repayDebt(state, true, false);
    } else if (state.cr >= 2200) {
      repayDebt(state, false, false);
    }
  }

  if (canPromoteToNextRank(state)) {
    const cfg = PHASE_CONFIG[state.phase];
    const examFee = cfg.kind === 'exam' ? cfg.examFee : 0;
    if (state.cr >= examFee + Math.min(1500, examFee * 0.15) || hasAnyShelfStock(state)) {
      promoteRank(state, false);
    }
  }

  // 3. 設備投資（全設備をバランスよく）
  const reserveForOps = Math.min(40000, 400 * Math.pow(2, state.phase - 1));
  const facTargets: { id: FacilityId; maxLv: number; minPhase: PhaseNumber }[] = [
    { id: 'shelf', maxLv: 2, minPhase: 1 },
    { id: 'store', maxLv: 3, minPhase: 1 },
    { id: 'print', maxLv: 1, minPhase: 2 },
    { id: 'reactor', maxLv: 2, minPhase: 2 },
    { id: 'mkt', maxLv: 2, minPhase: 5 },
    { id: 'drone', maxLv: 1, minPhase: 4 },
    { id: 'scan', maxLv: 2, minPhase: 3 },
    { id: 'shelf', maxLv: 4, minPhase: 3 },
    { id: 'salvage', maxLv: 2, minPhase: 3 },
    { id: 'store', maxLv: 10, minPhase: 3 },
    { id: 'mkt', maxLv: 3, minPhase: 5 },
    { id: 'scan', maxLv: 3, minPhase: 5 },
    { id: 'reactor', maxLv: 5, minPhase: 5 },
    { id: 'salvage', maxLv: 3, minPhase: 6 },
    { id: 'massProd', maxLv: 2, minPhase: 7 },
    { id: 'massProd', maxLv: 3, minPhase: 8 },
    { id: 'store', maxLv: 16, minPhase: 6 },
  ];

  for (const target of facTargets) {
    if (state.phase < target.minPhase) continue;
    const fac = FACILITIES.find((f) => f.id === target.id);
    if (!fac || isFacilityLocked(state, fac)) continue;
    const lv = state.lv[target.id] || 0;
    if (lv >= target.maxLv || lv >= fac.costs.length) continue;
    const cost = fac.costs[lv];
    if (state.cr >= cost + Math.min(reserveForOps, cost * 0.5)) {
      upgradeFacility(state, target.id, false);
    }
  }

  // 4. サルベージ派遣 (Phase 3+)
  if (state.phase >= SALVAGE_CONFIG.unlockPhase && state.lv.salvage > 0) {
    const maxSlots = Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage);
    const preferredZones: SalvageZoneId[] = ['deepRuin', 'derelictResearch', 'nearbyDebris'];
    while (state.salvageMissions.length < maxSlots) {
      const zone = preferredZones.find(
        (z) => state.lv.salvage >= SALVAGE_CONFIG.zones[z].unlockFacilityLevel
      );
      if (!zone) break;
      const cost = getCurrentSalvageDispatchCost(state, zone);
      if (state.cr < cost + Math.min(reserveForOps, 2000)) break;
      if (dispatchSalvage(state, zone).ok) {
        stats.salvageDispatches += 1;
      } else {
        break;
      }
    }
  }

  // 5. 定期行商
  if (state.trader.route) {
    const traderItems = ITEMS.filter((item) => canBuyFromTrader(state, item)).sort((a, b) => {
      const da = state.disc[a.id] ? 0 : 1;
      const db = state.disc[b.id] ? 0 : 1;
      if (da !== db) return db - da;
      return getCurrentPrice(state, b.id) - getCurrentPrice(state, a.id);
    });
    for (const item of traderItems) {
      const stock = getTraderStock(state, item);
      const buyPrice = getCurrentTraderPrice(state, item.id);
      const want = state.disc[item.id] ? Math.min(stock, 3) : Math.min(stock, 4);
      if (want > 0 && state.cr >= buyPrice * want + 300 && ensureStorageSlot(state, item.id)) {
        buyTraderItem(state, item.id, want, false);
      }
    }
  }

  // 6. 朝イチ自動仕入れの設定（150個解放した有力ショップ品）
  for (const item of ITEMS) {
    if (item.source === 'shop' && isMorningAutoUnlocked(state, item.id)) {
      if (!state.autoMorning[item.id] && (!item.rebuild || isRebuildUnlocked(state, item.id))) {
        // 既にリビルド素材としてではなく直接棚に置く主力のみ、あるいは高回転品
        if (item.turnoverRate >= 1.0 && !item.rebuild) {
          toggleMorningAuto(state, item.id);
          setMorningAutoTargetQty(state, item.id, 30);
        }
      }
    }
  }

  // 7. リビルド可能な素材が棚にあれば一旦倉庫に回収
  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (!slot.id) continue;
    const item = getItem(slot.id);
    if (item?.rebuild && isRebuildUnlocked(state, item.id)) {
      if (getStorageUsed(state) < getStorageCapacity(state) || item.id in state.inv) {
        removeShelfSlot(state, i, true, false);
      }
    }
  }

  // 8. 既存在庫のリビルド（未発見生成・高付加価値優先）
  const tryRebuildAllStandard = () => {
    let progressed = true;
    while (progressed && state.en > 0) {
      progressed = false;
      const candidates = ITEMS.filter((item) => {
        if (!item.rebuild || !isRebuildUnlocked(state, item.id)) return false;
        const k = getRebuildCost(state, item.id);
        const enCost = getRebuildEnergyCost(state, item.id);
        return (state.inv[item.id] || 0) >= k && state.en >= enCost;
      }).sort((a, b) => {
        const undiscA = !state.disc[a.rebuild!.to] || (a.rebuild!.mutation && !state.disc[a.rebuild!.mutation.itemId]) ? 1 : 0;
        const undiscB = !state.disc[b.rebuild!.to] || (b.rebuild!.mutation && !state.disc[b.rebuild!.mutation.itemId]) ? 1 : 0;
        if (undiscA !== undiscB) return undiscB - undiscA;
        const gainA = (getCurrentPrice(state, a.rebuild!.to) - getCurrentPrice(state, a.id) * getRebuildCost(state, a.id)) / getRebuildEnergyCost(state, a.id);
        const gainB = (getCurrentPrice(state, b.rebuild!.to) - getCurrentPrice(state, b.id) * getRebuildCost(state, b.id)) / getRebuildEnergyCost(state, b.id);
        return gainB - gainA;
      });

      for (const item of candidates) {
        const outId = item.rebuild!.to;
        const mutId = item.rebuild!.mutation?.itemId;
        if (!ensureStorageSlot(state, outId)) continue;
        if (mutId && !ensureStorageSlot(state, mutId)) continue;
        const res = rebuildItem(state, item.id, 1, false, rng);
        if (res.ok) {
          progressed = true;
          break;
        }
      }
    }
  };
  tryRebuildAllStandard();

  // 9. 市場仕入れ＋素材仕入れリビルド
  const shopItems = ITEMS.filter((item) => canBuyFromMarket(state, item));
  // 未発見優先、次に利益効率
  const rankedBuys = [...shopItems].sort((a, b) => {
    const undiscA = !state.disc[a.id] ? 1 : 0;
    const undiscB = !state.disc[b.id] ? 1 : 0;
    if (undiscA !== undiscB) return undiscB - undiscA;

    const unlockNeedA = a.rebuild && !isRebuildUnlocked(state, a.id) ? 1 : 0;
    const unlockNeedB = b.rebuild && !isRebuildUnlocked(state, b.id) ? 1 : 0;
    if (unlockNeedA !== unlockNeedB) return unlockNeedB - unlockNeedA;

    const newsScoreA = getCurrentPrice(state, a.id) / getCurrentBuyPrice(state, a.id);
    const newsScoreB = getCurrentPrice(state, b.id) / getCurrentBuyPrice(state, b.id);
    const valA = a.sellPrice * newsScoreA * getTurnover(state, a.genre);
    const valB = b.sellPrice * newsScoreB * getTurnover(state, b.genre);
    return valB - valA;
  });

  for (const item of rankedBuys) {
    const stock = getMarketStock(state, item);
    if (stock <= 0) continue;
    const buyPrice = getCurrentBuyPrice(state, item.id);
    if (state.cr < buyPrice) continue;
    // 未解放なら目標数まで、そうでなければリビルドできる分＋販売分
    if (!state.disc[item.id] || (item.rebuild && !isRebuildUnlocked(state, item.id))) {
      const need = Math.max(1, (item.rebuild?.unlockSold ?? 15) - getSoldCount(state, item.id) - getTotalOwned(state, item.id));
      const qty = Math.min(stock, need, 12);
      if (qty > 0) tryBuyShopItem(state, item.id, qty);
    } else {
      const cap = state.phase <= 2 ? 12 : state.phase <= 5 ? 20 : 30;
      const need = cap - getTotalOwned(state, item.id);
      if (need <= 0) continue;
      const qty = Math.min(stock, need, Math.floor((state.cr * 0.4) / buyPrice));
      if (qty > 0) tryBuyShopItem(state, item.id, qty);
    }
  }

  // 仕入れた分で再度リビルド
  tryRebuildAllStandard();

  // 序盤の余剰EN（リビルド用空き枠を残す）や資金難時は無料のゴミ回収を活用
  if (
    (state.phase <= 3 && countFreeStorage(state) >= 2) ||
    (state.cr < 300 && getTotalAllStock(state) === 0)
  ) {
    let scavengeTries = 0;
    while (
      state.en >= SCAVENGE_CONFIG.energyCost &&
      scavengeTries < 2 &&
      (countFreeStorage(state) >= 2 || (state.cr < 300 && getTotalAllStock(state) === 0))
    ) {
      if (!scavengeJunk(state, false, rng).ok) break;
      scavengeTries += 1;
    }
  }

  // 卸売解放済み高利益商品があれば補充
  for (const item of ITEMS) {
    if (!isWholesaleUnlocked(state, item.id)) continue;
    if (item.sellPrice <= item.wholesalePrice * 1.4) continue;
    const want = Math.min(20, Math.floor((state.cr * 0.25) / item.wholesalePrice));
    if (want > 0 && getTotalOwned(state, item.id) < 15) {
      tryBuyWholesaleSafe(state, item.id, want);
    }
  }

  // 10. 棚配置（未解放優先＋高スコア順に空き枠を埋める・入れ替える）
  // 在庫0の棚を整理
  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id && state.shelf[i].q <= 0) {
      removeShelfSlot(state, i, true, false);
    }
  }

  const allDisplayCandidates = Object.entries(state.inv)
    .filter(([, q]) => q > 0)
    .map(([id]) => id)
    .filter((id) => !isOnShelf(state, id))
    .sort((a, b) => scoreShelfItemStandard(state, b) - scoreShelfItemStandard(state, a));

  // 既存棚より明らかに高いスコアのものがあれば入れ替え、または空き棚を埋める
  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id === null && allDisplayCandidates.length > 0) {
      const nextId = allDisplayCandidates.shift()!;
      setShelfSlot(state, i, nextId, true);
    }
  }

  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (!slot.id || allDisplayCandidates.length === 0) continue;
    const currItem = getItem(slot.id);
    if (currItem?.rebuild && !isRebuildUnlocked(state, currItem.id)) continue; // 解禁待ちは維持
    const bestCandidate = allDisplayCandidates[0];
    if (scoreShelfItemStandard(state, bestCandidate) > scoreShelfItemStandard(state, slot.id) * 1.35) {
      if (getStorageUsed(state) < getStorageCapacity(state) || bestCandidate in state.inv) {
        allDisplayCandidates.shift();
        setShelfSlot(state, i, bestCandidate, true);
      }
    }
  }
}

// =============================================================================
// 3. Optimal Strategy (最適化寄り)
// =============================================================================
function getOptimalRebuildProfitPerEn(state: GameState, item: ItemDef): number {
  if (!item.rebuild) return -Infinity;
  const k = getRebuildCost(state, item.id);
  const enCost = getRebuildEnergyCost(state, item.id);
  if (enCost <= 0) return -Infinity;

  const target = getItem(item.rebuild.to);
  if (!target) return -Infinity;
  const mutItem = item.rebuild.mutation ? getItem(item.rebuild.mutation.itemId) : null;
  const mutProb = mutItem ? getMutationProbability(state, item.id) : 0;

  const bonusMultiplier = 1 + getMassProdBonusChance(state);
  const expectedOutPrice =
    bonusMultiplier *
    ((1 - mutProb) * getCurrentPrice(state, target.id) +
      (mutItem ? mutProb * getCurrentPrice(state, mutItem.id) : 0));

  // 市場買値または現在売値の基準でコストを評価
  const unitInputCost =
    item.source === 'shop' ? getCurrentBuyPrice(state, item.id) : getCurrentPrice(state, item.id);

  // 副産物期待値も少し加味
  const byproductBonus = 25;
  const netProfit = expectedOutPrice + byproductBonus - unitInputCost * k;
  return netProfit / enCost;
}

function scoreShelfItemOptimal(state: GameState, itemId: string, needDex: boolean): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const price = getCurrentPrice(state, itemId);
  const turnover = getTurnover(state, item.genre) * item.turnoverRate;
  const satPenalty = Math.max(0.4, 1 - (state.sat[item.genre] || 0) * 0.004);
  let score = price * Math.pow(turnover, 0.75) * satPenalty;

  // 図鑑目標達成前はリビルド解放待ちアイテム（派生先が未発見）を確実に棚に上げる
  if (item.rebuild && !isRebuildUnlocked(state, itemId)) {
    const targetUndiscovered = !state.disc[item.rebuild.to];
    if (needDex && targetUndiscovered) {
      return 1_000_000 + score;
    }
    score *= needDex ? 4.0 : 2.0;
  }
  // 既に上位へ加工できる手持ち素材の直売は避ける（EN余りが無い場合以外）
  if (item.rebuild && isRebuildUnlocked(state, itemId) && state.en >= getRebuildEnergyCost(state, itemId)) {
    score *= 0.25;
  }
  return score;
}

function prepOptimal(state: GameState, stats: { salvageDispatches: number }, rng: RngFn): void {
  if (canBuyInterstellarRoute(state)) {
    purchaseInterstellarRoute(state, false);
    return;
  }

  claimAllDockItems(state);
  cleanupZeroInventory(state);

  // 1. 借金返済: Phase 1は運転資金が確保できているなら積極的に返済（または一括完済）
  if (state.phase === 1) {
    if (state.cr >= state.debt + 600) {
      repayDebt(state, true, false);
    } else if (state.cr >= 1800 && getTotalAllStock(state) >= 8) {
      repayDebt(state, false, false);
    } else if (state.cr >= 2500) {
      repayDebt(state, false, false);
    }
  }

  // 2. 昇格: 必要資金＋最低運転資金が確保できたら即昇格
  if (canPromoteToNextRank(state)) {
    const cfg = PHASE_CONFIG[state.phase];
    const examFee = cfg.kind === 'exam' ? cfg.examFee : 0;
    const minReserve = Math.min(10000, Math.max(300, examFee * 0.08));
    if (state.cr >= examFee + minReserve || hasAnyShelfStock(state)) {
      promoteRank(state, false);
    }
  }

  // 現在の昇格目標における図鑑必要数と資金目標チェック
  const currCfg = getEffectivePhaseConfig(state);
  const requiredDisc = currCfg.kind === 'exam' ? currCfg.requiredDiscovered : 0;
  const needDex = getDiscoveredCount(state) < requiredDisc;
  const savingForPromotion =
    (currCfg.kind === 'exam' &&
      state.total >= currCfg.requiredTotalSales &&
      getDiscoveredCount(state) >= currCfg.requiredDiscovered &&
      state.cr < currCfg.examFee + 500) ||
    (currCfg.kind === 'buyout' && state.cr >= currCfg.routePrice * 0.55);

  // 3. 設備投資: ROIの高い順に積極投資（昇格・買収直前の資金貯め中は温存）
  const operatingReserve =
    state.phase === 1 ? 500 : state.phase === 2 ? 1500 : state.phase <= 4 ? 6000 : 18000;

  // 倉庫が逼迫している場合は優先して拡張
  if (countFreeStorage(state) <= 1) {
    const storeFac = FACILITIES.find((f) => f.id === 'store');
    if (storeFac && !isFacilityLocked(state, storeFac)) {
      const lv = state.lv.store || 0;
      if (lv < storeFac.costs.length && state.cr >= storeFac.costs[lv] + 400) {
        upgradeFacility(state, 'store', false);
      }
    }
  }

  const optimalFacPlan: { id: FacilityId; maxLv: number; minPhase: PhaseNumber; minCrMult: number }[] = [
    { id: 'shelf', maxLv: 1, minPhase: 1, minCrMult: 1.3 },
    { id: 'store', maxLv: 1, minPhase: 1, minCrMult: 1.4 },
    { id: 'print', maxLv: 1, minPhase: 2, minCrMult: 1.15 },
    { id: 'shelf', maxLv: 3, minPhase: 2, minCrMult: 1.2 },
    { id: 'store', maxLv: 4, minPhase: 2, minCrMult: 1.4 },
    { id: 'mkt', maxLv: 2, minPhase: 5, minCrMult: 1.2 },
    { id: 'drone', maxLv: 1, minPhase: 4, minCrMult: 1.2 },
    { id: 'scan', maxLv: 2, minPhase: 3, minCrMult: 1.25 },
    { id: 'reactor', maxLv: 3, minPhase: 2, minCrMult: 1.3 },
    { id: 'shelf', maxLv: 4, minPhase: 3, minCrMult: 1.2 },
    { id: 'salvage', maxLv: 2, minPhase: 3, minCrMult: 1.3 },
    { id: 'mkt', maxLv: 3, minPhase: 5, minCrMult: 1.2 },
    { id: 'scan', maxLv: 3, minPhase: 5, minCrMult: 1.2 },
    { id: 'reactor', maxLv: 5, minPhase: 5, minCrMult: 1.3 },
    { id: 'salvage', maxLv: 3, minPhase: 5, minCrMult: 1.3 },
    { id: 'massProd', maxLv: 2, minPhase: 7, minCrMult: 1.3 },
    { id: 'massProd', maxLv: 3, minPhase: 8, minCrMult: 1.3 },
    { id: 'store', maxLv: 20, minPhase: 3, minCrMult: 1.4 },
  ];

  if (!savingForPromotion) {
    for (const step of optimalFacPlan) {
      if (state.phase < step.minPhase) continue;
      const fac = FACILITIES.find((f) => f.id === step.id);
      if (!fac || isFacilityLocked(state, fac)) continue;
      const lv = state.lv[step.id] || 0;
      if (lv >= step.maxLv || lv >= fac.costs.length) continue;
      if (step.id === 'store' && countFreeStorage(state) >= 4 && lv >= 4) continue;
      const cost = fac.costs[lv];
      if (state.cr >= Math.max(cost * step.minCrMult, cost + operatingReserve)) {
        upgradeFacility(state, step.id, false);
      }
    }
  }

  // スキャナは常にON（mutOff = false）にして高単価変異を狙う
  if (state.mutOff && state.lv.scan > 0) {
    toggleFacilitySwitch(state, 'scan');
  }

  // 4. サルベージフル活用 (Phase 3+)
  if (state.phase >= SALVAGE_CONFIG.unlockPhase && state.lv.salvage > 0) {
    const news = getCurrentNews(state);
    const isDiscount = (news.salvageCostMultiplier ?? 1) < 1;
    const maxSlots = Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage);
    const zones: SalvageZoneId[] = ['deepRuin', 'derelictResearch', 'nearbyDebris'];
    while (state.salvageMissions.length < maxSlots) {
      // まだf_base1/base2で未発見があればnearbyDebris/derelictResearchも活用、基本は最高宙域
      const zone = zones.find(
        (z) => state.lv.salvage >= SALVAGE_CONFIG.zones[z].unlockFacilityLevel
      );
      if (!zone) break;
      const cost = getCurrentSalvageDispatchCost(state, zone);
      if (state.cr >= cost + (isDiscount ? 500 : operatingReserve * 0.4)) {
        if (dispatchSalvage(state, zone).ok) {
          stats.salvageDispatches += 1;
        } else {
          break;
        }
      } else {
        break;
      }
    }
  }

  // 5. 定期行商フル活用
  if (state.trader.route) {
    const traderItems = ITEMS.filter((item) => canBuyFromTrader(state, item)).sort((a, b) => {
      const undiscA = !state.disc[a.id] ? 1 : 0;
      const undiscB = !state.disc[b.id] ? 1 : 0;
      if (undiscA !== undiscB) return undiscB - undiscA;
      return getCurrentPrice(state, b.id) - getCurrentPrice(state, a.id);
    });
    for (const item of traderItems) {
      const stock = getTraderStock(state, item);
      const price = getCurrentTraderPrice(state, item.id);
      const profitRatio = getCurrentPrice(state, item.id) / Math.max(1, price);
      if (state.disc[item.id] && profitRatio < 1.1 && !item.rebuild) continue;
      const want = Math.min(stock, Math.floor((state.cr * 0.5) / price));
      if (want > 0 && ensureStorageSlot(state, item.id)) {
        buyTraderItem(state, item.id, want, false);
      }
    }
  }

  // 6. 既にリビルド解放済みの素材を棚から下ろす
  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (!slot.id) continue;
    const item = getItem(slot.id);
    if (item?.rebuild && isRebuildUnlocked(state, item.id)) {
      removeFromShelfIfPresent(state, item.id);
    }
  }

  // 7. 未発見図鑑・リビルドチェーン優先でショップ仕入れ＋999卸売仕入れ
  const news = getCurrentNews(state);

  // (a) まず未発見のショップ品・リビルド先が未発見の素材を購入
  const discoveryBuyTargets = ITEMS.filter((item) => {
    if (!canBuyFromMarket(state, item)) return false;
    if (!state.disc[item.id]) return true;
    if (item.rebuild && !isRebuildUnlocked(state, item.id)) return true;
    if (item.rebuild && isRebuildUnlocked(state, item.id)) {
      const target = getItem(item.rebuild.to);
      if (target && !state.disc[target.id]) return true;
      if (item.rebuild.mutation && !state.disc[item.rebuild.mutation.itemId]) return true;
    }
    return false;
  }).sort((a, b) => getCurrentBuyPrice(state, a.id) - getCurrentBuyPrice(state, b.id));

  for (const item of discoveryBuyTargets) {
    if (!needDex && state.disc[item.id]) continue;
    const stock = getMarketStock(state, item);
    if (stock <= 0) continue;
    const price = getCurrentBuyPrice(state, item.id);
    if (state.cr < price) continue;
    if (!state.disc[item.id] || (item.rebuild && !isRebuildUnlocked(state, item.id))) {
      const need = Math.max(
        1,
        (item.rebuild?.unlockSold ?? 15) - getSoldCount(state, item.id) - getTotalOwned(state, item.id)
      );
      const qty = Math.min(stock, need);
      if (qty > 0 && state.cr >= price * qty) {
        tryBuyShopItem(state, item.id, qty);
      }
    } else if (needDex) {
      const k = getRebuildCost(state, item.id);
      const qty = Math.min(stock, k * 2);
      if (qty > 0 && state.cr >= price * qty) {
        tryBuyShopItem(state, item.id, qty);
      }
    }
  }

  // (b) 利益/ENが最も高いリビルド用の素材を仕入れる（ENに見合う分）
  const profitableRebuildSources = ITEMS.filter((item) => {
    if (!item.rebuild || !isRebuildUnlocked(state, item.id)) return false;
    if (!canBuyFromMarket(state, item) && !isWholesaleUnlocked(state, item.id)) return false;
    return getOptimalRebuildProfitPerEn(state, item) > 0;
  }).sort((a, b) => getOptimalRebuildProfitPerEn(state, b) - getOptimalRebuildProfitPerEn(state, a));

  let estRemainingEn = state.en;
  for (const src of profitableRebuildSources) {
    if (estRemainingEn < getRebuildEnergyCost(state, src.id)) continue;
    const k = getRebuildCost(state, src.id);
    const enCost = getRebuildEnergyCost(state, src.id);
    const maxCrafts = Math.floor(estRemainingEn / enCost);
    const alreadyOwned = state.inv[src.id] || 0;
    const neededMats = Math.max(0, maxCrafts * k - alreadyOwned);
    if (neededMats > 0) {
      if (isWholesaleUnlocked(state, src.id)) {
        const bought = tryBuyWholesaleSafe(state, src.id, Math.min(neededMats, 60));
        estRemainingEn -= Math.floor((alreadyOwned + bought) / k) * enCost;
      } else if (canBuyFromMarket(state, src)) {
        const stock = getMarketStock(state, src);
        const bought = tryBuyShopItem(state, src.id, Math.min(neededMats, stock));
        estRemainingEn -= Math.floor((alreadyOwned + bought) / k) * enCost;
      }
    } else {
      estRemainingEn -= Math.floor(alreadyOwned / k) * enCost;
    }
  }

  // 8. リビルド実行（未発見優先 & 利益/EN効率順）
  let rebuiltAny = true;
  let rebuildGuard = 0;
  while (rebuiltAny && state.en > 0 && rebuildGuard < 400) {
    rebuiltAny = false;
    rebuildGuard += 1;

    const candidates = ITEMS.filter((item) => {
      if (!item.rebuild || !isRebuildUnlocked(state, item.id)) return false;
      const k = getRebuildCost(state, item.id);
      const enCost = getRebuildEnergyCost(state, item.id);
      return (state.inv[item.id] || 0) >= k && state.en >= enCost;
    }).sort((a, b) => {
      // 未発見ターゲット（特に図鑑が足りない時、または変異ボーナスニュース時）を優先
      const mutBonusA = news.mutationBonus[a.genre] ?? 0;
      const mutBonusB = news.mutationBonus[b.genre] ?? 0;
      const undiscA =
        (!state.disc[a.rebuild!.to] ? 2 : 0) +
        (a.rebuild!.mutation && !state.disc[a.rebuild!.mutation.itemId] ? 1 + (mutBonusA > 0 ? 2 : 0) : 0);
      const undiscB =
        (!state.disc[b.rebuild!.to] ? 2 : 0) +
        (b.rebuild!.mutation && !state.disc[b.rebuild!.mutation.itemId] ? 1 + (mutBonusB > 0 ? 2 : 0) : 0);
      if (needDex && undiscA !== undiscB) return undiscB - undiscA;
      return getOptimalRebuildProfitPerEn(state, b) - getOptimalRebuildProfitPerEn(state, a);
    });

    for (const item of candidates) {
      const outId = item.rebuild!.to;
      const mutId = item.rebuild!.mutation?.itemId;
      if (!ensureStorageSlot(state, outId)) continue;
      if (mutId && !ensureStorageSlot(state, mutId)) continue;
      if (rebuildItem(state, item.id, 1, false, rng).ok) {
        rebuiltAny = true;
        break;
      }
    }
  }

  // 余剰ENが余っている序盤（リビルド用空き枠を確保した上）または資金不足時は無料のゴミ回収で無料在庫を確保
  if (
    state.en >= SCAVENGE_CONFIG.energyCost &&
    ((state.phase <= 3 && countFreeStorage(state) >= 2) ||
      (state.cr < 300 && !hasAnyShelfStock(state)))
  ) {
    let scavengeTries = 0;
    while (
      state.en >= SCAVENGE_CONFIG.energyCost &&
      scavengeTries < 2 &&
      (countFreeStorage(state) >= 2 || (state.cr < 300 && !hasAnyShelfStock(state)))
    ) {
      if (!scavengeJunk(state, false, rng).ok) break;
      scavengeTries += 1;
    }
  }

  // 9. 余剰CRで卸売（999解放品）と好調ジャンルのショップ品を追加仕入れして棚を厚くする（在庫過多時は節約）
  const wholesaleCandidates = ITEMS.filter(
    (item) =>
      isWholesaleUnlocked(state, item.id) &&
      getCurrentPrice(state, item.id) > item.wholesalePrice * 1.15
  ).sort((a, b) => {
    const scoreA = (getCurrentPrice(state, a.id) - a.wholesalePrice) * getTurnover(state, a.genre) * a.turnoverRate;
    const scoreB = (getCurrentPrice(state, b.id) - b.wholesalePrice) * getTurnover(state, b.genre) * b.turnoverRate;
    return scoreB - scoreA;
  });

  const maxTotalStockOptimal = Math.max(30, state.shelf.length * 25);
  if (!savingForPromotion && getTotalAllStock(state) < maxTotalStockOptimal) {
    for (const item of wholesaleCandidates.slice(0, 4)) {
      if (getTotalOwned(state, item.id) >= 25) continue;
      const want = Math.min(25 - getTotalOwned(state, item.id), Math.floor((state.cr * 0.3) / item.wholesalePrice));
      if (want > 0) {
        tryBuyWholesaleSafe(state, item.id, want);
      }
    }

    // 通常の市場仕入れでも利益・回転率の高いものを購入（ニュース倍率・飽和低を優先）
    const directBuyCandidates = ITEMS.filter((item) => canBuyFromMarket(state, item))
      .filter((item) => getMarketStock(state, item) > 0)
      .sort((a, b) => {
        const profitA = (getCurrentPrice(state, a.id) - getCurrentBuyPrice(state, a.id)) * getTurnover(state, a.genre) * a.turnoverRate;
        const profitB = (getCurrentPrice(state, b.id) - getCurrentBuyPrice(state, b.id)) * getTurnover(state, b.genre) * b.turnoverRate;
        return profitB - profitA;
      });

    for (const item of directBuyCandidates.slice(0, 5)) {
      if (getTotalAllStock(state) >= maxTotalStockOptimal) break;
      if (getTotalOwned(state, item.id) >= 25) continue;
      const buyPrice = getCurrentBuyPrice(state, item.id);
      if (getCurrentPrice(state, item.id) <= buyPrice) continue;
      const stock = getMarketStock(state, item);
      const want = Math.min(stock, 25 - getTotalOwned(state, item.id), Math.floor((state.cr * 0.35) / buyPrice));
      if (want > 0) {
        tryBuyShopItem(state, item.id, want);
      }
    }
  }

  // 10. 自動補充設定:
  // (a) 999解放した高利益上位2品にリアルタイム自動補充ON（買収貯蓄中は新規購入控えるためOFFのまま）
  for (const item of wholesaleCandidates.slice(0, 2)) {
    if (isRealtimeAutoUnlocked(state, item.id) && !state.autoRealtime[item.id]) {
      toggleRealtimeAuto(state, item.id);
      setRealtimeAutoTargetQty(state, item.id, 30);
    }
  }
  // 買収貯蓄中は自動補充を止めて現金化を優先
  if (savingForPromotion) {
    for (const id of Object.keys(state.autoRealtime)) {
      if (state.autoRealtime[id]) toggleRealtimeAuto(state, id);
    }
    for (const id of Object.keys(state.autoMorning)) {
      if (state.autoMorning[id]) toggleMorningAuto(state, id);
    }
  }
  // (b) 150解放した高速回転ショップ品で、リビルド元として使わないものに朝イチ自動ON
  if (!savingForPromotion) {
    for (const item of ITEMS) {
      if (
        item.source === 'shop' &&
        isMorningAutoUnlocked(state, item.id) &&
        !state.autoMorning[item.id] &&
        (!item.rebuild || getOptimalRebuildProfitPerEn(state, item) <= 0) &&
        item.turnoverRate >= 1.1
      ) {
        toggleMorningAuto(state, item.id);
        setMorningAutoTargetQty(state, item.id, 30);
      }
    }
  }

  // 11. 棚最適化: ジャンル分散と期待売上を両立
  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id && state.shelf[i].q <= 0) {
      removeShelfSlot(state, i, true, false);
    }
  }

  // 棚の全品目を一旦検討し、現在のインベントリから上位を選ぶ
  const shelfPool = new Set<string>();
  for (const [id, q] of Object.entries(state.inv)) {
    if (q > 0) shelfPool.add(id);
  }
  for (const slot of state.shelf) {
    if (slot.id && slot.q > 0) shelfPool.add(slot.id);
  }

  // ジャンル重複に軽いペナルティを与えつつ上位を選出
  const picked: string[] = [];
  const genreCounts: Record<GenreId, number> = { food: 0, med: 0, arm: 0, gad: 0 };
  const poolArr = [...shelfPool];

  while (picked.length < state.shelf.length && poolArr.length > 0) {
    poolArr.sort((a, b) => {
      const ia = getItem(a)!;
      const ib = getItem(b)!;
      const divA = 1 / (1 + 0.15 * genreCounts[ia.genre]);
      const divB = 1 / (1 + 0.15 * genreCounts[ib.genre]);
      return scoreShelfItemOptimal(state, b, needDex) * divB - scoreShelfItemOptimal(state, a, needDex) * divA;
    });
    const best = poolArr.shift()!;
    picked.push(best);
    const bItem = getItem(best);
    if (bItem) genreCounts[bItem.genre] += 1;
  }

  // 既存の棚をクリアして再配置（枠不足にならないよう順番に）
  if (picked.length > 0) {
    for (let i = 0; i < state.shelf.length; i += 1) {
      if (state.shelf[i].id && !picked.includes(state.shelf[i].id!)) {
        removeShelfSlot(state, i, true, false);
      }
    }
    for (let i = 0; i < state.shelf.length; i += 1) {
      if (state.shelf[i].id) continue;
      const next = picked.find((id) => !isOnShelf(state, id));
      if (!next) break;
      setShelfSlot(state, i, next, true);
    }
  }
}



function runSimulation(strategy: StrategyName, seed: number): SimRunResult {
  const rng = createMulberry32(seed);
  const state = createDefaultState();

  const phaseDays: Record<PhaseNumber, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
    7: 0,
    8: 0,
  };

  let firstRebuildUnlockDay: number | null = null;
  let firstMorningAutoUnlockDay: number | null = null;
  let firstCompleteAnalysisDay: number | null = null;
  let softlockCount = 0;
  const stats = { salvageDispatches: 0 };

  const checkUnlocks = (dayNum: number) => {
    if (
      firstRebuildUnlockDay === null &&
      ITEMS.some((item) => item.rebuild && isRebuildUnlocked(state, item.id))
    ) {
      firstRebuildUnlockDay = dayNum;
    }
    if (
      firstMorningAutoUnlockDay === null &&
      ITEMS.some((item) => isMorningAutoUnlocked(state, item.id))
    ) {
      firstMorningAutoUnlockDay = dayNum;
    }
    if (
      firstCompleteAnalysisDay === null &&
      ITEMS.some((item) => isItemAnalysisComplete(state, item.id))
    ) {
      firstCompleteAnalysisDay = dayNum;
    }
  };

  const pickRestock = (s: GameState): string | null => {
    const candidates = Object.entries(s.inv)
      .filter(([id, q]) => q > 0 && !isOnShelf(s, id))
      .sort((a, b) => {
        if (strategy === 'optimal') {
          return scoreShelfItemOptimal(s, b[0], false) - scoreShelfItemOptimal(s, a[0], false);
        }
        if (strategy === 'standard') {
          return scoreShelfItemStandard(s, b[0]) - scoreShelfItemStandard(s, a[0]);
        }
        return (getItem(b[0])?.sellPrice ?? 0) - (getItem(a[0])?.sellPrice ?? 0);
      });
    return candidates[0]?.[0] ?? null;
  };

  for (let iter = 0; iter < MAX_SIM_DAYS; iter += 1) {
    if (strategy === 'casual') {
      prepCasual(state, rng);
    } else if (strategy === 'standard') {
      prepStandard(state, stats, rng);
    } else {
      prepOptimal(state, stats, rng);
    }

    checkUnlocks(state.day);

    if (state.end) {
      break;
    }

    if (isSoftlocked(state)) {
      softlockCount += 1;
    }

    const activePhase = state.phase;
    phaseDays[activePhase] += 1;

    const summary = runBusinessDayWithRestock(state, rng, pickRestock);
    const finishedDay = summary?.finishedDay ?? state.day - 1;
    checkUnlocks(finishedDay);

    if (state.day > MAX_SIM_DAYS) {
      // 365日目の営業終了後にクリア条件を満たしていれば買収判定だけ確認
      if (canBuyInterstellarRoute(state)) {
        if (strategy === 'casual') prepCasual(state, rng);
        else if (strategy === 'standard') prepStandard(state, stats, rng);
        else prepOptimal(state, stats, rng);
      }
      break;
    }
  }

  const morningAutoUnlockedCount = ITEMS.filter((item) =>
    isMorningAutoUnlocked(state, item.id)
  ).length;
  const completeAnalysisCount = ITEMS.filter((item) =>
    isItemAnalysisComplete(state, item.id)
  ).length;

  return {
    strategy,
    seed,
    cleared: state.end,
    clearDay: state.end ? state.day : null,
    endDay: state.end ? state.day : MAX_SIM_DAYS,
    finalPhase: state.phase,
    finalCr: Math.round(state.cr),
    finalTotal: Math.round(state.total),
    finalDiscovered: getDiscoveredCount(state),
    phaseDays,
    firstRebuildUnlockDay,
    firstMorningAutoUnlockDay,
    firstCompleteAnalysisDay,
    morningAutoUnlockedCount,
    completeAnalysisCount,
    salvageDispatches: stats.salvageDispatches,
    softlockCount,
  };
}

function avg(nums: readonly (number | null)[]): string {
  const valid = nums.filter((n): n is number => n !== null);
  if (valid.length === 0) return '-';
  const sum = valid.reduce((a, b) => a + b, 0);
  return `${(sum / valid.length).toFixed(1)}日${valid.length < nums.length ? ` (${valid.length}/${nums.length})` : ''}`;
}

function formatResultsReport(strategy: StrategyName, runs: readonly SimRunResult[]): string {
  const lines: string[] = [];
  lines.push(`\n==================== [${strategy.toUpperCase()}] ====================`);

  const clearDays = runs.map((r) => r.clearDay);
  const allCleared = runs.every((r) => r.cleared);
  if (allCleared) {
    lines.push(
      `クリア到達日数: 平均 ${avg(clearDays)} (各シード: ${runs.map((r) => `s${r.seed}=${r.clearDay}日`).join(', ')})`
    );
  } else {
    lines.push(
      `クリア到達日数: 未到達あり (平均=${avg(clearDays)} | ${runs
        .map((r) =>
          r.cleared
            ? `s${r.seed}=Clear(${r.clearDay}日)`
            : `s${r.seed}=P${r.finalPhase}(365日: CR=${r.finalCr.toLocaleString()}, 売上=${r.finalTotal.toLocaleString()}, 図鑑=${r.finalDiscovered})`
        )
        .join(' / ')})`
    );
  }

  const phaseAvgStr = ([1, 2, 3, 4, 5, 6, 7, 8] as const)
    .map((p) => {
      const vals = runs.map((r) => r.phaseDays[p]);
      const reachedRuns = runs.filter((r) => r.finalPhase >= p || r.phaseDays[p] > 0);
      if (reachedRuns.length === 0) return `P${p}: -`;
      const mean = vals.reduce((a, b) => a + b, 0) / runs.length;
      return `P${p}: ${mean.toFixed(1)}日`;
    })
    .join(' | ');
  lines.push(`フェーズ別滞在日数(3シード平均): ${phaseAvgStr}`);

  lines.push(
    `初回解禁日(平均): リビルド=${avg(runs.map((r) => r.firstRebuildUnlockDay))} / 朝イチ自動=${avg(
      runs.map((r) => r.firstMorningAutoUnlockDay)
    )} / 完全解析(999)=${avg(runs.map((r) => r.firstCompleteAnalysisDay))}`
  );

  const avgNum = (fn: (r: SimRunResult) => number) =>
    (runs.reduce((s, r) => s + fn(r), 0) / runs.length).toFixed(1);
  const totalSoftlocks = runs.reduce((s, r) => s + r.softlockCount, 0);

  lines.push(
    `終了時点平均: 図鑑=${avgNum((r) => r.finalDiscovered)}/${ITEMS.length} | 朝イチ自動解放=${avgNum(
      (r) => r.morningAutoUnlockedCount
    )}種 | 999完全解析=${avgNum((r) => r.completeAnalysisCount)}種 | サルベージ派遣=${avgNum(
      (r) => r.salvageDispatches
    )}回 | ソフトロック=${totalSoftlocks}回`
  );

  return lines.join('\n');
}

test('バランスシミュレーション: 3戦略×3シードの通しプレイ計測', () => {
  const strategies: StrategyName[] = ['casual', 'standard', 'optimal'];
  const allResults: Record<StrategyName, SimRunResult[]> = {
    casual: [],
    standard: [],
    optimal: [],
  };

  for (const strategy of strategies) {
    for (const seed of SEEDS) {
      const res = runSimulation(strategy, seed);
      allResults[strategy].push(res);
    }
  }

  for (const strategy of strategies) {
    console.log(formatResultsReport(strategy, allResults[strategy]));
  }

  // 健全性アサーション
  for (const strategy of strategies) {
    assert.equal(allResults[strategy].length, SEEDS.length);
    for (const run of allResults[strategy]) {
      assert.ok(run.finalTotal > 0, `${strategy} seed=${run.seed} should generate sales`);
      assert.ok(run.finalDiscovered >= 4, `${strategy} seed=${run.seed} should discover items`);
    }
  }

  for (const run of allResults.standard) {
    assert.ok(
      run.finalPhase >= 4,
      `standard seed=${run.seed} expected Phase >= 4, got Phase ${run.finalPhase}`
    );
  }

  for (const run of allResults.optimal) {
    assert.ok(
      run.finalPhase >= 4,
      `optimal seed=${run.seed} expected Phase >= 4, got Phase ${run.finalPhase}`
    );
  }

  // 決定論性の検証（同一シード再実行で一致）
  const replay = runSimulation('optimal', SEEDS[0]);
  assert.deepEqual(replay, allResults.optimal[0]);
});
