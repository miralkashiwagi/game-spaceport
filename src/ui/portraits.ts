/**
 * ストーリーモーダル・店舗日誌・バナー用のシルエット風インラインSVGポートレート。
 */
import type { StorySpeakerId } from '../types.ts';

export function renderSpeakerPortraitSvg(speakerId: StorySpeakerId): string {
  switch (speakerId) {
    case 'owner':
      return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <circle cx="24" cy="24" r="22" fill="#081322" stroke="#4de2c5" stroke-width="1.6"/>
  <circle cx="24" cy="24" r="19.5" fill="#0c1b2e" stroke="#4de2c5" stroke-opacity="0.28" stroke-width="0.9" stroke-dasharray="3 2"/>
  <path d="M10 37.5 C11.5 32.5 16 30.2 20.2 29.4 L20.4 26.8 C18.5 25.4 17.5 23.1 17.5 20.2 C17.5 15.6 20.3 12.6 24 12.6 C27.7 12.6 30.5 15.6 30.5 20.2 C30.5 23.1 29.5 25.4 27.6 26.8 L27.8 29.4 C32 30.2 36.5 32.5 38 37.5 A19.5 19.5 0 0 1 10 37.5 Z" fill="#123146" stroke="#4de2c5" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M17.2 18.8 C17.5 14.3 20.4 11.8 24.4 11.8 C27.8 11.8 30.6 14 31 18.5 C29.2 17.6 26.8 17.2 24 17.2 C21.2 17.2 18.8 17.7 17.2 18.8 Z" fill="#18425c"/>
  <rect x="16.8" y="14.2" width="14.4" height="3.2" rx="1.6" fill="#091524" stroke="#4de2c5" stroke-width="1"/>
  <circle cx="20.6" cy="15.8" r="2.3" fill="#0b2234" stroke="#4de2c5" stroke-width="1.2"/>
  <circle cx="27.4" cy="15.8" r="2.3" fill="#0b2234" stroke="#4de2c5" stroke-width="1.2"/>
  <circle cx="20.6" cy="15.8" r="1" fill="#4de2c5" fill-opacity="0.7"/>
  <circle cx="27.4" cy="15.8" r="1" fill="#4de2c5" fill-opacity="0.7"/>
  <path d="M18.2 30.2 L24 34.4 L29.8 30.2" fill="none" stroke="#4de2c5" stroke-opacity="0.65" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

    case 'debtDrone':
      return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <circle cx="24" cy="24" r="22" fill="#180d14" stroke="#ff6b7a" stroke-width="1.6"/>
  <circle cx="24" cy="24" r="19.5" fill="#21121c" stroke="#ff6b7a" stroke-opacity="0.3" stroke-width="0.9" stroke-dasharray="3 2"/>
  <path d="M12 16 L17 18 M36 16 L31 18" stroke="#f5c542" stroke-width="1.4" stroke-linecap="round"/>
  <ellipse cx="12" cy="15.5" rx="3.2" ry="1.1" fill="#ff6b7a" fill-opacity="0.5"/>
  <ellipse cx="36" cy="15.5" rx="3.2" ry="1.1" fill="#ff6b7a" fill-opacity="0.5"/>
  <line x1="24" y1="8.5" x2="24" y2="14" stroke="#ff6b7a" stroke-width="1.2" stroke-linecap="round"/>
  <circle cx="24" cy="8.2" r="1.4" fill="#ff6b7a"/>
  <rect x="14" y="14" width="20" height="17" rx="6" fill="#2c1824" stroke="#ff6b7a" stroke-width="1.3"/>
  <rect x="17" y="18.2" width="14" height="7" rx="3.5" fill="#0d080c" stroke="#ff6b7a" stroke-opacity="0.65" stroke-width="1"/>
  <circle cx="24" cy="21.7" r="2.3" fill="#ff5c6c"/>
  <circle cx="24.7" cy="21" r="0.7" fill="#ffd4d9"/>
  <path d="M18.5 27.6 H29.5" stroke="#f5c542" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M17.5 31.5 L15.5 36.5 M30.5 31.5 L32.5 36.5 M21 33.5 H27" fill="none" stroke="#ff6b7a" stroke-opacity="0.8" stroke-width="1.2" stroke-linecap="round"/>
</svg>`;

    case 'inspector':
      return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <circle cx="24" cy="24" r="22" fill="#0e1320" stroke="#f5c542" stroke-width="1.6"/>
  <circle cx="24" cy="24" r="19.5" fill="#131928" stroke="#f5c542" stroke-opacity="0.28" stroke-width="0.9" stroke-dasharray="3 2"/>
  <path d="M10 37.5 C11.4 32.3 15.8 30 20.5 29.2 L20.8 26.6 C18.9 25.3 17.8 23.1 17.8 20.3 L17.8 18 L30.2 18 L30.2 20.3 C30.2 23.1 29.1 25.3 27.2 26.6 L27.5 29.2 C32.2 30 36.6 32.3 38 37.5 A19.5 19.5 0 0 1 10 37.5 Z" fill="#1d263d" stroke="#f5c542" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M15.4 15.8 L17.4 10.6 L30.6 10.6 L32.6 15.8 Z" fill="#172033" stroke="#f5c542" stroke-width="1.1" stroke-linejoin="round"/>
  <path d="M14.5 16.2 Q24 14.8 33.5 16.2 L31.6 18 Q24 16.9 16.4 18 Z" fill="#f5c542"/>
  <circle cx="24" cy="13.1" r="1.1" fill="#f5c542"/>
  <rect x="18.2" y="19.2" width="11.6" height="2.6" rx="1.2" fill="#f5c542" fill-opacity="0.9"/>
  <path d="M13 33.2 L17.6 31.4 M35 33.2 L30.4 31.4 M20.5 29.6 L24 33.8 L27.5 29.6" fill="none" stroke="#f5c542" stroke-opacity="0.7" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

    case 'trader':
      return `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
  <circle cx="24" cy="24" r="22" fill="#0e1320" stroke="#f5c542" stroke-width="1.6"/>
  <circle cx="24" cy="24" r="19.5" fill="#141a29" stroke="#f5c542" stroke-opacity="0.28" stroke-width="0.9" stroke-dasharray="3 2"/>
  <path d="M10 37.5 C11.4 32.6 14.2 30 16.8 27.6 L19.2 29.2 L20.4 26.8 C18.5 25.3 17.5 23 17.5 20 C17.5 15.4 20.4 12.2 24.2 12.2 C28 12.2 30.6 15.3 30.6 20 C30.6 23 29.6 25.3 27.7 26.8 L28.9 29.2 L31.2 27.6 C33.8 30 36.6 32.6 38 37.5 A19.5 19.5 0 0 1 10 37.5 Z" fill="#23253a" stroke="#f5c542" stroke-width="1.2" stroke-linejoin="round"/>
  <path d="M16.5 27.5 L21 32.8 L24 30.4 L27 32.8 L31.5 27.5" fill="none" stroke="#f5c542" stroke-opacity="0.75" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M15.8 35.8 L28.8 30.2" fill="none" stroke="#f5c542" stroke-opacity="0.55" stroke-width="1.2" stroke-linecap="round"/>
  <rect x="29.6" y="18.2" width="2.8" height="4.8" rx="1.2" fill="#f5c542"/>
  <path d="M30.8 22.8 Q30 25.2 25.4 25.2" fill="none" stroke="#f5c542" stroke-width="1.2" stroke-linecap="round"/>
  <circle cx="24.6" cy="25.2" r="1.1" fill="#ffe082"/>
</svg>`;
  }
}
