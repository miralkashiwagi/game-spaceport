/**
 * 借金返済・星間ゲート5段階修復・設備/自動生産解禁に関する派生値計算（DOM非依存）。
 */
import {
  BONUS_BANQUET_CONFIG,
  DEBT_CONFIG,
  GATE_CONFIG,
  GATE_STAGES,
  SALVAGE_CONFIG,
  SHOP_CONFIG,
  TRADER_CONFIG,
} from '../../config/balance.ts';
import {
  AUTO_PRODUCERS,
  ITEMS,
  getAutoProducer,
  getFacility,
  getItem,
} from '../../data/registry.ts';
import { formatNumber } from '../../shared/format.ts';
import type {
  AutoProducerId,
  FacilityId,
  GameState,
  GatePartRequirement,
  GateStage,
  GateStageDef,
  ItemDef,
  ModalStatRow,
  TraderRoute,
} from '../../types.ts';
import { getDiscoveredCount, getTotalOwnedCount } from './inventory.ts';
import { getTraderRouteLabel, isShopUnlocked } from './market.ts';
import { isSalvageZoneUnlocked } from './salvage.ts';

export interface GatePartStatus {
  readonly index: number;
  readonly requirement: GatePartRequirement;
  readonly label: string;
  readonly delivered: number;
  readonly owned: number;
  readonly current: number;
  readonly required: number;
  readonly remaining: number;
  readonly deliverable: number;
  readonly deliveredComplete: boolean;
  readonly fulfilled: boolean;
  readonly matchingItemIds: readonly string[];
}

export interface GateRepairProgressInfo {
  readonly mode: 'debt' | 'gate' | 'complete';
  readonly pct: number;
  readonly ready: boolean;
  readonly badge: string;
  readonly summary: string;
  readonly callout: string | null;
  readonly calloutTone: 'default' | 'subtle' | null;
  readonly gateStage: GateStage;
  readonly nextStage: GateStageDef | null;
  readonly requiredCredits: number;
  readonly creditsPaidAmount: number;
  readonly creditsPaid: boolean;
  readonly remainingCredits: number;
  readonly creditsReady: boolean;
  readonly parts: readonly GatePartStatus[];
  readonly partsReady: boolean;
}

export interface DebtDeadlineStatus {
  readonly dueDay: number;
  readonly isOverdue: boolean;
  readonly daysRemaining: number;
}

export interface DebtRepaySummary {
  readonly total: number;
  readonly debt: number;
  readonly paid: number;
  readonly partialStep: number;
  readonly canPartial: boolean;
  readonly canFull: boolean;
  readonly dueDay: number;
  readonly isOverdue: boolean;
  readonly daysRemaining: number;
  readonly overdueDeductionRate: number;
  readonly overdueInterestRate: number;
  readonly overdueDeductionPct: number;
  readonly overdueInterestPct: number;
  readonly overdueInterestCap: number;
  readonly todayEarlyBonusTp: number;
  readonly maxEarlyBonusTp: number;
}

export function getAutoProducerPrice(id: AutoProducerId): number {
  const producer = getAutoProducer(id);
  if (!producer) return 0;
  return producer.baseCost;
}

export function getAutoProducerMaxCount(state: GameState, id: AutoProducerId): number {
  const producer = getAutoProducer(id);
  if (!producer) return 0;
  if (!state.debtCleared && producer.maxCountWhileInDebt !== undefined) {
    return producer.maxCountWhileInDebt;
  }
  return producer.maxCount;
}

export function isAutoProducerUnlocked(state: GameState, id: AutoProducerId): boolean {
  const producer = getAutoProducer(id);
  if (!producer) return false;
  return state.gateStage >= producer.requiredGateStage;
}

export function isFacilityLevelUnlocked(
  state: GameState,
  facilityId: FacilityId,
  nextLv: number
): boolean {
  const facility = getFacility(facilityId);
  if (!facility) return false;
  if (!Number.isInteger(nextLv) || nextLv < 1 || nextLv > facility.costs.length) return false;
  if (facility.requiresDebtCleared && !state.debtCleared) return false;
  return true;
}

