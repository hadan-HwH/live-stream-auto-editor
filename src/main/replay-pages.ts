import type { Platform } from '@/core/replay-link';

/** 다시보기 페이지 안에서 돌릴 코드. 영상과 광고를 알아보고 옮기는 법이 사이트마다 다르다. */
export interface ReplayPageCode {
  /** 페이지가 쓰는 재생기를 직접 불러야 하면 true. 아니면 페이지의 코드와 섞이지 않게 따로 돌린다 */
  inPage?: true;
  /** 지금 모습(ReplayPage)을 읽는다. 본편을 찾을 수 없으면 null */
  look: string;
  /** 그 시각으로 옮겨 재생한다 */
  seek: (atMs: number) => string;
  pause: string;
  /** 영상을 화면에 꽉 채우는 단추 */
  fillButton: string;
  /** 영상을 꽉 채워도 남는 채팅창을 닫는 단추. 남지 않으면 없다 */
  closeChatButton?: string;
}

const run = (code: string) => `(() => {${code}})()`;

/** 광고와 본편의 영상 태그가 따로 있다. 이름이 없어서 길이로 구별한다. */
const chzzk = (durationMs: number): ReplayPageCode => {
  const find = `
    const videos = [...document.querySelectorAll('video')];
    const main = videos.find((v) => Math.abs(v.duration * 1000 - ${durationMs}) < 60000);`;
  return {
    look: run(`${find}
      if (!main) return null;
      const isPlaying = (v) => !v.paused && !v.ended && v.readyState > 1;
      if (videos.some((v) => v !== main && isPlaying(v))) return { adPlaying: true };
      const atMs = Math.round(main.currentTime * 1000);
      return { adPlaying: false, atMs, paused: main.paused };`),
    seek: (atMs) =>
      run(`${find}
        if (!main) return;
        main.currentTime = ${atMs / 1_000};
        main.play();`),
    pause: run(`${find}
      main?.pause();`),
    fillButton: `[...document.querySelectorAll('button')].find((b) =>
      /전체\\s*화면/.test(b.getAttribute('aria-label') ?? b.textContent))`,
    closeChatButton: `[...document.querySelectorAll('button')].find((b) =>
      /채팅.*닫기/.test(b.textContent) && b.checkVisibility())`,
  };
};

/**
 * 긴 방송은 여러 파일로 나뉘고, 영상 태그의 시각은 그 파일의 처음부터 센다.
 * 그래서 시각을 재고 옮기는 것은 페이지의 재생기(vodCore)에 맡긴다. 파일을 바꾸는 동안에는 잠깐 본편이 없다.
 */
const soop = (): ReplayPageCode => ({
  inPage: true,
  look: run(`
    const ad = document.querySelector('#adVideo');
    if (ad && !ad.paused && !ad.ended && ad.checkVisibility()) return { adPlaying: true };
    const main = document.querySelector('#video');
    const { playerController: player, fileItems = [] } = window.vodCore ?? {};
    if (!main || main.readyState < 1 || !player || player.isChangeFileSeeking) return null;
    const passed = fileItems.slice(0, player.playIdx).reduce((sum, f) => sum + Number(f.duration), 0);
    const atMs = Math.round((passed + main.currentTime) * 1000);
    return { adPlaying: false, atMs, paused: main.paused };`),
  // 멈춘 채로 다른 파일로 옮기면 다시 재생되지 않는다. 그래서 재생부터 하고 옮긴다.
  seek: (atMs) =>
    run(`
      window.vodCore?.play();
      window.vodCore?.seek(${atMs / 1_000});`),
  pause: run(`
    window.vodCore?.pause();`),
  fillButton: `document.querySelector('.btn_fullScreen_mode')`,
});

/** 광고가 본편과 같은 영상 태그에서 나온다. 광고 중에는 플레이어에 표시가 붙는다. */
const youtube = (): ReplayPageCode => {
  const main = `document.querySelector('#movie_player video')`;
  return {
    look: run(`
      const player = document.querySelector('#movie_player');
      if (player?.classList.contains('ad-showing')) return { adPlaying: true };
      const main = ${main};
      if (!main || main.readyState < 1) return null;
      return { adPlaying: false, atMs: Math.round(main.currentTime * 1000), paused: main.paused };`),
    seek: (atMs) =>
      run(`
        const main = ${main};
        if (!main) return;
        main.currentTime = ${atMs / 1_000};
        main.play();`),
    pause: run(`
      ${main}?.pause();`),
    fillButton: `document.querySelector('.ytp-fullscreen-button')`,
    closeChatButton: `document.querySelector('#chatframe')?.contentDocument
      ?.querySelector('#close-button button')`,
  };
};

export const REPLAY_PAGES: Record<Platform, (durationMs: number) => ReplayPageCode> = {
  chzzk,
  soop,
  youtube,
};
