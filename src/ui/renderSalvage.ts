/**
 * サルベージ派遣・一時保管ドックの表示。
 */
import { SALVAGE_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import {
  getCurrentSalvageDispatchCost,
  getPhaseConfig,
  getSoldGenres,
} from '../engine/selectors.ts';
import type { GameState, SalvageZoneId } from '../types.ts';
import { getCostDiffMeta, renderGenreBadge, renderItemLabel } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

const ZONE_INFO: Readonly<Record<SalvageZoneId, { readonly name: string; readonly short: string }>> = {
  nearbyDebris: { name: '近傍デブリ帯', short: '1日で戻る手軽な回収・ジャンク補給にも有用' },
  derelictResearch: { name: '廃艦・研究宙域', short: '2日遠征・中位遺物や希少品を回収' },
  deepRuin: { name: '異星遺跡・深宙域', short: '3日遠征・希少遺物を回収' },
};

function getSalvageDockItems(state: GameState): [string, number][] {
  return Object.entries(state.salvageDock).filter(([, qty]) => qty > 0);
}

function renderSalvageMissionsListHtml(state: GameState): string {
  if (state.salvageMissions.length === 0) return '';
  return `<div class="salvage-missions">${state.salvageMissions
    .map((mission) => {
      const info = ZONE_INFO[mission.zoneId];
      const reward = mission.rewardItemId ? getItem(mission.rewardItemId) : null;
      const qtySuffix = (mission.rewardQty ?? 1) > 1 ? ` ×${mission.rewardQty}` : '';
      const daysRemaining = Math.max(0, mission.arrivalDay - state.day);
      const status = mission.rewardResolved
        ? reward
          ? `回収済・保管先待ち: ${escapeHtml(reward.name)}${qtySuffix}`
          : '到着処理待ち'
        : daysRemaining <= 0
          ? '到着処理待ち'
          : `Day ${mission.arrivalDay} 到着予定（あと${daysRemaining}日）`;
      return `<div class="salvage-mission-row${mission.rewardResolved ? ' is-ready' : ''}">
        <b>${escapeHtml(info.name)}</b>
        <small class="salvage-mission-eta mono">${status}</small>
      </div>`;
    })
    .join('')}</div>`;
}

function renderSalvageMissionsPaneHtml(state: GameState): string {
  if (state.phase < SALVAGE_CONFIG.unlockPhase) {
    return `<section class="pane" aria-label="派遣中の探査機">
      <div class="pane-head">
        <h2 class="pane-title">派遣中の探査機</h2>
      </div>
      <small class="hint">解禁後に派遣状況が表示されます。</small>
    </section>`;
  }

  const maxSlots = Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage);
  const bodyHtml =
    state.salvageMissions.length === 0
      ? '<small class="hint">派遣中の探査機はありません。</small>'
      : renderSalvageMissionsListHtml(state);

  return `<section class="pane" aria-label="派遣中の探査機">
    <div class="pane-head">
      <h2 class="pane-title">派遣中の探査機（${state.salvageMissions.length}/${maxSlots}）</h2>
      <small class="hint">到着予定日の朝に回収品が届きます</small>
    </div>
    ${bodyHtml}
  </section>`;
}

