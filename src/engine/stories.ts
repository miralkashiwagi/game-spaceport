/**
 * 節目ストーリーの既読管理と発火条件判定（DOM非依存・v2）。
 */
import { BONUS_BANQUET_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import { getStoryBeat } from '../data/stories.ts';
import type {
  GameState,
  GateStage,
  InfoModalPayload,
  StoryBeatDef,
  StoryBeatId,
} from '../types.ts';
import {
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isSalvageZoneUnlocked,
} from './selectors.ts';

const GATE_STAGE_STORY_IDS: Readonly<Record<Exclude<GateStage, 0>, StoryBeatId>> = Object.freeze({
  1: 'gate_stage_1',
  2: 'gate_stage_2',
  3: 'gate_stage_3',
  4: 'gate_stage_4',
  5: 'gate_stage_5',
});

export function getGateStageStoryId(stage: Exclude<GateStage, 0>): StoryBeatId {
  return GATE_STAGE_STORY_IDS[stage];
}

export function hasSeenStory(state: GameState, id: StoryBeatId): boolean {
  return state.seenStories.includes(id);
}

export function markStorySeen(state: GameState, id: StoryBeatId): boolean {
  if (hasSeenStory(state, id)) {
    return false;
  }
  state.seenStories.push(id);
  return true;
}

export function createStoryModalPayload(id: StoryBeatId): InfoModalPayload {
  const beat = getStoryBeat(id);
  return {
    title: beat.title,
    story: beat,
  };
}

export function collectPendingPostDayStories(state: GameState): StoryBeatDef[] {
  const pending: StoryBeatDef[] = [];

  if (
    !hasSeenStory(state, 'first_auto_supply') &&
    ITEMS.some((item) => isMorningAutoUnlocked(state, item.id) || isRealtimeAutoUnlocked(state, item.id))
  ) {
    markStorySeen(state, 'first_auto_supply');
    pending.push(getStoryBeat('first_auto_supply'));
  }

  if (
    !hasSeenStory(state, 'first_rebuild_unlock') &&
    ITEMS.some((item) => Boolean(item.rebuild) && isRebuildUnlocked(state, item.id))
  ) {
    markStorySeen(state, 'first_rebuild_unlock');
    pending.push(getStoryBeat('first_rebuild_unlock'));
  }

  if (
    !hasSeenStory(state, 'first_trader_visit') &&
    state.traderBeacon &&
    (state.trader.route !== null || state.trader.activeRoutes.length > 0)
  ) {
    markStorySeen(state, 'first_trader_visit');
    pending.push(getStoryBeat('first_trader_visit'));
  }

  if (!hasSeenStory(state, 'salvage_deep_unlock') && isSalvageZoneUnlocked(state, 'f3')) {
    markStorySeen(state, 'salvage_deep_unlock');
    pending.push(getStoryBeat('salvage_deep_unlock'));
  }

  if (state.end === true && !hasSeenStory(state, BONUS_BANQUET_CONFIG.unlockStoryId)) {
    markStorySeen(state, BONUS_BANQUET_CONFIG.unlockStoryId);
    pending.push(getStoryBeat(BONUS_BANQUET_CONFIG.unlockStoryId));
  }

  return pending;
}
