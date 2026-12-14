/**
 * サルベージ探査機タブの描画（v2・探索Lv・狙い撃ち探索・派遣中ロック対応）。
 */
import { SALVAGE_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import {
  getCurrentSalvageDispatchCost,
  getDiscoveredSalvageBaseItems,
  getSalvageBaseItemCount,
  getSalvageLevelProgress,
  getSalvageMaxSlots,
  getSalvageQtyRange,
  isSalvageZoneUnlocked,
} from '../engine/selectors.ts';
import type { GameState, SalvageMission, SalvagePolicy, SalvageZoneId } from '../types.ts';
import { getCostDiffMeta, renderSegmentToggle } from './components.ts';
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

function renderSalvageMissionsPaneHtml(state: GameState): string {
  const maxSlots = getSalvageMaxSlots(state);
  const bodyHtml =
    state.salvageMissions.length === 0
      ? '<small class="hint">現在派遣中の探査機はありません。</small>'
      : `<div class="salvage-missions">${state.salvageMissions
          .map((mission) => {
            const zone = SALVAGE_CONFIG.zones[mission.zoneId];
            const policyLabel = mission.policy === 'deep' ? '深層スキャン' : '通常回収';
            const targetItem =
              mission.policy === 'normal' && mission.targetItemId
                ? getItem(mission.targetItemId)
                : null;
            const targetChipHtml = targetItem
              ? `<span class="status-chip salvage-mission-target">狙い: ${escapeHtml(targetItem.name)}</span>`
              : '';
            const autoDispatchChipHtml = state.salvageAutoDispatch?.[mission.zoneId]
              ? '<span class="status-chip is-auto">自動再派遣ON</span>'
              : '';
            const daysRemaining = Math.max(0, mission.arrivalDay - state.day);
            const etaText =
              daysRemaining <= 0
                ? '翌朝到着'
                : `Day ${mission.arrivalDay} 帰還予定（あと${daysRemaining}日）`;
            return `<div class="salvage-mission-row">
              <div class="salvage-mission-main">
                <b>${escapeHtml(zone?.name ?? mission.zoneId)}</b>
                <span class="status-chip${mission.policy === 'deep' ? ' is-wholesale' : ''}">${policyLabel}</span>
                ${targetChipHtml}
                ${autoDispatchChipHtml}
              </div>
              <small class="salvage-mission-eta mono">${escapeHtml(etaText)}</small>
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
  currentPolicy: SalvagePolicy,
  disabled: boolean
): string {
  const isNormal = currentPolicy !== 'deep';
  const disabledAttr = disabled ? ' disabled' : '';
  return `<div class="seg-toggle" role="group" aria-label="探索方針">
    <button type="button" class="seg-toggle-opt ${isNormal ? 'is-on is-active' : ''}" data-action="set-salvage-policy" data-zone="${zoneId}" data-policy="normal" aria-pressed="${isNormal}"${disabledAttr}>通常回収</button>
    <button type="button" class="seg-toggle-opt ${!isNormal ? 'is-on is-active' : ''}" data-action="set-salvage-policy" data-zone="${zoneId}" data-policy="deep" aria-pressed="${!isNormal}"${disabledAttr}>深層スキャン</button>
  </div>`;
}

function renderSalvageTargetChipsHtml(
  state: GameState,
  zoneId: SalvageZoneId,
  zoneName: string,
  activeMission: SalvageMission | undefined
): string {
  const isDispatched = Boolean(activeMission);
  const disabledAttr = isDispatched ? ' disabled' : '';
  const discoveredItems = getDiscoveredSalvageBaseItems(state, zoneId);
  const rawTarget = isDispatched
    ? (activeMission?.targetItemId ?? null)
    : (state.salvageTargets?.[zoneId] ?? null);
  const currentTarget =
    rawTarget && discoveredItems.some((item) => item.id === rawTarget) ? rawTarget : null;

  const itemChipsHtml = discoveredItems
    .map((item) => {
      const isSelected = currentTarget === item.id;
      return `<button type="button" class="btn-sm salvage-target-chip${isSelected ? ' is-active' : ''}" data-action="set-salvage-target" data-zone="${zoneId}" data-item-id="${escapeHtml(item.id)}" aria-pressed="${isSelected}"${disabledAttr}>${escapeHtml(item.name)}</button>`;
    })
    .join('');

  const undiscoveredCount = Math.max(0, getSalvageBaseItemCount(zoneId) - discoveredItems.length);
  const undiscoveredChipsHtml = Array.from(
    { length: undiscoveredCount },
    () =>
      '<button type="button" class="btn-sm salvage-target-chip is-undiscovered" disabled aria-label="未発見素材">？？？</button>'
  ).join('');

  const noDiscoveredHint =
    discoveredItems.length === 0
      ? '<small class="hint salvage-target-hint">一度持ち帰った素材を狙い撃ちできます</small>'
      : '';

  return `<div class="salvage-target-box${isDispatched ? ' is-disabled' : ''}">
    <div class="salvage-target-head">
      <span class="salvage-control-label">狙うアイテム${isDispatched ? ' <small class="hint">（派遣中は変更不可）</small>' : ''}</span>
    </div>
    <div class="salvage-target-chips" role="group" aria-label="${escapeHtml(zoneName)} 狙うアイテム">
      <button type="button" class="btn-sm salvage-target-chip${currentTarget === null ? ' is-active' : ''}" data-action="set-salvage-target" data-zone="${zoneId}" data-item-id="" aria-pressed="${currentTarget === null}"${disabledAttr}>おまかせ</button>
      ${itemChipsHtml}${undiscoveredChipsHtml}
    </div>
    ${noDiscoveredHint}
  </div>`;
}

function renderActiveMissionBannerHtml(
  state: GameState,
  mission: SalvageMission,
  zoneName: string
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
  const autoDispatchEnabled = Boolean(state.salvageAutoDispatch?.[mission.zoneId]);
  const autoToggleLabel = autoDispatchEnabled
    ? '自動再派遣 <small class="hint is-active-hint">（帰還後、同じ設定で自動再派遣）</small>'
    : '自動再派遣 <small class="hint">（ONで帰還後に自動再派遣）</small>';

  return `<div class="salvage-active-status">
    <div class="salvage-active-status-head">
      <span>現在探索中：<b>${escapeHtml(modeLabel)}</b></span>
      <small class="mono">${escapeHtml(etaText)}</small>
    </div>
    ${renderSegmentToggle({
      labelHtml: autoToggleLabel,
      ariaLabel: `${zoneName} 自動再派遣`,
      action: 'toggle-salvage-auto',
      enabled: autoDispatchEnabled,
      attrs: { 'data-zone': mission.zoneId },
      className: 'salvage-auto-toggle',
    })}
  </div>`;
}

function renderSalvageDispatchBodyHtml(state: GameState): string {
  const maxSlots = getSalvageMaxSlots(state);
  const openSlots = Math.max(0, maxSlots - state.salvageMissions.length);
  const progress = getSalvageLevelProgress(state);

  const zoneCardsHtml = ZONE_ORDER.map((zoneId) => {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    const unlocked = isSalvageZoneUnlocked(state, zoneId);
    const dispatchCount = state.salvageCounts[zoneId] || 0;

    if (!unlocked) {
      const lockText = `探索Lv ${zone.unlockLevel} で解放（現在 Lv ${progress.level}）`;
      return `<div class="card-item" style="opacity:0.65">
        <div class="salvage-zone-head">
          <b>🔒 ${escapeHtml(zone.name)}</b>
          <span class="salvage-duration-badge mono">所要 ${zone.durationDays}日</span>
        </div>
        <small class="hint" style="display:block;margin:4px 0 0">${escapeHtml(lockText)}</small>
      </div>`;
    }

    const activeMission = state.salvageMissions.find((m) => m.zoneId === zoneId);
    const isDispatched = Boolean(activeMission);
    const policy: SalvagePolicy = activeMission
      ? activeMission.policy
      : (state.salvagePolicies[zoneId] ?? 'normal');
    const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
    const { diffClass, arrow } = getCostDiffMeta(dispatchCost, zone.dispatchCost);
    const canDispatch = !isDispatched && openSlots > 0 && state.cr >= dispatchCost;

    const [normalMin, normalMax] = getSalvageQtyRange(state, zoneId, 'normal');
    const [deepMin, deepMax] = getSalvageQtyRange(state, zoneId, 'deep');

    const policySummary =
      policy === 'deep'
        ? `深層スキャン: 持ち帰り ${deepMin}〜${deepMax}個（高確率でmid品・低確率で上位素材）`
        : `通常回収: 基礎素材 ${normalMin}〜${normalMax}個を安定回収`;

    const buttonHtml = isDispatched
      ? '<button type="button" class="btn-sm" disabled>派遣中</button>'
      : openSlots <= 0
        ? '<button type="button" class="btn-sm" disabled>枠満杯</button>'
        : `<button type="button" class="btn-sm ${canDispatch ? 'btn-pri' : ''}" data-action="dispatch-salvage" data-zone="${zoneId}"${canDispatch ? '' : ' disabled'}>派遣 <span class="mono${diffClass}">${formatNumber(dispatchCost)} CR</span>${arrow}</button>`;

    const activeBannerHtml = activeMission
      ? renderActiveMissionBannerHtml(state, activeMission, zone.name)
      : '';

    const targetChipsHtml =
      policy === 'normal'
        ? renderSalvageTargetChipsHtml(state, zoneId, zone.name, activeMission)
        : '';

    return `<div class="card-item">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div class="salvage-zone-info" style="flex:1;min-width:180px">
          <div class="salvage-zone-head">
            <b>${escapeHtml(zone.name)}</b>
            <span class="salvage-duration-badge mono">所要 ${zone.durationDays}日</span>
            <span class="status-chip mono">探索EXP +${zone.expReward}</span>
            <span class="status-chip mono">派遣済 ${dispatchCount}回</span>
          </div>
          <small style="display:block;margin-top:2px">${escapeHtml(zone.description)}</small>
          <small style="display:block;margin-top:3px;color:var(--accent)">${escapeHtml(policySummary)}</small>
        </div>
        ${buttonHtml}
      </div>
      ${activeBannerHtml}
      <div class="salvage-policy-row${isDispatched ? ' is-disabled' : ''}">
        <span class="salvage-control-label">探索方針${isDispatched ? ' <small class="hint">（派遣中は変更不可）</small>' : ''}</span>
        ${renderPolicyToggleHtml(zoneId, policy, isDispatched)}
      </div>
      ${targetChipsHtml}
    </div>`;
  }).join('');

  return `${renderSalvageLevelStatusHtml(state)}
    <small class="hint" style="display:block;margin-bottom:8px">各宙域へ同時に1機ずつ（現在最大${maxSlots}機）派遣できます。帰還で探索Lvが上がり持ち帰り数が増えます（探査ドローン増設で同時派遣枠を拡張）。</small>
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
