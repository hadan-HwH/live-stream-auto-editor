import { isFileMeme, type MemeLabel, type ShelvedMeme } from '@/core/meme';

const { lorecut } = window;

/** 짤로 하는 일. 방송에서 저장한 짤과 파일로 넣은 짤은 부르는 이름만 다르다. */
export const actionsFor = (meme: ShelvedMeme) =>
  isFileMeme(meme)
    ? {
        change: (label: MemeLabel) => lorecut.changeFileMeme(meme.id, label),
        mute: (isMuted: boolean) => lorecut.muteFileMeme(meme.id, isMuted),
        show: () => lorecut.showFileMeme(meme.id),
        remove: () => lorecut.removeFileMeme(meme.id),
      }
    : {
        change: (label: MemeLabel) => lorecut.changeMeme(meme.id, label),
        mute: (isMuted: boolean) => lorecut.muteMeme(meme.id, isMuted),
        show: () => lorecut.showMeme(meme.id),
        remove: () => lorecut.deleteMeme(meme.id),
      };
