import { describe, expect, it } from 'vitest';
import { parseReplayLink, replayUrl } from '@/core/replay-link';

describe('parseReplayLink', () => {
  it.each([
    'https://chzzk.naver.com/video/12345678',
    'https://chzzk.naver.com/video/12345678?currentTime=17590',
    'http://m.chzzk.naver.com/video/12345678/',
    'chzzk.naver.com/video/12345678',
    '  https://chzzk.naver.com/video/12345678  ',
  ])('치지직 다시보기 링크에서 번호를 읽는다: %s', (input) => {
    expect(parseReplayLink(input)).toEqual({ ok: true, platform: 'chzzk', videoNo: '12345678' });
  });

  it.each([
    'https://vod.sooplive.com/player/123456789',
    'https://vod.sooplive.com/player/123456789?change_second=20000',
    'https://vod.sooplive.co.kr/player/123456789',
    'http://vod.afreecatv.com/PLAYER/STATION/123456789',
    'vod.sooplive.com/player/123456789/embed',
  ])('SOOP 다시보기 링크에서 번호를 읽는다: %s', (input) => {
    expect(parseReplayLink(input)).toEqual({ ok: true, platform: 'soop', videoNo: '123456789' });
  });

  it.each([
    'https://www.youtube.com/watch?v=aBcDeFgH_12',
    'https://www.youtube.com/watch?app=desktop&v=aBcDeFgH_12&t=3600s',
    'https://m.youtube.com/watch?v=aBcDeFgH_12',
    'https://youtube.com/live/aBcDeFgH_12?si=abc',
    'https://youtu.be/aBcDeFgH_12?t=10',
  ])('유튜브 링크에서 번호를 읽는다: %s', (input) => {
    expect(parseReplayLink(input)).toEqual({
      ok: true,
      platform: 'youtube',
      videoNo: 'aBcDeFgH_12',
    });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['https://chzzk.naver.com/live/0123456789abcdef0123456789abcdef', 'live'],
    ['https://play.sooplive.com/streamer1/298765432', 'live'],
    ['https://play.sooplive.co.kr/streamer1', 'live'],
    ['https://chzzk.naver.com/clips/abcDEF123', 'clip'],
    ['https://vod.sooplive.com/player/123456791/catch', 'clip'],
    ['https://www.youtube.com/shorts/aBcDeFgH_12', 'clip'],
    ['https://chzzk.naver.com/0123456789abcdef0123456789abcdef', 'unknown'],
    ['https://www.sooplive.com/station/streamer1', 'unknown'],
    ['https://www.youtube.com/@my_channel/streams', 'unknown'],
    ['https://www.youtube.com/watch?v=abc', 'unknown'],
    ['https://example.com/video/12345678', 'unknown'],
    ['https://notyoutube.com/watch?v=aBcDeFgH_12', 'unknown'],
    ['새벽곰', 'unknown'],
  ])('다시보기 링크가 아니면 이유를 알려준다: %s', (input, reason) => {
    expect(parseReplayLink(input)).toEqual({ ok: false, reason });
  });
});

describe('replayUrl', () => {
  it.each([
    ['chzzk', '12345678', 'https://chzzk.naver.com/video/12345678?currentTime=17590'],
    ['soop', '123456789', 'https://vod.sooplive.com/player/123456789?change_second=17590'],
    ['youtube', 'aBcDeFgH_12', 'https://www.youtube.com/watch?v=aBcDeFgH_12&t=17590'],
  ] as const)('그 시각부터 재생되는 주소를 만든다: %s', (platform, videoNo, url) => {
    expect(replayUrl({ platform, videoNo }, 17_590_900)).toBe(url);
  });

  it.each([
    ['chzzk', '12345678', 'https://chzzk.naver.com/video/12345678'],
    ['soop', '123456789', 'https://vod.sooplive.com/player/123456789'],
    ['youtube', 'aBcDeFgH_12', 'https://www.youtube.com/watch?v=aBcDeFgH_12'],
  ] as const)(
    '시각이 없으면 다시보기 주소만 만들고, 그 주소는 다시 읽을 수 있다: %s',
    (platform, videoNo, url) => {
      expect(replayUrl({ platform, videoNo })).toBe(url);
      expect(parseReplayLink(url)).toEqual({ ok: true, platform, videoNo });
    },
  );
});
