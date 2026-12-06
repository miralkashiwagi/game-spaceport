/**
 * デバッグモード有効化判定・メモリ専用セーブ保護セッション（v2）。
 */

export interface DebugSession {
  readonly enabled: boolean;
  readonly memoryOnly: boolean;
  activateMemoryOnly(): void;
}

/**
 * URLクエリ文字列に `debug=1` または `debug=true` が含まれるかを判定する。
 */
export function isDebugQueryEnabled(search?: string): boolean {
  const rawSearch =
    search !== undefined ? search : typeof window !== 'undefined' ? window.location.search : '';
  if (!rawSearch) return false;
  const params = new URLSearchParams(rawSearch);
  const val = params.get('debug');
  return val === '1' || val === 'true';
}

/**
 * デバッグセッションを生成する。
 * - `?debug=1` / `?debug=true`: 最初から `enabled: true`, `memoryOnly: true`（既存セーブ保護）
 * - `isDev` のみ: `enabled: true`, 初期 `memoryOnly: false`（操作実行時に `activateMemoryOnly()` で切替）
 */
export function createDebugSession(options?: {
  search?: string;
  isDev?: boolean;
}): DebugSession {
  const queryEnabled = isDebugQueryEnabled(options?.search);
  const enabled = queryEnabled || Boolean(options?.isDev);
  let memoryOnly = queryEnabled;

  return {
    enabled,
    get memoryOnly(): boolean {
      return memoryOnly;
    },
    activateMemoryOnly(): void {
      if (enabled) {
        memoryOnly = true;
      }
    },
  };
}
