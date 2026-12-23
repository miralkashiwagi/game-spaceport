/**
 * ストーリーカード・情報モーダル・日次リザルト・営業/店舗日誌・開始/読込確認ダイアログ。
 */
import { BUSTLE_CONFIG, WORKSHOP_LEVEL_CONFIG } from '../../config/balance.ts';
import {
  DEBT_DRONE_OVERDUE_LINES,
  OWNER_SCAVENGE_LINES,
  STORY_BEATS,
  getStorySpeaker,
} from '../../data/stories.ts';
import {
  getNeedWorkshopTp,
  getTraderRouteLabel,
  type StartDayShelfWarnings,
} from '../../engine/selectors.ts';
import type {
  DaySummary,
  GameState,
  InfoModalPayload,
  ModalStatRow,
  StoryBeatDef,
  StorySpeakerId,
  WorkshopGrowthKey,
} from '../../types.ts';
import {
  renderEmptyHint,
  renderStatList,
  type StatRow,
} from '../components.ts';
import { escapeHtml, formatClock, formatNumber } from '../format.ts';
import { renderSpeakerPortraitSvg } from '../portraits.ts';
import { renderLogEntriesHtml } from '../renderOps.ts';
import { openConfirmDialog, openModal } from './base.ts';

export function renderDialogueCardHtml(dialogue: {
  readonly speaker: StorySpeakerId;
  readonly text: string;
}): string {
  const speaker = getStorySpeaker(dialogue.speaker);
  const toneClass = speaker.tone === 'owner' ? 'is-owner' : 'is-visitor';
  return `<div class="story-card is-compact ${toneClass}">
    <div class="story-card-main">
      <div class="story-portrait">${renderSpeakerPortraitSvg(dialogue.speaker)}</div>
      <div class="story-body">
        <div class="story-speaker">${escapeHtml(speaker.name)}<span class="story-role">${escapeHtml(speaker.role)}</span></div>
        <p class="story-text">${escapeHtml(dialogue.text)}</p>
      </div>
    </div>
  </div>`;
}

export function renderStoryCardHtml(beat: StoryBeatDef): string {
  if (beat.dialogueLines && beat.dialogueLines.length > 0) {
    const cardsHtml = beat.dialogueLines.map((line) => renderDialogueCardHtml(line)).join('');
    return `<div class="story-dialogue-sequence">
      ${cardsHtml}
      <div class="story-hint">次の目安: ${escapeHtml(beat.hint)}</div>
    </div>`;
  }

  const speaker = getStorySpeaker(beat.speaker);
  const toneClass = speaker.tone === 'owner' ? 'is-owner' : 'is-visitor';
  return `<div class="story-card ${toneClass}">
    <div class="story-card-main">
      <div class="story-portrait">${renderSpeakerPortraitSvg(beat.speaker)}</div>
      <div class="story-body">
        <div class="story-speaker">${escapeHtml(speaker.name)}<span class="story-role">${escapeHtml(speaker.role)}</span></div>
        <p class="story-text">${escapeHtml(beat.text)}</p>
      </div>
    </div>
    <div class="story-hint">次の目安: ${escapeHtml(beat.hint)}</div>
  </div>`;
}

export function openInfoDialog(dialogEl: HTMLDialogElement, payload: InfoModalPayload): void {
  const celebrateBannerHtml = payload.celebration
    ? `<div class="dialog-celebrate-banner is-${payload.celebration}">${
        payload.celebration === 'ending'
          ? '★ INTERSTELLAR GATE ONLINE ★'
          : '✦ GATE RESTORATION COMPLETE ✦'
      }</div>`
    : '';

  const storyHtml = payload.story ? renderStoryCardHtml(payload.story) : '';
  const statsHtml = payload.stats?.length
    ? renderStatList(
        payload.stats.map((row) => ({
          label: row.label,
          value: row.value,
          mono: true,
          color: row.color,
          wrap: row.wrap,
        }))
      )
    : '';

  const linesHtml = payload.lines?.length
    ? `<div class="dialog-lines">${payload.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>`
    : '';

  const dialogueHtml = payload.dialogue ? renderDialogueCardHtml(payload.dialogue) : '';

  openModal(dialogEl, {
    titleHtml: escapeHtml(payload.title),
    bodyHtml: `${celebrateBannerHtml}${storyHtml}${statsHtml}${linesHtml}${dialogueHtml}`,
    closeClass: 'btn-pri btn-full',
    focusOnReplace: true,
    ...(payload.celebration
      ? {
          onBeforeShow: () => {
            if (dialogEl.dataset) {
              dialogEl.dataset.celebration = payload.celebration;
            }
          },
        }
      : {}),
  });
}

