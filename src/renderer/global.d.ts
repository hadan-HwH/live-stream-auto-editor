import type { LoreCutApi } from '@/core/api';

declare global {
  interface Window {
    lorecut: LoreCutApi;
  }
}
