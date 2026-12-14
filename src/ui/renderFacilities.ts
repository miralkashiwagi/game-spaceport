/**
 * 設備タブ左ペイン（店舗・工房設備7種 ＋ 自動生産ユニット5種）描画（v2）。
 */
import { AUTO_PRODUCERS, FACILITIES } from '../data/registry.ts';
import {
  getAutoProducerMaxCount,
  getAutoProducerPrice,
  isAutoProducerUnlocked,
  isFacilityLevelUnlocked,
} from '../engine/selectors.ts';
import type { GameState } from '../types.ts';
import { renderSegmentToggle } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderFacilityListHtml(state: GameState): string {
  return FACILITIES.map((facility) => {
    const lv = state.lv[facility.id] || 0;
    const maxLv = facility.costs.length;
    const isMax = lv >= maxLv;
    const nextLv = lv + 1;
    const nextUnlocked = isMax || isFacilityLevelUnlocked(state, facility.id, nextLv);
    const requiredStage = facility.requiredGateStageByLevel?.[lv] ?? 0;
    const affordable = !isMax && nextUnlocked && state.cr >= facility.costs[lv];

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

    const lockLabel =
      facility.requiresDebtCleared && !state.debtCleared
        ? '借金完済で解放'
        : `ゲート${requiredStage * 20}%で解放`;

    const actionHtml = isMax
      ? '<span class="mono qty-accent">MAX</span>'
      : !nextUnlocked
        ? `<span class="lock-run">
            <button type="button" disabled>${lockLabel}</button>
          </span>`
        : `<span class="lock-run">
            <button type="button" class="btn-pri" data-action="upgrade-facility" data-id="${escapeHtml(facility.id)}"${affordable ? '' : ' disabled'}>
              ${formatNumber(facility.costs[lv])} CR
            </button>
          </span>`;

    return `<div class="row${affordable ? ' is-affordable' : ''}${!nextUnlocked ? ' is-locked-teaser' : ''}">
      <div class="row-main">
        <b>${escapeHtml(facility.name)}</b>
        <span class="mono qty-accent">Lv${lv}/${maxLv}</span>
        <small style="display:block">${escapeHtml(facility.description)}</small>
        ${toggleHtml}
      </div>
      ${actionHtml}
    </div>`;
  }).join('');
}

export function renderAutoProducerListHtml(state: GameState): string {
  return AUTO_PRODUCERS.map((producer) => {
    const count = state.autoProducers[producer.id] || 0;
    const maxCount = getAutoProducerMaxCount(state, producer.id);
    const isHardMax = count >= producer.maxCount;
    const isDebtCapped = !isHardMax && count >= maxCount;
    const unlocked = isAutoProducerUnlocked(state, producer.id);
    const price = getAutoProducerPrice(producer.id, count);
    const affordable = !isHardMax && !isDebtCapped && unlocked && state.cr >= price;

    const toggleHtml =
      count > 0
        ? renderSegmentToggle({
            labelHtml: '稼働状態',
            ariaLabel: `${producer.name} 稼働`,
            action: 'toggle-auto-producer',
            enabled: Boolean(state.autoProducerEnabled[producer.id]),
            attrs: { 'data-id': producer.id },
            className: 'facility-toggle',
          })
        : '';

    const actionHtml = isHardMax
      ? '<span class="mono qty-accent">MAX</span>'
      : isDebtCapped
        ? `<span class="lock-run">
            <button type="button" disabled>完済で最大${producer.maxCount}台</button>
          </span>`
        : !unlocked
          ? `<span class="lock-run">
              <button type="button" disabled>ゲート${producer.requiredGateStage * 20}%で解放</button>
            </span>`
          : `<span class="lock-run">
              <button type="button" class="btn-pri" data-action="buy-auto-producer" data-id="${escapeHtml(producer.id)}"${affordable ? '' : ' disabled'}>
                ${count === 0 ? '導入' : '増設'} ${formatNumber(price)} CR
              </button>
            </span>`;

    return `<div class="row${affordable ? ' is-affordable' : ''}${!unlocked ? ' is-locked-teaser' : ''}">
      <div class="row-main">
        <b>${escapeHtml(producer.name)}</b>
        <span class="mono ${count > 0 ? 'qty-accent' : ''}">${count}/${maxCount}台</span>
        <small style="display:block">${escapeHtml(producer.description)}</small>
        ${toggleHtml}
      </div>
      ${actionHtml}
    </div>`;
  }).join('');
}

export function renderFacilitiesLeftPaneHtml(state: GameState): string {
  return `<div class="facility-sections">
    <div class="detail-section" style="margin-top:0">
      <div class="detail-section-title">店舗・工房設備</div>
      <div class="facility-list">${renderFacilityListHtml(state)}</div>
    </div>
    <div class="detail-section" style="margin-top:14px;padding-top:10px;border-top:1px dashed var(--line)">
      <div class="detail-section-title">自動生産ユニット（定額・維持費 0 CR・毎朝自動納品）</div>
      <div class="facility-list">${renderAutoProducerListHtml(state)}</div>
    </div>
  </div>`;
}
