import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { LANGUAGES, type Language } from '@/core/language';

/** 앱의 언어. 고른 적이 없거나 파일이 망가졌으면 한국어다 */
export class Preferences {
  constructor(private readonly path: string) {}

  language = (): Language => {
    if (!existsSync(this.path)) return 'ko';
    try {
      const { language } = JSON.parse(readFileSync(this.path, 'utf8')) as { language?: unknown };
      return LANGUAGES.find(([key]) => key === language)?.[0] ?? 'ko';
    } catch (error) {
      console.error(error);
      return 'ko';
    }
  };

  setLanguage(language: Language) {
    writeFileSync(this.path, JSON.stringify({ language }));
  }
}
