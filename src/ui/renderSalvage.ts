/**
 * サルベージ探査機タブの描画（v2・初期解放・方針2択トグル対応）。
 */
import { SALVAGE_CONFIG } from '../config/balance.ts';
import {
  getCurrentSalvageDispatchCost,
  isSalvageZoneUnlocked,
} from '../engine/selectors.ts';
import type { GameState, SalvagePolicy, SalvageZoneId } from '../types.ts';
import { getCostDiffMeta, renderSegmentToggle } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

const ZONE_ORDER: readonly SalvageZoneId[] = ['f1', 'f2', 'f3'];

function renderSalvageMissionsPaneHtml(state: GameState): string {
  const maxSlots = SALVAGE_CONFIG.maxMissionSlots;
  const bodyHtml =
    state.salvageMissions.length === 0
      ? '<small class="hint">現在派遣中の探査機はありません。</small>'
      : `<div class="salvage-missions">${state.salvageMissions
          .map((mission) => {
            const zone = SALVAGE_CONFIG.zones[mission.zoneId];
            const policyLabel = mission.policy === 'deep' ? '深層スキャン' : '通常回収';
            const daysRemaining = Math.max(0, mission.arrivalDay - state.day);
            const etaText =
              daysRemaining <= 0
                ? '翌朝到着'
                : `Day ${mission.arrivalDay} 帰還予定（あと${daysRemaining}日）`;
            return `<div class="salvage-mission-row">
              <div>
                <b>${escapeHtml(zone?.name ?? mission.zoneId)}</b>
                <span class="status-chip${mission.policy === 'deep' ? ' is-wholesale' : ''}" style="margin-left:6px">${policyLabel}</span>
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

function renderPolicyToggleHtml(zoneId: SalvageZoneId, currentPolicy: SalvagePolicy): string {
  const isNormal = currentPolicy !== 'deep';
  return `<div class="seg-toggle" role="group" aria-label="探索方針">
    <button type="button" class="seg-toggle-opt ${isNormal ? 'is-on is-active' : ''}" data-action="set-salvage-policy" data-zone="${zoneId}" data-policy="normal" aria-pressed="${isNormal}">通常回収</button>
    <button type="button" class="seg-toggle-opt ${!isNormal ? 'is-on is-active' : ''}" data-action="set-salvage-policy" data-zone="${zoneId}" data-policy="deep" aria-pressed="${!isNormal}">深層スキャン</button>
  </div>`;
}

function renderSalvageDispatchBodyHtml(state: GameState): string {
  const maxSlots = SALVAGE_CONFIG.maxMissionSlots;
  const openSlots = Math.max(0, maxSlots - state.salvageMissions.length);
  const probeBonus = (state.lv.probe || 0) * SALVAGE_CONFIG.probeBonusPerLevel;

  const zoneCardsHtml = ZONE_ORDER.map((zoneId) => {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    const unlocked = isSalvageZoneUnlocked(state, zoneId);
    const dispatchCount = state.salvageCounts[zoneId] || 0;

    if (!unlocked) {
      const reqZone = zone.unlockZone ? SALVAGE_CONFIG.zones[zone.unlockZone] : null;
      const reqDone = zone.unlockZone ? state.salvageCounts[zone.unlockZone] || 0 : 0;
      const remain = Math.max(0, zone.unlockDispatches - reqDone);
      const lockText = reqZone
        ? `${reqZone.name}をあと${remain}回派遣で解放`
        : '条件未達';
      return `<div class="card-item" style="opacity:0.65">
        <div class="salvage-zone-head">
          <b>🔒 ${escapeHtml(zone.name)}</b>
          <span class="salvage-duration-badge mono">所要 ${zone.durationDays}日</span>
        </div>
        <small class="hint" style="display:block;margin:4px 0 0">${escapeHtml(lockText)}</small>
      </div>`;
    }

    const policy: SalvagePolicy = state.salvagePolicies[zoneId] ?? 'normal';
    const autoDispatchEnabled = Boolean(state.salvageAutoDispatch?.[zoneId]);
    const isDispatched = state.salvageMissions.some((m) => m.zoneId === zoneId);
    const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
    const { diffClass, arrow } = getCostDiffMeta(dispatchCost, zone.dispatchCost);
    const canDispatch = !isDispatched && openSlots > 0 && state.cr >= dispatchCost;

    const normalMin = zone.normalQtyRange[0] + probeBonus + (zoneId === 'f3' && state.gateStage >= 4 ? 1 : 0);
    const normalMax = zone.normalQtyRange[1] + probeBonus + (zoneId === 'f3' && state.gateStage >= 4 ? 1 : 0);
    const deepMin = zone.deepQtyRange[0] + Math.min(zone.deepMaxProbeBonus, probeBonus);
    const deepMax = zone.deepQtyRange[1] + Math.min(zone.deepMaxProbeBonus, probeBonus);

    const policySummary =
      policy === 'deep'
        ? `深層スキャン: 持ち帰り ${deepMin}〜${deepMax}個（高確率でmid品・低確率で上位素材）`
        : `通常回収: 基礎素材 ${normalMin}〜${normalMax}個を安定回収`;

    const buttonHtml = isDispatched
      ? '<button type="button" class="btn-sm" disabled>派遣中</button>'
      : openSlots <= 0
        ? '<button type="button" class="btn-sm" disabled>枠満杯</button>'
        : `<button type="button" class="btn-sm ${canDispatch ? 'btn-pri' : ''}" data-action="dispatch-salvage" data-zone="${zoneId}"${canDispatch ? '' : ' disabled'}>派遣 <span class="mono${diffClass}">${formatNumber(dispatchCost)} CR</span>${arrow}</button>`;

    return `<div class="card-item">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div class="salvage-zone-info" style="flex:1;min-width:180px">
          <div class="salvage-zone-head">
            <b>${escapeHtml(zone.name)}</b>
            <span class="salvage-duration-badge mono">所要 ${zone.durationDays}日</span>
            <span class="status-chip mono">派遣済 ${dispatchCount}回</span>
          </div>
          <small style="display:block;margin-top:2px">${escapeHtml(zone.description)}</small>
          <small style="display:block;margin-top:3px;color:var(--accent)">${escapeHtml(policySummary)}</small>
        </div>
        ${buttonHtml}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-top:8px;padding-top:6px;border-top:1px dashed var(--line)">
        <span style="font-size:11.5px;color:var(--text-dim)">探索方針</span>
        ${renderPolicyToggleHtml(zoneId, policy)}
      </div>
      ${renderSegmentToggle({
        labelHtml: '自動再派遣',
        ariaLabel: `${zone.name} 自動再派遣`,
        action: 'toggle-salvage-auto',
        enabled: autoDispatchEnabled,
        attrs: { 'data-zone': zoneId },
        className: 'salvage-auto-toggle',
      })}
    </div>`;
  }).join('');

  return `<small class="hint" style="display:block;margin-bottom:8px">各宙域へ同時に1機ずつ（最大${maxSlots}機）派遣できます。探査ドローン増設で持ち帰り個数が増加します。</small>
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
