/**
 * 節目ストーリーの既読管理と発火条件判定（DOM非依存）。
 */
import { ITEMS } from '../data/registry.ts';
import { getStoryBeat } from '../data/stories.ts';
import type { GameState, InfoModalPayload, StoryBeatDef, StoryBeatId } from '../types.ts';
import {
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
} from './selectors.ts';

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

  if (state.day >= 2 && !hasSeenStory(state, 'first_day_end')) {
    markStorySeen(state, 'first_day_end');
    pending.push(getStoryBeat('first_day_end'));
  }

  if (
    !hasSeenStory(state, 'first_rebuild_unlock') &&
    ITEMS.some((item) => Boolean(item.rebuild) && isRebuildUnlocked(state, item.id))
  ) {
    markStorySeen(state, 'first_rebuild_unlock');
    pending.push(getStoryBeat('first_rebuild_unlock'));
  }

  if (
    !hasSeenStory(state, 'first_auto_supply') &&
    ITEMS.some((item) => isMorningAutoUnlocked(state, item.id) || isRealtimeAutoUnlocked(state, item.id))
  ) {
    markStorySeen(state, 'first_auto_supply');
    pending.push(getStoryBeat('first_auto_supply'));
  }

  if (!hasSeenStory(state, 'first_trader') && state.trader.route !== null) {
    markStorySeen(state, 'first_trader');
    pending.push(getStoryBeat('first_trader'));
  }

  return pending;
}
