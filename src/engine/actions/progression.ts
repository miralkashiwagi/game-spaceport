/**
 * 借金返済および星間ゲート5段階修復アクション（DOM非依存）。
 */
import { BONUS_BANQUET_CONFIG, DEBT_CONFIG } from '../../config/balance.ts';
import { ITEMS, getItem } from '../../data/registry.ts';
import { getDebtDroneEarlyClearLine, getStoryBeat } from '../../data/stories.ts';
import { formatCr } from '../../shared/format.ts';
import type {
  ActionResult,
  BonusBanquetDeliverActionResult,
  BonusBanquetPayActionResult,
  BonusBanquetProgress,
  DebtRepayActionResult,
  GameState,
  GateDeliverActionResult,
  GatePaymentActionResult,
} from '../../types.ts';
import { cleanupZeroInventory } from '../inventory.ts';
import {
  getBonusBanquetProgress,
  getEarlyRepayBonusTp,
  getGatePartialPayStep,
  getGateRepairProgress,
  getMarketDailyStock,
  getShelfSlotByItemId,
  getTotalOwnedCount,
  getTraderCycleDays,
} from '../selectors.ts';
import { applyMarketStockGrowth } from '../shops.ts';
import { appendLog } from '../state.ts';
import { getGateStageStoryId, markStorySeen } from '../stories.ts';

export function completeDebtRepayment(
  state: GameState,
  repaidDay: number
): { earlyBonusGranted: boolean; bonusTp: number } {
  const prevDailyStock = getMarketDailyStock(state);
  state.debt = 0;
  state.debtCleared = true;
  applyMarketStockGrowth(state, prevDailyStock);
  if (state.debtRepaidOnDay === null) {
    state.debtRepaidOnDay = repaidDay;
  }

  let earlyBonusGranted = false;
  let bonusTp = 0;
  if (!state.debtEarlyBonusClaimed && repaidDay <= state.debtDueDay) {
    bonusTp = getEarlyRepayBonusTp(repaidDay, state.debtDueDay);
    if (bonusTp > 0) {
      state.dayWorkshopTp += bonusTp;
      state.debtEarlyBonusClaimed = true;
      earlyBonusGranted = true;
      appendLog(
        state,
        `早期完済ボーナス！ Day ${repaidDay} 完済により工房EXP +${bonusTp} を獲得（営業終了時に集計）`,
        'unl'
      );
    }
  }

  markStorySeen(state, 'debt_cleared');
  appendLog(state, '借金完済！正規ショップ認可＆星間ゲート修復プロジェクト解禁', 'unl');
  return { earlyBonusGranted, bonusTp };
}

export function repayDebt(
  state: GameState,
  amountOrPayAll: number | boolean,
  isRunning = false
): DebtRepayActionResult {
  if (isRunning || state.debtCleared || state.debt <= 0) return { ok: false };

  const amount =
    typeof amountOrPayAll === 'boolean'
      ? amountOrPayAll
        ? state.debt
        : Math.min(DEBT_CONFIG.partialRepayStep, state.debt)
      : Math.min(state.debt, Math.max(0, Math.floor(amountOrPayAll)));

  if (amount <= 0) return { ok: false };
  if (state.cr < amount) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= amount;
  state.debt = Math.max(0, state.debt - amount);

  if (state.debt === 0) {
    const { earlyBonusGranted, bonusTp } = completeDebtRepayment(state, state.day);
    const lines = [
      ...(earlyBonusGranted
        ? [
            `早期完済ボーナス達成（Day ${state.day} / 期日 Day ${state.debtDueDay}）：工房EXP +${bonusTp} を獲得しました！（営業終了時に工房レベルへ集計）`,
          ]
        : []),
      '「星間ゲート修復プロジェクト」が解禁されました。',
      '市場の仕入れ枠が拡大しました。',
      '資金と代替リビルド品を集めて、全5段階のゲート修復に挑みましょう！',
    ];
    return {
      ok: true,
      repaidAmount: amount,
      remainingDebt: state.debt,
      cleared: true,
      modal: {
        title: '借金完済 ― 正規ショップ認可',
        story: getStoryBeat('debt_cleared'),
        ...(earlyBonusGranted
          ? {
              dialogue: {
                speaker: 'debtDrone' as const,
                text: getDebtDroneEarlyClearLine(bonusTp),
              },
            }
          : {}),
        lines,
      },
    };
  }

  appendLog(state, `借金返済: −${formatCr(amount)} CR（残債 ${formatCr(state.debt)} CR）`, 'sys');
  return {
    ok: true,
    toast: `借金を ${formatCr(amount)} CR 返済しました`,
    repaidAmount: amount,
    remainingDebt: state.debt,
    cleared: false,
  };
}