export function getMatchingItemIdsForGatePart(part: GatePartRequirement): string[] {
  if (part.kind === 'specific') {
    return [part.itemId];
  }
  return ITEMS.filter(
    (item) =>
      item.rebuild === null &&
      item.sellPrice >= part.minSellPrice &&
      (!part.genre || item.genre === part.genre) &&
      !(
        part.excludeMutationKinds &&
        item.mutationKind &&
        part.excludeMutationKinds.includes(item.mutationKind)
      )
  )
    .sort((a, b) => a.sellPrice - b.sellPrice || a.id.localeCompare(b.id))
    .map((item) => item.id);
}

export function getGatePartRequirementStatus(
  state: GameState,
  stage: Exclude<GateStage, 0>
): GatePartStatus[] {
  const stageDef = GATE_STAGES.find((entry) => entry.stage === stage);
  if (!stageDef) return [];

  const isCurrentTargetStage = state.debtCleared && state.gateStage < 5 && stage === state.gateStage + 1;

  return stageDef.parts.map((part, index) => {
    const rawDelivered = isCurrentTargetStage ? (state.gateRepair?.partsDelivered?.[index] ?? 0) : 0;
    const delivered = Math.max(
      0,
      Math.min(part.qty, Math.floor(Number.isFinite(rawDelivered) ? rawDelivered : 0))
    );
    const matchingItemIds = getMatchingItemIdsForGatePart(part);
    let owned = 0;
    for (const itemId of matchingItemIds) {
      owned += getTotalOwnedCount(state, itemId);
    }
    const remaining = Math.max(0, part.qty - delivered);
    const deliverable = Math.min(owned, remaining);
    const current = delivered + owned;
    const deliveredComplete = delivered >= part.qty;
    const fulfilled = part.kind === 'category' ? deliveredComplete : current >= part.qty;

    return {
      index,
      requirement: part,
      label: part.label,
      delivered,
      owned,
      current,
      required: part.qty,
      remaining,
      deliverable,
      deliveredComplete,
      fulfilled,
      matchingItemIds,
    };
  });
}

export function getDebtDeadlineStatus(state: GameState): DebtDeadlineStatus {
  return {
    dueDay: state.debtDueDay,
    isOverdue: !state.debtCleared && state.debt > 0 && state.day > state.debtDueDay,
    daysRemaining: Math.max(0, state.debtDueDay - state.day),
  };
}

export function getDebtRepaySummary(state: GameState): DebtRepaySummary {
  const { dueDay, isOverdue, daysRemaining } = getDebtDeadlineStatus(state);
  const debt = Math.max(0, state.debt);
  const paid = Math.max(0, DEBT_CONFIG.total - debt);
  const partialStep = Math.min(DEBT_CONFIG.partialRepayStep, debt);
  return {
    total: DEBT_CONFIG.total,
    debt,
    paid,
    partialStep,
    canPartial: debt > 0 && state.cr >= partialStep,
    canFull: debt > 0 && state.cr >= debt,
    dueDay,
    isOverdue,
    daysRemaining,
    overdueDeductionRate: DEBT_CONFIG.overdueDeductionRate,
    overdueInterestRate: DEBT_CONFIG.overdueInterestRate,
    overdueDeductionPct: Math.round(DEBT_CONFIG.overdueDeductionRate * 100),
    overdueInterestPct: Math.round(DEBT_CONFIG.overdueInterestRate * 100),
    overdueInterestCap: DEBT_CONFIG.overdueInterestDailyCap,
    todayEarlyBonusTp: getEarlyRepayBonusTp(state.day, dueDay),
    maxEarlyBonusTp: DEBT_CONFIG.earlyRepayBonusTiers[0].bonusTp,
  };
}

export function getEarlyRepayBonusTp(
  repaidDay: number,
  dueDay: number = DEBT_CONFIG.dueDay
): number {
  if (repaidDay > dueDay) return 0;
  const daysRemaining = dueDay - repaidDay;
  for (const tier of DEBT_CONFIG.earlyRepayBonusTiers) {
    if (daysRemaining >= tier.minDaysRemaining) {
      return tier.bonusTp;
    }
  }
  return 0;
}

export function getGatePartialPayStep(requiredCredits: number): number {
  return Math.max(1000, Math.round(requiredCredits * GATE_CONFIG.partialPayRatio));
}

