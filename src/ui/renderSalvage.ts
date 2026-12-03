/**
 * サルベージ派遣・一時保管ドックの表示。
 */
import { SALVAGE_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import { getCurrentSalvageDispatchCost } from '../engine/selectors.ts';
import type { GameState, SalvageZoneId } from '../types.ts';
import { renderItemLabel, renderSection } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

const ZONE_INFO: Readonly<Record<SalvageZoneId, { readonly name: string; readonly short: string }>> = {
  nearbyDebris: { name: '近傍デブリ帯', short: '低位素材と汎用ジャンク' },
  derelictResearch: { name: '廃艦・研究宙域', short: '加工品と低確率変異品' },
  deepRuin: { name: '異星遺跡・深宙域', short: '上位素材・最終品・変異品' },
};

export function renderSalvageContent(state: GameState): string {
  if (state.phase < 2) {
    return '<small class="hint">宙域サルベージはランクGで解禁されます。</small>';
  }

  const maxSlots = Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage);
  const openSlots = Math.max(0, maxSlots - state.salvageMissions.length);
  let body = `<small class="hint">派遣枠 ${state.salvageMissions.length} / ${maxSlots} ・ 回収は翌朝到着。倉庫満杯時は最大${SALVAGE_CONFIG.dockCapacity}種類のドックへ保管します。</small>`;

  if (state.lv.salvage < 1) {
    body += '<small class="hint" style="color:var(--warn)">※ 設備タブで「サルベージ管制卓」を導入すると調査機を派遣できます。</small>';
  }

  if (state.salvageMissions.length > 0) {
    body += `<div class="salvage-missions">${state.salvageMissions
      .map((mission) => {
        const info = ZONE_INFO[mission.zoneId];
        const reward = mission.rewardItemId ? getItem(mission.rewardItemId) : null;
        const status = mission.rewardResolved
          ? reward
            ? `回収済・保管先待ち: ${escapeHtml(reward.name)}`
            : '到着処理待ち'
          : mission.arrivalDay <= state.day
            ? '到着処理待ち'
            : `Day ${mission.arrivalDay} 到着予定（あと${mission.arrivalDay - state.day}日）`;
        return `<div class="salvage-mission-row">
          <b>${escapeHtml(info.name)}</b>
          <small>${status}</small>
        </div>`;
      })
      .join('')}</div>`;
  }

  body += `<div class="salvage-zone-list">${(
    Object.entries(SALVAGE_CONFIG.zones) as [SalvageZoneId, (typeof SALVAGE_CONFIG.zones)[SalvageZoneId]][]
  )
    .map(([zoneId, zone]) => {
      const info = ZONE_INFO[zoneId];
      const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
      const isDiscounted = dispatchCost < zone.dispatchCost;
      const isRaised = dispatchCost > zone.dispatchCost;
      const costDiffClass = isDiscounted ? ' is-news-down' : isRaised ? ' is-news-up' : '';
      const costArrow = isDiscounted ? ' ▼' : isRaised ? ' ▲' : '';
      const canDispatch =
        state.phase >= 2 &&
        state.lv.salvage >= zone.unlockFacilityLevel &&
        openSlots > 0 &&
        state.cr >= dispatchCost;
      const lockedText =
        state.phase < 2
          ? 'ランクGで解禁'
          : state.lv.salvage < zone.unlockFacilityLevel
            ? `管制卓 Lv${zone.unlockFacilityLevel} で解禁`
            : openSlots <= 0
              ? '派遣枠がありません'
              : '';
      const buttonLabel = lockedText
        ? escapeHtml(lockedText)
        : `派遣 <span class="mono${costDiffClass}">${formatNumber(dispatchCost)} CR</span>${costArrow}`;
      return `<div class="salvage-zone-row">
        <div class="salvage-zone-info">
          <b>${escapeHtml(info.name)}</b>
          <small>${escapeHtml(info.short)}・管制卓Lv${zone.unlockFacilityLevel}〜</small>
        </div>
        <button type="button" class="btn-sm ${canDispatch ? 'btn-pri' : ''}" data-action="dispatch-salvage" data-zone="${zoneId}"${canDispatch ? '' : ' disabled'}>
          ${buttonLabel}
        </button>
      </div>`;
    })
    .join('')}</div>`;

  const dockItems = Object.entries(state.salvageDock).filter(([, qty]) => qty > 0);
  const dockBody = dockItems.length
    ? dockItems
        .map(([itemId, qty]) => {
          const item = getItem(itemId);
          if (!item) return '';
          return `<div class="salvage-dock-row">
            <div>${renderItemLabel(itemId, { small: true })}<span class="mono qty-accent">×${qty}</span></div>
            <button type="button" class="btn-sm" data-action="claim-salvage-item" data-id="${escapeHtml(itemId)}" data-qty="${qty}">一括受取</button>
          </div>`;
        })
        .join('')
    : '<small class="hint">受け取り待ちはありません。</small>';

  body += `<div class="salvage-dock">
    <div class="salvage-dock-title">一時保管ドック（${dockItems.length} / ${SALVAGE_CONFIG.dockCapacity}種類）</div>
    ${dockItems.length ? '<button type="button" class="btn-sm btn-pri salvage-claim-all" data-action="claim-salvage-all">受取可能な全品を一括受取</button>' : ''}
    ${dockBody}
  </div>`;

  return body;
}

export function renderSalvagePanel(
  state: GameState,
  closedSections: Record<string, boolean>
): string {
  if (state.phase < 2) return '';
  return renderSection('salvage', '宙域サルベージ', renderSalvageContent(state), closedSections);
}