function consumeGatePartsFromStorageFirst(
  state: GameState,
  itemIds: readonly string[],
  requiredQty: number
): void {
  let remaining = requiredQty;

  // Pass 1: 倉庫から優先消費
  for (const itemId of itemIds) {
    if (remaining <= 0) break;
    const invQty = state.inv[itemId] || 0;
    if (invQty <= 0) continue;
    const take = Math.min(invQty, remaining);
    state.inv[itemId] = invQty - take;
    cleanupZeroInventory(state, itemId);
    remaining -= take;
  }

  // Pass 2: 足りなければ棚から消費
  for (const itemId of itemIds) {
    if (remaining <= 0) break;
    const shelfSlot = getShelfSlotByItemId(state, itemId);
    if (!shelfSlot || shelfSlot.q <= 0) continue;
    const take = Math.min(shelfSlot.q, remaining);
    shelfSlot.q -= take;
    remaining -= take;
  }
}

export function payGateRepairCredits(
  state: GameState,
  amountOrPayAll: number | boolean = true,
  isRunning = false
): GatePaymentActionResult {
  if (isRunning || !state.debtCleared || state.gateStage >= 5) return { ok: false };
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate' || !progress.nextStage) return { ok: false };

  if (progress.creditsPaid) {
    return { ok: false, toast: '修復費用はすでに支払い済みです' };
  }

  const payAmount =
    typeof amountOrPayAll === 'boolean'
      ? amountOrPayAll
        ? progress.remainingCredits
        : Math.min(getGatePartialPayStep(progress.requiredCredits), progress.remainingCredits)
      : Math.min(progress.remainingCredits, Math.max(0, Math.floor(amountOrPayAll)));

  if (payAmount <= 0) return { ok: false };
  if (state.cr < payAmount) {
    return {
      ok: false,
      toast: `修復資金が不足しています（必要: ${formatCr(payAmount)} CR）`,
    };
  }

  state.cr -= payAmount;
  const nextPaid = Math.min(progress.requiredCredits, progress.creditsPaidAmount + payAmount);
  state.gateRepair.creditsPaid = nextPaid;
  const nextRemaining = Math.max(0, progress.requiredCredits - nextPaid);

  appendLog(
    state,
    nextRemaining > 0
      ? `ゲート修復費用支払い: ${progress.nextStage.name}（−${formatCr(payAmount)} CR / 残 ${formatCr(nextRemaining)} CR）`
      : `ゲート修復費用完納: ${progress.nextStage.name}（−${formatCr(payAmount)} CR）`,
    'sys'
  );
  return {
    ok: true,
    toast:
      nextRemaining > 0
        ? `修復費用 ${formatCr(payAmount)} CR を支払いました（残り ${formatCr(nextRemaining)} CR）`
        : `修復費用（計 ${formatCr(progress.requiredCredits)} CR）を完納しました`,
    paidAmount: payAmount,
    remainingCredits: nextRemaining,
    completed: nextRemaining === 0,
  };
}

export function deliverGateRepairPart(
  state: GameState,
  partIndex: number,
  isRunning = false
): GateDeliverActionResult {
  if (isRunning || !state.debtCleared || state.gateStage >= 5) return { ok: false };
  if (!Number.isInteger(partIndex) || partIndex < 0) return { ok: false };
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate' || !progress.nextStage) return { ok: false };

  const partStatus = progress.parts[partIndex];
  if (!partStatus) return { ok: false };

  if (partStatus.deliveredComplete) {
    return { ok: false, toast: `${partStatus.label}はすでに納品完了しています` };
  }
  if (partStatus.deliverable <= 0) {
    return { ok: false, toast: `${partStatus.label}の所持在庫がありません` };
  }

  const deliverQty = partStatus.deliverable;
  consumeGatePartsFromStorageFirst(state, partStatus.matchingItemIds, deliverQty);
  const nextDeliveredList = progress.parts.map((p) => p.delivered);
  nextDeliveredList[partIndex] = partStatus.delivered + deliverQty;
  state.gateRepair.partsDelivered = nextDeliveredList;

  const nextDelivered = nextDeliveredList[partIndex];
  appendLog(
    state,
    `ゲート修復パーツ納品: ${partStatus.label} ×${deliverQty}（${nextDelivered}/${partStatus.required}）`,
    'sys'
  );
  const toast =
    nextDelivered >= partStatus.required
      ? `${partStatus.label} の納品が完了しました（${nextDelivered}/${partStatus.required}）`
      : `${partStatus.label} を ${deliverQty}個 納品しました（${nextDelivered}/${partStatus.required}）`;
  return {
    ok: true,
    toast,
    partIndex,
    partLabel: partStatus.label,
    deliveredQty: deliverQty,
    deliveredTotal: nextDelivered,
    requiredQty: partStatus.required,
    completed: nextDelivered >= partStatus.required,
  };
}