export interface BonusBanquetItemStatus {
  readonly itemId: string;
  readonly itemName: string;
  readonly sourceLabel: string;
  readonly delivered: boolean;
  readonly owned: number;
  readonly deliverable: boolean;
}

export interface BonusBanquetProgressInfo {
  readonly unlocked: boolean;
  readonly cleared: boolean;
  readonly requiredCredits: number;
  readonly creditsPaidAmount: number;
  readonly creditsPaid: boolean;
  readonly remainingCredits: number;
  readonly partialPayAmount: number;
  readonly items: readonly BonusBanquetItemStatus[];
  readonly allItemsDelivered: boolean;
  readonly hasDeliverableItems: boolean;
  readonly readyToComplete: boolean;
}

export function getBonusBanquetProgress(state: GameState): BonusBanquetProgressInfo {
  const banquet = state.bonusProgress?.banquet;
  const unlocked =
    state.end === true &&
    (state.seenStories.includes(BONUS_BANQUET_CONFIG.unlockStoryId) || Boolean(banquet));
  const cleared = Boolean(banquet?.cleared);
  const requiredCredits = BONUS_BANQUET_CONFIG.cost;
  const rawPaid =
    typeof banquet?.paid === 'number' && Number.isFinite(banquet.paid)
      ? Math.floor(banquet.paid)
      : 0;
  const creditsPaidAmount = cleared
    ? requiredCredits
    : Math.max(0, Math.min(requiredCredits, rawPaid));
  const creditsPaid = creditsPaidAmount >= requiredCredits;
  const remainingCredits = Math.max(0, requiredCredits - creditsPaidAmount);
  const partialPayAmount = Math.min(BONUS_BANQUET_CONFIG.partialPayStep, remainingCredits);

  const items: BonusBanquetItemStatus[] = BONUS_BANQUET_CONFIG.requiredItems.map((req) => {
    const delivered = cleared || Boolean(banquet?.delivered?.[req.itemId]);
    const owned = getTotalOwnedCount(state, req.itemId);
    const deliverable = !delivered && owned >= 1;
    return {
      itemId: req.itemId,
      itemName: getItem(req.itemId)?.name ?? req.itemId,
      sourceLabel: req.sourceLabel,
      delivered,
      owned,
      deliverable,
    };
  });

  const allItemsDelivered = items.every((it) => it.delivered);
  const hasDeliverableItems = items.some((it) => it.deliverable);
  const readyToComplete = creditsPaid && allItemsDelivered;

  return {
    unlocked,
    cleared,
    requiredCredits,
    creditsPaidAmount,
    creditsPaid,
    remainingCredits,
    partialPayAmount,
    items,
    allItemsDelivered,
    hasDeliverableItems,
    readyToComplete,
  };
}

