/**
 * 設備投資タブの設備一覧描画。
 */
import { FACILITIES } from '../data/registry.ts';
import {
  getFacilityUnlockPhase,
  getPhaseConfig,
  getReactorLevelBonus,
  isFacilityLocked,
} from '../engine/selectors.ts';
import type { GameState } from '../types.ts';
import { renderSegmentToggle } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderFacilityListHtml(state: GameState): string {
  return FACILITIES.map((facility) => {
    const lv = state.lv[facility.id] || 0;
    const maxLv = facility.costs.length;
    const locked = isFacilityLocked(state, facility);
    const isMax = lv >= maxLv;
    const unlockPhase = getFacilityUnlockPhase(facility);
    const requiredRank = getPhaseConfig(unlockPhase).rankLabel;

    if (locked && lv === 0) {
      if (unlockPhase > state.phase + 1) {
        return '';
      }
      const teaserDesc =
        state.phase === 1
          ? `正規ショップ認可（${requiredRank}）で導入可能になります`
          : `${requiredRank}へ昇格すると導入可能になります`;
      return `<div class="row is-locked-teaser">
        <div class="row-main">
          <b>新規設備</b>
          <small>${escapeHtml(teaserDesc)}</small>
        </div>
        <span class="lock-run">
          <button type="button" disabled>要${escapeHtml(requiredRank)}</button>
        </span>
      </div>`;
    }

    let toggleHtml = '';
    if (facility.toggle && lv > 0) {
      const enabled = !state[facility.toggle.stateKey];
      toggleHtml = renderSegmentToggle({
        labelHtml: escapeHtml(facility.toggle.label),
        ariaLabel: facility.name,
        action: 'toggle-facility',
        enabled,
        attrs: { 'data-id': facility.id },
        className: 'facility-toggle',
      });
    }

    const actionHtml = isMax
      ? '<span class="mono qty-accent">MAX</span>'
      : `<span class="lock-run">
          <button type="button" class="${locked ? '' : 'btn-pri'}" data-action="upgrade-facility" data-id="${escapeHtml(facility.id)}"${locked ? ' disabled' : ''}>
            ${locked ? `要${requiredRank}` : `${formatNumber(facility.costs[lv])} CR`}
          </button>
        </span>`;

    const affordable = !locked && !isMax && state.cr >= facility.costs[lv];
    const nextHintHtml =
      facility.id === 'reactor' && !locked && !isMax
        ? `<small>次のLvでEN上限 +${getReactorLevelBonus(lv + 1)}</small>`
        : '';

    return `<div class="row${affordable ? ' is-affordable' : ''}">
      <div class="row-main">
        <b>${escapeHtml(facility.name)}</b>
        <span class="mono qty-accent">Lv${lv}/${maxLv}</span>
        <small>${escapeHtml(facility.description)}</small>
        ${nextHintHtml}
        ${toggleHtml}
      </div>
      ${actionHtml}
    </div>`;
  }).join('');
}