export function repairGateStage(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !state.debtCleared || state.gateStage >= 5) return { ok: false };
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate' || !progress.nextStage) return { ok: false };

  if (!progress.creditsReady) {
    return {
      ok: false,
      toast: `修復資金が不足しています（必要: ${formatCr(progress.remainingCredits)} CR）`,
    };
  }
  if (!progress.partsReady) {
    return { ok: false, toast: '必要な代替パーツが不足しています' };
  }

  const nextStage = progress.nextStage;
  if (!progress.creditsPaid) {
    state.cr -= progress.remainingCredits;
  }
  for (const partStatus of progress.parts) {
    if (partStatus.remaining > 0) {
      consumeGatePartsFromStorageFirst(state, partStatus.matchingItemIds, partStatus.remaining);
    }
  }

  const prevDailyStock = getMarketDailyStock(state);
  state.gateStage = nextStage.stage;
  if (state.traderBeacon && state.trader.nextArrivalDay > 0) {
    const nextCycleDays = getTraderCycleDays(state);
    const maxNextArrivalDay = state.day + nextCycleDays;
    if (state.trader.nextArrivalDay > maxNextArrivalDay) {
      state.trader.nextArrivalDay = maxNextArrivalDay;
    }
  }
  state.gateRepair = { creditsPaid: 0, partsDelivered: [] };
  applyMarketStockGrowth(state, prevDailyStock);
  const storyId = getGateStageStoryId(nextStage.stage);
  markStorySeen(state, storyId);

  if (nextStage.stage === 5) {
    state.end = true;
    state.clearDay = state.day;
    appendLog(state, '星間ゲート再起動（100%）を達成！星間航路が開通しました！', 'unl');

    let topItemName = 'なし';
    let topSoldQty = 0;
    for (const [id, qty] of Object.entries(state.sold)) {
      if (qty > topSoldQty) {
        topSoldQty = qty;
        topItemName = getItem(id)?.name ?? id;
      }
    }

    return {
      ok: true,
      modal: {
        title: `星間ゲート再起動（100%）― ${nextStage.name}`,
        celebration: 'ending',
        story: getStoryBeat(storyId),
        stats: [
          { label: '修復完了までの日数', value: `${state.day} 日` },
          { label: '累計リビルド回数', value: `${state.totalRebuilds.toLocaleString()} 回` },
          {
            label: '一番売った看板商品',
            value: topSoldQty > 0 ? `${topItemName}（${topSoldQty.toLocaleString()}個）` : 'なし',
          },
          { label: '総売上', value: `${formatCr(state.total)} CR` },
          { label: '図鑑達成率', value: `${Object.keys(state.disc).length} / ${ITEMS.length}` },
        ],
        lines: [
          '星間ゲートが再起動し、港の雰囲気が「星間航路の玄関口」へと生まれ変わりました。',
          `エンドレス営業で図鑑コンプリート（全${ITEMS.length}種）や日商記録更新を楽しみましょう！`,
        ],
      },
    };
  }

  appendLog(
    state,
    `星間ゲート修復 ${nextStage.repairPercent}%: ${nextStage.name} 完了！`,
    'unl'
  );
  return {
    ok: true,
    modal: {
      title: `星間ゲート修復 ${nextStage.repairPercent}% ― ${nextStage.name}`,
      celebration: 'gate',
      story: getStoryBeat(storyId),
      lines: [nextStage.rewardSummary],
    },
  };
}

function ensureBonusBanquetProgress(state: GameState): BonusBanquetProgress {
  state.bonusProgress ??= {};
  state.bonusProgress.banquet ??= {
    paid: 0,
    delivered: {},
    cleared: false,
  };
  return state.bonusProgress.banquet;
}