export function getGateRepairProgress(state: GameState): GateRepairProgressInfo {
  if (!state.debtCleared && state.debt > 0) {
    const pct = Math.min(
      100,
      Math.max(0, Math.round(((DEBT_CONFIG.total - state.debt) / DEBT_CONFIG.total) * 100))
    );
    const { dueDay, isOverdue, daysRemaining } = getDebtDeadlineStatus(state);
    const overduePct = Math.round(DEBT_CONFIG.overdueDeductionRate * 100);
    const interestPct = Math.round(DEBT_CONFIG.overdueInterestRate * 100);
    const interestCap = DEBT_CONFIG.overdueInterestDailyCap.toLocaleString();
    const canFullRepay = state.cr >= state.debt;
    const ready = state.cr >= Math.min(DEBT_CONFIG.partialRepayStep, state.debt);
    const canShowRepayCallout =
      !canFullRepay &&
      state.debt === DEBT_CONFIG.total &&
      state.day >= DEBT_CONFIG.repayCalloutMinDay &&
      state.cr >= Math.min(DEBT_CONFIG.partialRepayStep, state.debt) + DEBT_CONFIG.repayCalloutBuffer;
    const callout = canFullRepay
      ? '完済可能!'
      : isOverdue
        ? '期日超過中'
        : canShowRepayCallout
          ? '返済可能'
          : null;
    const calloutTone =
      canFullRepay || isOverdue ? 'default' : canShowRepayCallout ? 'subtle' : null;
    const summary = isOverdue
      ? `借金残 ${state.debt.toLocaleString()}CR（期日超過中・売上${overduePct}%自動天引き＋日利${interestPct}%・上限${interestCap}CRの延滞利息）`
      : `借金残 ${state.debt.toLocaleString()}CR（返済期日：Day ${dueDay} / 残り${daysRemaining}日）`;

    return {
      mode: 'debt',
      pct,
      ready,
      badge: '借金返済',
      summary,
      callout,
      calloutTone,
      gateStage: 0,
      nextStage: null,
      requiredCredits: state.debt,
      creditsPaidAmount: 0,
      creditsPaid: false,
      remainingCredits: state.debt,
      creditsReady: canFullRepay,
      parts: [],
      partsReady: true,
    };
  }

  if (state.gateStage >= 5) {
    const disc = getDiscoveredCount(state);
    const banquet = getBonusBanquetProgress(state);
    const hasBanquetDeliverable =
      banquet.unlocked && !banquet.cleared && banquet.hasDeliverableItems;
    return {
      mode: 'complete',
      pct: 100,
      ready: false,
      badge: 'GATE 100%',
      summary: `図鑑 ${disc}/${ITEMS.length}`,
      callout: hasBanquetDeliverable ? '納品可能' : null,
      calloutTone: hasBanquetDeliverable ? 'subtle' : null,
      gateStage: 5,
      nextStage: null,
      requiredCredits: 0,
      creditsPaidAmount: 0,
      creditsPaid: false,
      remainingCredits: 0,
      creditsReady: true,
      parts: [],
      partsReady: true,
    };
  }

  const currentPct = state.gateStage * 20;
  const nextStageNum = (state.gateStage + 1) as Exclude<GateStage, 0>;
  const nextStage = GATE_STAGES.find((entry) => entry.stage === nextStageNum) ?? null;
  const parts = getGatePartRequirementStatus(state, nextStageNum);
  const partsReady = parts.every((part) => part.fulfilled);
  const hasDeliverableParts = parts.some((part) => part.deliverable > 0);
  const requiredCredits = nextStage?.cost ?? 0;
  const creditsPaidAmount = Math.max(
    0,
    Math.min(requiredCredits, Math.floor(state.gateRepair?.creditsPaid ?? 0))
  );
  const creditsPaid = creditsPaidAmount >= requiredCredits;
  const remainingCredits = Math.max(0, requiredCredits - creditsPaidAmount);
  const creditsReady = creditsPaid || state.cr >= remainingCredits;
  const ready = Boolean(nextStage) && creditsReady && partsReady;
  const callout = ready ? '修復可能!' : hasDeliverableParts ? '納品可能' : null;
  const calloutTone = ready ? 'default' : hasDeliverableParts ? 'subtle' : null;

  return {
    mode: 'gate',
    pct: currentPct,
    ready,
    badge: `GATE ${currentPct}%`,
    summary: nextStage
      ? ready
        ? `${nextStage.name} 修復可能!`
        : `次: ${nextStage.name} (${nextStage.repairPercent}%)`
      : 'ゲート修復',
    callout,
    calloutTone,
    gateStage: state.gateStage,
    nextStage,
    requiredCredits,
    creditsPaidAmount,
    creditsPaid,
    remainingCredits,
    creditsReady,
    parts,
    partsReady,
  };
}

const rebuildParentByTargetId = new Map<string, ItemDef>();
for (const item of ITEMS) {
  if (!item.rebuild) continue;
  if (!rebuildParentByTargetId.has(item.rebuild.to)) {
    rebuildParentByTargetId.set(item.rebuild.to, item);
  }
  for (const mutId of item.rebuild.mutationIds ?? []) {
    if (!rebuildParentByTargetId.has(mutId)) {
      rebuildParentByTargetId.set(mutId, item);
    }
  }
}

export function getRootBaseItemForGatePart(itemId: string): ItemDef | null {
  let current = getItem(itemId);
  if (!current) return null;
  const visited = new Set<string>([current.id]);
  while (true) {
    const parent = rebuildParentByTargetId.get(current.id);
    if (!parent || visited.has(parent.id)) {
      return current;
    }
    visited.add(parent.id);
    current = parent;
  }
}