function renderSalvageDispatchBodyHtml(state: GameState): string {
  const unlockPhase = SALVAGE_CONFIG.unlockPhase;
  const unlockRankLabel = getPhaseConfig(unlockPhase).rankLabel;
  if (state.phase < unlockPhase) {
    return `<small class="hint">宙域サルベージは${escapeHtml(unlockRankLabel)}で解禁されます。</small>`;
  }

  const maxSlots = Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage);
  const openSlots = Math.max(0, maxSlots - state.salvageMissions.length);
  const soldGenres = getSoldGenres(state);
  const genreBadgesHtml =
    soldGenres.length > 0
      ? `<span class="salvage-genre-badges">${soldGenres.map((genreId) => renderGenreBadge(genreId)).join('')}</span>`
      : '';
  const genreGuidanceHtml =
    soldGenres.length > 0
      ? `<div class="salvage-genre-note"><small class="hint">現在販売実績のあるジャンルを中心に回収</small>${genreBadgesHtml}</div>`
      : '<div class="salvage-genre-note"><small class="hint">現在販売実績のあるジャンルを中心に回収します（実績なし時は全ジャンル対象）</small></div>';

  let body = `<small class="hint">派遣枠 ${state.salvageMissions.length} / ${maxSlots} ・ 倉庫満杯時は最大${SALVAGE_CONFIG.dockCapacity}種類のドックへ保管します。</small>${genreGuidanceHtml}`;

  if (state.lv.salvage < 1) {
    body += `<div class="salvage-install-callout">
      <small class="hint salvage-install-hint">※ 設備タブで「サルベージ探査機」を導入すると探査機を派遣できます。</small>
      <button type="button" class="btn-sm btn-pri" data-action="switch-prep-tab" data-tab="facility">設備タブを開く</button>
    </div>`;
  }

  body += `<div class="salvage-zone-list">${(
    Object.entries(SALVAGE_CONFIG.zones) as [SalvageZoneId, (typeof SALVAGE_CONFIG.zones)[SalvageZoneId]][]
  )
    .map(([zoneId, zone]) => {
      const info = ZONE_INFO[zoneId];
      const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
      const { diffClass: costDiffClass, arrow: costArrow } = getCostDiffMeta(
        dispatchCost,
        zone.dispatchCost
      );
      const canDispatch =
        state.phase >= unlockPhase &&
        state.lv.salvage >= zone.unlockFacilityLevel &&
        openSlots > 0 &&
        state.cr >= dispatchCost;
      const lockedText =
        state.phase < unlockPhase
          ? `${unlockRankLabel}で解禁`
          : state.lv.salvage < zone.unlockFacilityLevel
            ? `探査機Lv${zone.unlockFacilityLevel} で解禁`
            : openSlots <= 0
              ? '派遣枠がありません'
              : '';
      const buttonLabel = lockedText
        ? escapeHtml(lockedText)
        : `派遣 <span class="mono${costDiffClass}">${formatNumber(dispatchCost)} CR</span>${costArrow}`;
      return `<div class="salvage-zone-row">
        <div class="salvage-zone-info">
          <div class="salvage-zone-head">
            <b>${escapeHtml(info.name)}</b>
            <span class="salvage-duration-badge mono">所要 ${zone.durationDays}日</span>
          </div>
          <small>${escapeHtml(info.short)}・探査機Lv${zone.unlockFacilityLevel}〜</small>
        </div>
        <button type="button" class="btn-sm ${canDispatch ? 'btn-pri' : ''}" data-action="dispatch-salvage" data-zone="${zoneId}"${canDispatch ? '' : ' disabled'}>
          ${buttonLabel}
        </button>
      </div>`;
    })
    .join('')}</div>`;

  return body;
}

function renderSalvageDockBodyHtml(dockItems: readonly [string, number][]): string {
  if (dockItems.length === 0) {
    return '<small class="hint">受け取り待ちはありません。</small>';
  }
  const rowsHtml = dockItems
    .map(([itemId, qty]) => {
      const item = getItem(itemId);
      if (!item) return '';
      return `<div class="salvage-dock-row">
        <div>${renderItemLabel(itemId, { small: true })}<span class="mono qty-accent">×${qty}</span></div>
        <button type="button" class="btn-sm" data-action="claim-salvage-item" data-id="${escapeHtml(itemId)}" data-qty="${qty}">一括受取</button>
      </div>`;
    })
    .join('');

  return `<button type="button" class="btn-sm btn-pri salvage-claim-all" data-action="claim-salvage-all">受取可能な全品を一括受取</button>
  <div class="salvage-dock-list">${rowsHtml}</div>`;
}

export function renderSalvageViewHtml(state: GameState): string {
  const dockItems = getSalvageDockItems(state);
  return `<div class="view-grid-2col view-salvage-grid">
    <section class="pane" aria-label="宙域サルベージ">
      <div class="pane-head">
        <h2 class="pane-title">宙域サルベージ</h2>
        <small class="hint">探査機を派遣し、各宙域から希少品を回収します</small>
      </div>
      ${renderSalvageDispatchBodyHtml(state)}
    </section>
    <div class="salvage-side-col">
      ${renderSalvageMissionsPaneHtml(state)}
      <section class="pane" aria-label="一時保管ドック">
        <div class="pane-head">
          <h2 class="pane-title">一時保管ドック（${dockItems.length}/${SALVAGE_CONFIG.dockCapacity}種類）</h2>
          <small class="hint">倉庫満杯時の回収品を一時保管します</small>
        </div>
        ${renderSalvageDockBodyHtml(dockItems)}
      </section>
    </div>
  </div>`;
}

export function renderSalvageContent(state: GameState): string {
  const dispatchHtml = renderSalvageDispatchBodyHtml(state);
  if (state.phase < SALVAGE_CONFIG.unlockPhase) {
    return dispatchHtml;
  }
  const missionsHtml = renderSalvageMissionsListHtml(state);
  const dockItems = getSalvageDockItems(state);
  return `${dispatchHtml}${missionsHtml}<div class="salvage-dock">
    <div class="salvage-dock-title">一時保管ドック（${dockItems.length} / ${SALVAGE_CONFIG.dockCapacity}種類）</div>
    ${renderSalvageDockBodyHtml(dockItems)}
  </div>`;
}