export function createDayResultModalPayload(
  summary: DaySummary,
  state: GameState
): InfoModalPayload {
  const stats: ModalStatRow[] = [
    {
      label: '売上',
      value: `${formatNumber(summary.revenue)} CR`,
      ...(summary.isNewRecord ? { color: 'var(--warn)' } : {}),
    },
    {
      label: '純利益',
      value: `${summary.profit >= 0 ? '+' : ''}${formatNumber(summary.profit)} CR`,
      color: summary.profit >= 0 ? 'var(--accent)' : 'var(--err)',
    },
  ];
  if (summary.endReason === 'soldOut') {
    stats.push({
      label: '終了時刻',
      value: `${formatClock(summary.endTick)}（完売終了）`,
      color: 'var(--warn)',
    });
  }
  if (summary.topItem) {
    stats.push({
      label: '本日の売れ筋No.1',
      value: `${summary.topItem.itemName} ×${formatNumber(summary.topItem.qty)} (${formatNumber(summary.topItem.revenue)} CR)`,
      wrap: true,
    });
  }

  const lines: string[] = [];
  if (summary.isNewRecord) {
    lines.push('★ 最高売上更新！（NEW RECORD!）');
  }
  const hasOverdueDeducted = Boolean(summary.overdueDebtDeducted && summary.overdueDebtDeducted > 0);
  const hasOverdueInterest = Boolean(summary.overdueDebtInterest && summary.overdueDebtInterest > 0);
  const finalOverdueRemaining = summary.overdueDebtRemaining ?? state.debt;
  if (hasOverdueDeducted) {
    lines.push(
      hasOverdueInterest
        ? `延滞自動返済：-${formatNumber(summary.overdueDebtDeducted!)} CR`
        : `延滞自動返済：-${formatNumber(summary.overdueDebtDeducted!)} CR（残債 ${formatNumber(finalOverdueRemaining)} CR）`
    );
    if (summary.overdueDebtCleared) {
      lines.push('借金完済！正規ショップ認可＆星間ゲート修復プロジェクトが解禁されました。');
    }
  }
  if (hasOverdueInterest) {
    lines.push(
      `延滞利息：+${formatNumber(summary.overdueDebtInterest!)} CR（残債 ${formatNumber(finalOverdueRemaining)} CR）`
    );
  }
  for (const prod of summary.morningAutoProducers ?? []) {
    const luckyTag = prod.isLucky ? '（好調！）' : '';
    const dockTag = prod.storedToOverflow ? '（一時保管ドックへ）' : '';
    lines.push(
      `自動生産（${prod.producerName}）: ${prod.itemName} ×${formatNumber(prod.qty)}${luckyTag}${dockTag}`
    );
  }
  if (summary.salvageArrivedCount && summary.salvageArrivedCount > 0) {
    lines.push(`サルベージ帰還: 探査機 ${summary.salvageArrivedCount}件が帰還しました`);
  }
  const arrivedRoutes = summary.traderArrivedRoutes ?? [];
  if (arrivedRoutes.length > 0) {
    const routeText = arrivedRoutes.map((r) => getTraderRouteLabel(r)).join('・');
    lines.push(`定期行商入港: ${routeText} が商業区へ到着しました`);
  }
  for (const order of summary.morningAutoOrders ?? []) {
    lines.push(
      `朝補充: ${order.itemName} ×${formatNumber(order.qty)}（−${formatNumber(order.cost)} CR）`
    );
  }
  if (summary.morningAutoScavenge) {
    const scavenge = summary.morningAutoScavenge;
    const destTag =
      scavenge.destination === 'dock'
        ? '（一時保管ドックへ）'
        : scavenge.destination === 'shelf_new'
          ? '（陳列棚へ配置）'
          : '';
    lines.push(
      `ゴミ回収: ${scavenge.itemName} ×${formatNumber(scavenge.qty)}${destTag}`
    );
  }
  if (summary.boomEnded) {
    lines.push(`ブームが去りました（店の賑わい ${BUSTLE_CONFIG.bustlePostBoomValue}% から再スタート）`);
  } else if (summary.boomDaysRemaining && summary.boomDaysRemaining > 0) {
    lines.push(`🔥 ブーム継続中！（あと${summary.boomDaysRemaining}日・賑わい100%維持）`);
  }
  if (summary.workshopGrowth && summary.workshopGrowth.tpGained > 0) {
    const wg = summary.workshopGrowth;
    const growthLabels: Record<WorkshopGrowthKey, string> = {
      enEfficiency: '消費EN効率',
      successRate: '基礎成功率',
      mutationRate: '基礎変異率',
      reputation: '工房の評判（来客数アップ）',
    };
    if (wg.levelsGained > 0) {
      stats.push({
        label: '工房レベル',
        value: `Lv${wg.prevLevel} → Lv${wg.newLevel}（+${formatNumber(wg.tpGained)} EXP）`,
        color: 'var(--accent)',
        wrap: true,
      });
      const statParts = (Object.entries(wg.gainedCounts) as [WorkshopGrowthKey, number][])
        .filter(([, count]) => count > 0)
        .map(([key, count]) => `${growthLabels[key]} +${count}`);
      const milestoneParts = wg.unlockedMilestones.map((lv) => {
        const idx = (WORKSHOP_LEVEL_CONFIG.materialDiscountLevels as readonly number[]).indexOf(lv);
        return idx >= 0 ? `必要素材 -${idx + 1}個解放` : `Lv${lv}到達`;
      });
      const parts = [...statParts, ...milestoneParts];
      lines.push(
        `★ 工房Lv ${wg.prevLevel} → ${wg.newLevel} UP！${parts.length > 0 ? `（${parts.join('・')}）` : ''}`
      );
    } else {
      lines.push(
        `工房EXP集計: +${formatNumber(wg.tpGained)} EXP（工房Lv${state.workshopLevel} / ${formatNumber(state.workshopExp)}/${formatNumber(getNeedWorkshopTp(state.workshopLevel))} EXP）`
      );
    }
  }

  const hasOverduePenaltyWithDebt =
    (hasOverdueDeducted || hasOverdueInterest) &&
    !state.debtCleared &&
    state.debt > 0;
  const scavengeDialogue = summary.morningAutoScavenge
    ? {
        speaker: 'owner' as const,
        text: OWNER_SCAVENGE_LINES[Math.max(0, state.day - 1) % OWNER_SCAVENGE_LINES.length],
      }
    : undefined;
  const dialogue =
    scavengeDialogue ??
    (arrivedRoutes.length > 0
      ? {
          speaker: 'trader' as const,
          text: '港に着いたぞ！掘り出し物を揃えてあるから、市場タブを覗いていきな。',
        }
      : hasOverduePenaltyWithDebt
        ? {
            speaker: 'debtDrone' as const,
            text: DEBT_DRONE_OVERDUE_LINES[0],
          }
        : !state.debtCleared && state.debt > 0 && state.day === 2
          ? {
              speaker: 'debtDrone' as const,
              text: 'ピピッ。営業お疲れさまです。借金は1,000 CR単位でいつでも返済可能ですよ。',
            }
          : undefined);

  return {
    title: `Day ${summary.finishedDay} 営業終了`,
    stats,
    ...(lines.length > 0 ? { lines } : {}),
    ...(dialogue ? { dialogue } : {}),
  };
}