function tryCompleteBonusBanquet(state: GameState): BonusBanquetPayActionResult['modal'] | undefined {
  const progress = getBonusBanquetProgress(state);
  if (progress.cleared || !progress.readyToComplete) {
    return undefined;
  }
  const banquet = ensureBonusBanquetProgress(state);
  banquet.cleared = true;
  markStorySeen(state, BONUS_BANQUET_CONFIG.clearStoryId);
  appendLog(
    state,
    `おまけ目標「${BONUS_BANQUET_CONFIG.title}」達成！記念バッジ「${BONUS_BANQUET_CONFIG.badgeLabel}」と対象食品売値+10%ボーナス獲得！`,
    'unl'
  );
  return {
    title: `${BONUS_BANQUET_CONFIG.title} 達成！`,
    story: getStoryBeat(BONUS_BANQUET_CONFIG.clearStoryId),
    lines: [
      `記念バッジ「${BONUS_BANQUET_CONFIG.badgeLabel}」を獲得しました！`,
      '対象食品（定期行商・外縁便/深域便・サルベージ中宙域）の売値が永続で +10% になります。',
    ],
  };
}

export function payBonusBanquet(
  state: GameState,
  amountOrPayAll: number | boolean = true,
  isRunning = false
): BonusBanquetPayActionResult {
  if (isRunning || !state.end) return { ok: false };
  const progress = getBonusBanquetProgress(state);
  if (progress.cleared) {
    return { ok: false, toast: `${BONUS_BANQUET_CONFIG.title}はすでに達成済みです` };
  }
  if (progress.creditsPaid) {
    return { ok: false, toast: '準備資金はすでに支払い済みです' };
  }

  const payAmount =
    typeof amountOrPayAll === 'boolean'
      ? amountOrPayAll
        ? progress.remainingCredits
        : Math.min(BONUS_BANQUET_CONFIG.partialPayStep, progress.remainingCredits)
      : Math.min(progress.remainingCredits, Math.max(0, Math.floor(amountOrPayAll)));

  if (!Number.isFinite(payAmount) || payAmount <= 0) return { ok: false };
  if (state.cr < payAmount) {
    return {
      ok: false,
      toast: `準備資金が不足しています（必要: ${formatCr(payAmount)} CR）`,
    };
  }

  state.cr -= payAmount;
  const banquet = ensureBonusBanquetProgress(state);
  const nextPaid = Math.min(progress.requiredCredits, progress.creditsPaidAmount + payAmount);
  banquet.paid = nextPaid;
  const nextRemaining = Math.max(0, progress.requiredCredits - nextPaid);
  const creditsCompleted = nextRemaining === 0;

  appendLog(
    state,
    nextRemaining > 0
      ? `大宴会準備金支払い: −${formatCr(payAmount)} CR（残 ${formatCr(nextRemaining)} CR）`
      : `大宴会準備金完納: −${formatCr(payAmount)} CR`,
    'sys'
  );

  const clearModal = tryCompleteBonusBanquet(state);
  const cleared = Boolean(clearModal);

  return {
    ok: true,
    ...(clearModal
      ? { modal: clearModal }
      : {
          toast:
            nextRemaining > 0
              ? `大宴会の準備金を ${formatCr(payAmount)} CR 支払いました（残り ${formatCr(nextRemaining)} CR）`
              : `大宴会の準備金（計 ${formatCr(progress.requiredCredits)} CR）を完納しました`,
        }),
    paidAmount: payAmount,
    remainingCredits: nextRemaining,
    creditsCompleted,
    cleared,
  };
}

export function deliverBonusBanquetItem(
  state: GameState,
  itemId: string,
  isRunning = false
): BonusBanquetDeliverActionResult {
  if (isRunning || !state.end) return { ok: false };
  const progress = getBonusBanquetProgress(state);
  if (progress.cleared) {
    return { ok: false, toast: `${BONUS_BANQUET_CONFIG.title}はすでに達成済みです` };
  }
  const reqItem = progress.items.find((it) => it.itemId === itemId);
  if (!reqItem) return { ok: false };
  if (reqItem.delivered) {
    return { ok: false, toast: `${reqItem.itemName}はすでに納品済みです` };
  }
  if (getTotalOwnedCount(state, itemId) < 1) {
    return { ok: false, toast: `${reqItem.itemName}の所持在庫がありません` };
  }

  consumeGatePartsFromStorageFirst(state, [itemId], 1);
  const banquet = ensureBonusBanquetProgress(state);
  banquet.delivered[itemId] = true;

  appendLog(state, `大宴会珍味納品: ${reqItem.itemName} ×1`, 'sys');

  const clearModal = tryCompleteBonusBanquet(state);
  const cleared = Boolean(clearModal);

  return {
    ok: true,
    ...(clearModal
      ? { modal: clearModal }
      : { toast: `${reqItem.itemName} を大宴会用に納品しました` }),
    itemId,
    itemName: reqItem.itemName,
    cleared,
  };
}
