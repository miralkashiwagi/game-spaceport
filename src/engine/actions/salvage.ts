/**
 * サルベージ操作ラッパー（DOM非依存）。
 */
import type { ActionResult, GameState, SalvagePolicy, SalvageZoneId } from '../../types.ts';
import {
  cancelSalvageMission,
  dispatchSalvageMission,
  setSalvagePolicy,
  setSalvageTarget,
  toggleSalvageAutoDispatch,
} from '../salvage.ts';

export function dispatchSalvage(
  state: GameState,
  zoneId: SalvageZoneId,
  policy?: SalvagePolicy,
  isRunning = false,
  options?: { targetItemId?: string | null; autoDispatch?: boolean }
): ActionResult {
  return dispatchSalvageMission(state, zoneId, policy, isRunning, options);
}

export function cancelSalvage(
  state: GameState,
  missionId: string,
  isRunning = false
): ActionResult {
  return cancelSalvageMission(state, missionId, isRunning);
}

export function changeSalvagePolicy(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy,
  isRunning = false
): ActionResult {
  return setSalvagePolicy(state, zoneId, policy, isRunning);
}

export function changeSalvageTarget(
  state: GameState,
  zoneId: SalvageZoneId,
  itemId: string | null,
  isRunning = false
): ActionResult {
  return setSalvageTarget(state, zoneId, itemId, isRunning);
}

export { toggleSalvageAutoDispatch };