export function openLogDialog(dialogEl: HTMLDialogElement, state: GameState): void {
  openModal(dialogEl, {
    titleHtml: '営業ログ',
    bodyHtml: `<div class="log-box log-box-modal" aria-live="off">${renderLogEntriesHtml(state)}</div>`,
  });
}

export function openStoryLogDialog(dialogEl: HTMLDialogElement, state: GameState): void {
  const seenBeats = STORY_BEATS.filter((beat) => state.seenStories.includes(beat.id));
  const bodyHtml =
    seenBeats.length > 0
      ? `<div class="story-log-list">${seenBeats
          .map(
            (beat) => `<article class="story-log-entry">
              <h3 class="story-log-entry-title">${escapeHtml(beat.title)}</h3>
              ${renderStoryCardHtml(beat)}
            </article>`
          )
          .join('')}</div>`
      : renderEmptyHint('まだ記録がありません。', 'story-log-empty');

  openModal(dialogEl, {
    titleHtml: '店舗日誌',
    bodyHtml,
  });
}

export function openStartDayConfirmDialog(
  dialogEl: HTMLDialogElement,
  warnings: StartDayShelfWarnings
): void {
  const stats: StatRow[] = [];
  if (warnings.emptySlots.length > 0) {
    const emptyLabels = warnings.emptySlots.map((idx) => `#${idx + 1}`).join(', ');
    stats.push({
      label: '未セットの棚:',
      value: `${emptyLabels}（${warnings.emptySlots.length}枠）`,
      mono: true,
      wrap: true,
    });
  }
  if (warnings.zeroStockSlots.length > 0) {
    const zeroLabels = warnings.zeroStockSlots
      .map((slot) => `#${slot.slotIndex + 1} ${slot.itemName}`)
      .join('、');
    stats.push({
      label: '在庫0の棚:',
      value: zeroLabels,
      wrap: true,
    });
  }

  openConfirmDialog(dialogEl, {
    title: 'このまま営業を開始しますか？',
    lines: ['販売できる在庫が用意されていない棚があります。'],
    stats,
    confirmLabel: 'このまま営業開始',
    confirmAction: 'confirm-start-day',
    variant: 'warn',
  });
}

export function openImportSaveConfirmDialog(
  dialogEl: HTMLDialogElement,
  fileName: string,
  importedState: GameState
): void {
  openConfirmDialog(dialogEl, {
    title: 'セーブデータを読み込みますか？',
    lines: ['現在のセーブデータは読み込んだ内容で上書きされます。'],
    stats: [
      { label: 'ファイル名', value: fileName, wrap: true },
      { label: '進行日数', value: `${formatNumber(importedState.day)} 日目`, mono: true },
      { label: '所持金', value: `${formatNumber(importedState.cr)} CR`, mono: true },
    ],
    confirmLabel: '置き換える',
    confirmAction: 'confirm-import-save',
    variant: 'danger',
  });
}
