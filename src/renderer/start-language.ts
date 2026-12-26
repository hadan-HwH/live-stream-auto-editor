import { setLanguage } from '@/core/language';

// 다른 파일은 불러올 때 문구를 읽는다. 그래서 main.tsx가 이 파일을 맨 먼저 불러온다.
const { language } = window.lorecut;
setLanguage(language);
document.documentElement.lang = language;
