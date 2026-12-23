/**
 * サルベージ探査機タブの描画（v2・探索Lv・狙い撃ち探索・同宙域複数派遣・機体別自動再派遣対応）。
 */
import { SALVAGE_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import {
  canCancelSalvageMission,
  getCurrentSalvageDispatchCost,
  getDiscoveredSalvageBaseItems,
  getSalvageBaseItemCount,
  getSalvageCancelRefund,
  getSalvageDurationDays,
  getSalvageLevelProgress,
  getSalvageMaxSlots,
  getSalvageQtyRange,
  getSalvageZoneUnlockRequirementText,
  isSalvageZoneUnlocked,
} from '../engine/selectors.ts';
import type { GameState, SalvageMission, SalvagePolicy, SalvageZoneId } from '../types.ts';
import {
  getCostDiffMeta,
  renderEmptyHint,
  renderFilterBar,
  renderSegmentToggle,
  type FilterBarItem,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

const ZONE_ORDER: readonly SalvageZoneId[] = ['f1', 'f2', 'f3'];

function renderSalvageLevelStatusHtml(state: GameState): string {
  const progress = getSalvageLevelProgress(state);
  const maxSlots = getSalvageMaxSlots(state);
  const activeCount = state.salvageMissions.length;
  const progressValue = progress.isMax ? 1 : progress.expInLevel;
  const progressMax = progress.isMax ? 1 : progress.expNeededForNext;
  const expText = progress.isMax
    ? 'MAX（最大レベル到達）'
    : `EXP ${formatNumber(progress.exp)} / ${formatNumber(progress.nextThreshold ?? progress.exp)}`;

  return `<div class="salvage-level-panel">
    <div class="salvage-level-head">
      <div class="salvage-level-title">
        <b>探索Lv <span class="mono">${progress.level}</span> / ${progress.maxLevel}</b>
      </div>
      <span class="status-chip mono">派遣中 ${activeCount}/${maxSlots}機</span>
    </div>
    <div class="salvage-level-bar-row">
      <progress class="salvage-exp-progress" value="${progressValue}" max="${progressMax}" aria-label="次の探索レベルまでの進捗"></progress>
      <small class="mono salvage-exp-text">${escapeHtml(expText)}</small>
    </div>
  </div>`;
}

function renderSalvageMissionStatusChipHtml(
  isStandby: boolean,
  autoRequeued?: boolean
): string {
  if (isStandby) {
    return autoRequeued
      ? '<span class="status-chip is-warn">自動再派遣・出発待機中</span>'
      : '<span class="status-chip is-warn">出発待機中</span>';
  }
  return '<span class="status-chip is-accent">探索中</span>';
}

function renderSalvageMissionsPaneHtml(state: GameState): string {
  const maxSlots = getSalvageMaxSlots(state);
  const zoneTotalMap = new Map<SalvageZoneId, number>();
  for (const mission of state.salvageMissions) {
    zoneTotalMap.set(mission.zoneId, (zoneTotalMap.get(mission.zoneId) ?? 0) + 1);
  }
  const zoneIndexMap = new Map<SalvageZoneId, number>();

  const bodyHtml =
    state.salvageMissions.length === 0
      ? renderEmptyHint('現在派遣中の探査機はありません。')
      : `<div class="salvage-missions">${state.salvageMissions
          .map((mission) => {
            const zone = SALVAGE_CONFIG.zones[mission.zoneId];
            const zoneName = zone?.name ?? mission.zoneId;
            const zoneTotal = zoneTotalMap.get(mission.zoneId) ?? 1;
            const zoneIdx = (zoneIndexMap.get(mission.zoneId) ?? 0) + 1;
            zoneIndexMap.set(mission.zoneId, zoneIdx);

            const policyLabel = mission.policy === 'deep' ? '深層スキャン' : '通常回収';
            const targetItem =
              mission.policy === 'normal' && mission.targetItemId
                ? getItem(mission.targetItemId)
                : null;
            const targetChipHtml = targetItem
              ? `<span class="status-chip is-accent salvage-mission-target">狙い: ${escapeHtml(targetItem.name)}</span>`
              : '';
            const autoDispatchChipHtml = mission.autoDispatch
              ? '<span class="status-chip is-accent">自動再派遣ON</span>'
              : '';
            const daysRemaining = Math.max(0, mission.arrivalDay - state.day);
            const etaText =
              daysRemaining <= 0
                ? '翌朝到着'
                : `Day ${mission.arrivalDay} 帰還予定（あと${daysRemaining}日）`;
            const isStandby = canCancelSalvageMission(state, mission);
            const statusChipHtml = renderSalvageMissionStatusChipHtml(
              isStandby,
              mission.autoRequeued
            );
            const cancelAriaLabel =
              zoneTotal > 1
                ? `${zoneName} 探査機${zoneIdx} キャンセル`
                : `${zoneName} キャンセル`;
            const cancelBtnHtml = isStandby
              ? `<button type="button" class="btn-sm btn-danger salvage-cancel-btn" data-action="cancel-salvage" data-mission-id="${escapeHtml(mission.id)}" aria-label="${escapeHtml(cancelAriaLabel)}">キャンセル</button>`
              : '';
            return `<div class="salvage-mission-row${isStandby ? ' is-standby' : ''}">
              <div class="salvage-mission-main">
                <b>${escapeHtml(zoneName)}</b>
                ${statusChipHtml}
                <span class="status-chip${mission.policy === 'deep' ? ' is-warn' : ''}">${policyLabel}</span>
                ${targetChipHtml}
                ${autoDispatchChipHtml}
              </div>
              <div class="salvage-mission-meta">
                <small class="salvage-mission-eta mono">${escapeHtml(etaText)}</small>
                ${cancelBtnHtml}
              </div>
            </div>`;
          })
          .join('')}</div>`;

  return `<section class="pane" aria-label="派遣中の探査機">
    <div class="pane-head">
      <h2 class="pane-title">派遣中の探査機（${state.salvageMissions.length}/${maxSlots}）</h2>
      <small class="hint">帰還日の朝に回収品を倉庫へ自動搬入します（満杯時は「店頭」の一時保管ドックへ収容）</small>
    </div>
    ${bodyHtml}
  </section>`;
}

function renderPolicyToggleHtml(
  zoneId: SalvageZoneId,
  currentPolicy: SalvagePolicy
): string {
  const isNormal = currentPolicy !== 'deep';
  return `<div class="seg-toggle" role="group" aria-label="探索方針">
    <button type="button" class="seg-toggle-opt ${isNormal ? 'is-on is-active' : ''}" data-action="set-salvage-policy" data-zone="${zoneId}" data-policy="normal" aria-pressed="${isNormal}">通常回収</button>
    <button type="button" class="seg-toggle-opt ${!isNormal ? 'is-on is-active' : ''}" data-action="set-salvage-policy" data-zone="${zoneId}" data-policy="deep" aria-pressed="${!isNormal}">深層スキャン</button>
  </div>`;
}

function renderSalvageTargetChipsHtml(
  state: GameState,
  zoneId: SalvageZoneId,
  zoneName: string
): string {
  const discoveredItems = getDiscoveredSalvageBaseItems(state, zoneId);
  const rawTarget = state.salvageTargets?.[zoneId] ?? null;
  const currentTarget =
    rawTarget && discoveredItems.some((item) => item.id === rawTarget) ? rawTarget : null;

  const undiscoveredCount = Math.max(0, getSalvageBaseItemCount(zoneId) - discoveredItems.length);
  const filterItems: FilterBarItem[] = [
    {
      label: 'おまかせ',
      active: currentTarget === null,
      className: 'salvage-target-chip',
      disabled: false,
      ariaPressed: currentTarget === null,
      attrs: { 'data-action': 'set-salvage-target', 'data-zone': zoneId, 'data-item-id': '' },
    },
    ...discoveredItems.map((item) => {
      const isSelected = currentTarget === item.id;
      return {
        label: item.name,
        active: isSelected,
        className: 'salvage-target-chip',
        disabled: false,
        ariaPressed: isSelected,
        attrs: {
          'data-action': 'set-salvage-target',
          'data-zone': zoneId,
          'data-item-id': item.id,
        },
      };
    }),
    ...Array.from(
      { length: undiscoveredCount },
      (): FilterBarItem => ({
        label: '？？？',
        active: false,
        className: 'salvage-target-chip is-undiscovered',
        disabled: true,
        attrs: { 'aria-label': '未発見素材' },
      })
    ),
  ];

  const chipsHtml = renderFilterBar({
    className: 'salvage-target-chips',
    role: 'group',
    ariaLabel: `${zoneName} 狙うアイテム`,
    items: filterItems,
  });

  const noDiscoveredHint =
    discoveredItems.length === 0
      ? '<small class="hint salvage-target-hint">一度持ち帰った素材を狙い撃ちできます</small>'
      : '';

  return `<div class="salvage-target-box">
    <div class="salvage-target-head">
      <span class="salvage-control-label">狙うアイテム</span>
    </div>
    ${chipsHtml}
    ${noDiscoveredHint}
  </div>`;
}

function renderActiveMissionBannerHtml(
  state: GameState,
  mission: SalvageMission,
  zoneName: string,
  probeIndex: number,
  totalZoneMissions: number
): string {
  const daysRemaining = Math.max(0, mission.arrivalDay - state.day);
  const etaText =
    daysRemaining <= 0
      ? '翌朝帰還予定'
      : `Day ${mission.arrivalDay} 帰還予定（あと${daysRemaining}日）`;
  const targetItem =
    mission.policy === 'normal' && mission.targetItemId ? getItem(mission.targetItemId) : null;
  const modeLabel =
    mission.policy === 'deep'
      ? '深層スキャン'
      : targetItem
        ? `通常回収（狙い：${targetItem.name}）`
        : '通常回収（おまかせ）';
  const isStandby = canCancelSalvageMission(state, mission);
  const statusChipHtml = renderSalvageMissionStatusChipHtml(isStandby, mission.autoRequeued);
  const titleHtml =
    totalZoneMissions > 1
      ? `<span class="salvage-active-title">探査機${probeIndex + 1}：<b>${escapeHtml(modeLabel)}</b> ${statusChipHtml}</span>`
      : `<span class="salvage-active-title">${statusChipHtml} <b>${escapeHtml(modeLabel)}</b></span>`;
  const autoDispatchEnabled = Boolean(mission.autoDispatch);
  const autoToggleLabel = `自動再派遣 <small class="hint${autoDispatchEnabled ? ' is-active-hint' : ''}">（帰還日の朝に自動予約・発進前は取消可）</small>`;
  const ariaLabel =
    totalZoneMissions > 1
      ? `${zoneName} 探査機${probeIndex + 1} 自動再派遣`
      : `${zoneName} 自動再派遣`;

  const cancelAriaLabel =
    totalZoneMissions > 1
      ? `${zoneName} 探査機${probeIndex + 1} 派遣キャンセル`
      : `${zoneName} 派遣キャンセル`;
  const cancelRowHtml = isStandby
    ? (() => {
        const refundCost = getSalvageCancelRefund(state, mission);
        return `<div class="salvage-cancel-row">
          <small class="hint">営業開始で発進・開始前なら取消可（<span class="mono">+${formatNumber(refundCost)} CR</span> 返金）</small>
          <button type="button" class="btn-sm btn-danger salvage-cancel-btn" data-action="cancel-salvage" data-mission-id="${escapeHtml(mission.id)}" aria-label="${escapeHtml(cancelAriaLabel)}">派遣キャンセル</button>
        </div>`;
      })()
    : '';

  return `<div class="salvage-active-status${isStandby ? ' is-standby' : ''}">
    <div class="salvage-active-status-head">
      ${titleHtml}
      <small class="mono">${escapeHtml(etaText)}</small>
    </div>
    ${renderSegmentToggle({
      labelHtml: autoToggleLabel,
      ariaLabel,
      action: 'toggle-salvage-auto',
      enabled: autoDispatchEnabled,
      attrs: { 'data-mission-id': mission.id, 'data-zone': mission.zoneId },
      className: 'salvage-auto-toggle',
    })}
    ${cancelRowHtml}
  </div>`;
}

function renderSalvageDispatchBodyHtml(state: GameState): string {
  const maxSlots = getSalvageMaxSlots(state);
  const openSlots = Math.max(0, maxSlots - state.salvageMissions.length);

  const zoneCardsHtml = ZONE_ORDER.map((zoneId) => {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    const unlocked = isSalvageZoneUnlocked(state, zoneId);
    const dispatchCount = state.salvageCounts[zoneId] || 0;
    const durationDays = getSalvageDurationDays(state, zoneId);

    if (!unlocked) {
      const lockText = getSalvageZoneUnlockRequirementText(state, zoneId);
      return `<div class="card-item is-locked">
        <div class="salvage-zone-head">
          <b>🔒 ${escapeHtml(zone.name)}</b>
          <span class="salvage-duration-badge mono">所要 ${durationDays}日</span>
        </div>
        <small class="hint salvage-lock-hint">${escapeHtml(lockText)}</small>
      </div>`;
    }

    const zoneMissions = state.salvageMissions.filter((m) => m.zoneId === zoneId);
    const hasActiveMissions = zoneMissions.length > 0;
    const policy: SalvagePolicy = state.salvagePolicies[zoneId] ?? 'normal';
    const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
    const { diffClass, arrow } = getCostDiffMeta(dispatchCost, zone.dispatchCost);
    const canDispatch = openSlots > 0 && state.cr >= dispatchCost;

    const [normalMin, normalMax] = getSalvageQtyRange(state, zoneId, 'normal');
    const [deepMin, deepMax] = getSalvageQtyRange(state, zoneId, 'deep');

    const policySummary =
      policy === 'deep'
        ? `深層スキャン: 持ち帰り ${deepMin}〜${deepMax}個（高確率でmid品・低確率で上位素材）`
        : `通常回収: 基礎素材 ${normalMin}〜${normalMax}個を安定回収`;

    const buttonHtml =
      openSlots <= 0
        ? '<button type="button" class="btn-sm salvage-dispatch-btn" disabled>枠満杯</button>'
        : `<button type="button" class="btn-sm ${canDispatch ? 'btn-pri' : ''} salvage-dispatch-btn" data-action="dispatch-salvage" data-zone="${zoneId}"${canDispatch ? '' : ' disabled'}>${escapeHtml(zone.name)}へ派遣 <span class="mono${diffClass}">${formatNumber(dispatchCost)} CR</span>${arrow}</button>`;

    const activeZoneChipHtml = hasActiveMissions
      ? `<span class="status-chip is-accent mono">派遣中 ${zoneMissions.length}機</span>`
      : '';

    const activeBannerHtml = hasActiveMissions
      ? `<div class="salvage-active-list">${zoneMissions
          .map((mission, idx) =>
            renderActiveMissionBannerHtml(state, mission, zone.name, idx, zoneMissions.length)
          )
          .join('')}</div>`
      : '';

    const targetChipsHtml =
      openSlots > 0 && policy === 'normal'
        ? renderSalvageTargetChipsHtml(state, zoneId, zone.name)
        : '';

    const policyControlsHtml =
      openSlots > 0
        ? `<div class="salvage-policy-row">
        <span class="salvage-control-label">探索方針</span>
        ${renderPolicyToggleHtml(zoneId, policy)}
      </div>
      <small class="salvage-policy-summary">${escapeHtml(policySummary)}</small>
      ${targetChipsHtml}`
        : '';

    return `<div class="card-item salvage-zone-card">
      <div class="salvage-zone-info">
        <div class="salvage-zone-head">
          <b>${escapeHtml(zone.name)}</b>
          <span class="salvage-duration-badge mono">所要 ${durationDays}日</span>
          <span class="status-chip mono">探索EXP +${zone.expReward}</span>
          <span class="status-chip mono">派遣済 ${dispatchCount}回</span>
          ${activeZoneChipHtml}
        </div>
        <small class="salvage-zone-desc">${escapeHtml(zone.description)}</small>
      </div>
      ${activeBannerHtml}
      ${policyControlsHtml}
      <div class="salvage-dispatch-footer">${buttonHtml}</div>
    </div>`;
  }).join('');

  return `${renderSalvageLevelStatusHtml(state)}
    <small class="hint salvage-dispatch-hint">同時派遣枠（現在最大${maxSlots}機）の範囲内で、同じ宙域にも複数機派遣できます。帰還で探索Lvが上がり持ち帰り数が増えます（探査ドローン増設で同時派遣枠を拡張）。</small>
    <div class="salvage-zone-list">${zoneCardsHtml}</div>`;
}

export function renderSalvageViewHtml(state: GameState): string {
  return `<div class="view-grid-2col view-salvage-grid">
    <section class="pane" aria-label="宙域サルベージ">
      <div class="pane-head">
        <h2 class="pane-title">宙域サルベージ</h2>
        <small class="hint">探査機を派遣し、各宙域から希少素材を回収します</small>
      </div>
      ${renderSalvageDispatchBodyHtml(state)}
    </section>
    <div class="salvage-side-col">
      ${renderSalvageMissionsPaneHtml(state)}
    </div>
  </div>`;
}

export function renderSalvageContent(state: GameState): string {
  return `${renderSalvageDispatchBodyHtml(state)}${renderSalvageMissionsPaneHtml(state)}`;
}