function getGatePartRootSourceLabel(item: ItemDef): string {
  if (item.source === 'shop') {
    return SHOP_CONFIG.find((shop) => shop.id === item.shopId)?.name ?? '常設店舗';
  }
  if (item.source === 'salvage') {
    if (item.route === 'f1' || item.route === 'f2' || item.route === 'f3') {
      return `サルベージ（${SALVAGE_CONFIG.zones[item.route].name}）`;
    }
    return 'サルベージ';
  }
  if (item.source === 'trader') {
    const route: TraderRoute = item.route === 'e2' ? 'e2' : 'e1';
    return `定期行商（${getTraderRouteLabel(route)}）`;
  }
  if (item.source === 'producer') {
    const producer = AUTO_PRODUCERS.find((entry) => entry.outputItemIds.includes(item.id));
    return producer ? `自動生産（${producer.name}）` : '自動生産ユニット';
  }
  if (item.source === 'byproduct') {
    return '失敗副産物 / 回収ドローン';
  }
  return 'リビルド';
}

export interface GatePartSourceHint {
  readonly partName: string;
  readonly source: string;
}

function isGatePartRootSourceUnlocked(state: GameState, rootItem: ItemDef): boolean {
  if (rootItem.source === 'shop') {
    return rootItem.shopId !== null && isShopUnlocked(state, rootItem.shopId);
  }
  if (rootItem.source === 'salvage') {
    return rootItem.route === 'f1' || rootItem.route === 'f2' || rootItem.route === 'f3'
      ? isSalvageZoneUnlocked(state, rootItem.route)
      : true;
  }
  if (rootItem.source === 'trader') {
    return (
      Boolean(state.traderBeacon) &&
      (rootItem.route !== 'e2' || state.gateStage >= TRADER_CONFIG.e2UnlockGateStage)
    );
  }
  if (rootItem.source === 'producer') {
    const producer = AUTO_PRODUCERS.find((entry) => entry.outputItemIds.includes(rootItem.id));
    return producer ? (state.autoProducers[producer.id] || 0) > 0 : true;
  }
  return true;
}

export function getUndiscoveredGatePartSourceHintEntries(state: GameState): GatePartSourceHint[] {
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate') return [];

  const entries: GatePartSourceHint[] = [];
  const seen = new Set<string>();
  for (const part of progress.parts) {
    if (part.requirement.kind !== 'specific') continue;
    if (part.deliveredComplete || part.remaining <= 0) continue;
    for (const itemId of part.matchingItemIds) {
      const rootItem = getRootBaseItemForGatePart(itemId);
      if (!rootItem) continue;
      if (Boolean(state.disc[itemId]) && isGatePartRootSourceUnlocked(state, rootItem)) {
        continue;
      }
      const source = getGatePartRootSourceLabel(rootItem);
      const key = `${part.label}\0${source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ partName: part.label, source });
    }
  }
  return entries;
}

export function buildGateCompleteStats(state: GameState): ModalStatRow[] {
  const disc = getDiscoveredCount(state);
  const banquet = getBonusBanquetProgress(state);
  let topItemName = 'なし';
  let topSoldQty = 0;
  for (const [id, qty] of Object.entries(state.sold)) {
    if (qty > topSoldQty) {
      topSoldQty = qty;
      topItemName = getItem(id)?.name ?? id;
    }
  }

  const stats: ModalStatRow[] = [
    { label: '修復完了までの日数', value: `${formatNumber(state.clearDay ?? state.day)} 日` },
    { label: '累計リビルド回数', value: `${formatNumber(state.totalRebuilds)} 回` },
    {
      label: '一番売った看板商品',
      value: topSoldQty > 0 ? `${topItemName}（${formatNumber(topSoldQty)}個）` : 'なし',
      wrap: true,
    },
    { label: '総売上', value: `${formatNumber(state.total)} CR` },
    { label: '図鑑コンプリート', value: `${disc} / ${ITEMS.length} 種` },
  ];
  if (banquet.cleared) {
    stats.push({
      label: '記念バッジ',
      value: `🏅 ${BONUS_BANQUET_CONFIG.badgeLabel}`,
      wrap: true,
    });
  }
  return stats;
}
