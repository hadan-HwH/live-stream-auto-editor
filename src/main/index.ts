import { basename, extname, join } from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  safeStorage,
  shell,
} from 'electron';
import { addressProblem, providerOf, type AiDraft, type AiFailure } from '@/core/ai';
import type {
  Bounds,
  ClipKind,
  FindProgress,
  FindResult,
  ToMake,
  LoreCutApi,
  MakeChoice,
  ReplayState,
  VideoResult,
} from '@/core/api';
import { chatLines } from '@/core/chat-overlay';
import { josa } from '@/core/josa';
import { translate } from '@/core/language';
import { isReplay, parseReplayLink, replayUrl } from '@/core/replay-link';
import type { TranscriptUpdate } from '@/core/transcript';
import { AiError, listModels } from './ai-client';
import { AiSettings } from './ai-settings';
import { Editor } from './editor';
import { VideoError } from './ffmpeg';
import { FileMemes, type FileMemePlace } from './file-memes';
import { findBroadcast, openBroadcast } from './find';
import { Frames } from './frames';
import { Library } from './library';
import { loudnessIn } from './loudness';
import { AiEditor } from './ai-editor';
import { Preferences } from './preferences';
import { ReplayPlayer } from './replay-player';
import { aiUrl, settings, siteUrl } from './settings';
import { ReplayError } from './site';
import { linkSource, startFromVideo } from './source';
import { Store } from './store';
import { Transcriber } from './transcribe';
import { allowVideoScheme, serveVideos } from './video-scheme';

app.setPath('userData', settings.dataDir);
// 방송 사이트에 보내는 이름에서 앱 이름을 뺀다. Electron의 원래 이름만 남는다.
app.userAgentFallback = app.userAgentFallback.replace(new RegExp(` ${app.name}/\\S+`, 'i'), '');
if (settings.hidden) app.dock?.hide();
allowVideoScheme();

const VIDEO_FILES = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'ts', 'flv'];
const SOUND_FILES = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus'];
const MEDIA_FILES = [...VIDEO_FILES, ...SOUND_FILES, 'png', 'jpg', 'jpeg', 'webp'];

/** 화면이 부를 수 있는 것. 이름과 모양은 LoreCutApi를 따른다. */
function handle<K extends Exclude<keyof LoreCutApi, 'language'>>(
  name: K,
  run: (...args: Parameters<LoreCutApi[K]>) => unknown,
) {
  ipcMain.handle(name, (_, ...args) => run(...(args as Parameters<LoreCutApi[K]>)));
}

/** 영상 파일을 다루다가 실패하면 이유로 바꿔 화면에 알린다. */
async function attempt<T>(run: () => Promise<T>): Promise<VideoResult<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (error) {
    console.error(error);
    return { ok: false, reason: error instanceof VideoError ? error.reason : 'failed' };
  }
}

/** AI를 부르다가 실패하면 이유로 바꿔 화면에 알린다. */
async function tryAi<T extends object>(
  run: () => Promise<T>,
): Promise<({ ok: true } & T) | AiFailure> {
  try {
    return { ok: true, ...(await run()) };
  } catch (error) {
    // 회사가 보낸 글에는 부탁한 내용이 섞여 있을 수 있어서 기록에는 이유만 남긴다.
    if (!(error instanceof AiError)) console.error(error);
    const { reason, detail } = error instanceof AiError ? error : new AiError('failed');
    return { ok: false, reason, ...(detail && { detail }) };
  }
}

function start() {
  const store = new Store(join(settings.dataDir, 'lorecut.db'));
  const library = new Library(store, settings.memeDir);
  const preferences = new Preferences(join(settings.dataDir, 'preferences.json'));
  const tr = (text: string, ...values: string[]) =>
    translate(preferences.language(), text, ...values);
  const fileMemes = new FileMemes(store, preferences.language);
  const editor = new Editor(store, library, settings.shortDir);
  const pathOf = (kind: ClipKind, id: number) => {
    if (kind === 'source') return store.source(id)?.path;
    if (kind === 'meme') return library.pathOf(id);
    return kind === 'file' ? editor.filePath(id) : undefined;
  };
  serveVideos((kind, id) => {
    return pathOf(kind as ClipKind, id);
  }, new Frames());
  const window = createWindow();
  type News = FindProgress | ReplayState | TranscriptUpdate | number;
  const send = (channel: string, value: News) => {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  };
  const replay = new ReplayPlayer(window, (state) => send('replayState', state));
  // 화면을 새로 고치면 재생하던 것도 닫는다.
  window.webContents.on('did-navigate', () => replay.close());

  let finding: AbortController | undefined;
  const find = async (link: string): Promise<FindResult> => {
    const parsed = parseReplayLink(link);
    if (!parsed.ok) return parsed;
    finding?.abort();
    const { signal } = (finding = new AbortController());
    try {
      const id = await findBroadcast(store, parsed, {
        fetch: (url, init) => net.fetch(siteUrl(String(url)), init),
        signal,
        onProgress: (progress) => send('findProgress', progress),
      });
      return { ok: true, id };
    } catch (error) {
      if (signal.aborted) return { ok: false, reason: 'stopped' };
      console.error(error);
      return { ok: false, reason: error instanceof ReplayError ? error.reason : 'unexpected' };
    }
  };

  const transcriber = new Transcriber(store, (update) => send('transcriptUpdate', update));
  const quitting = new AbortController();
  const chooseVideo = async (message: string) => {
    const { filePaths } = await dialog.showOpenDialog(window, {
      message,
      properties: ['openFile'],
      filters: [{ name: tr('영상'), extensions: VIDEO_FILES }],
    });
    return filePaths[0];
  };
  const beginWithVideo = async () => {
    const path = await chooseVideo(tr('장면을 찾을 영상 파일을 고르세요'));
    if (!path) return undefined;
    return attempt(async () => {
      const { id, isNew } = await startFromVideo(store, path, preferences.language());
      if (isNew) void transcriber.start(id);
      return { id };
    });
  };
  const chooseSource = async (broadcastId: number) => {
    const path = await chooseVideo(tr('이 방송의 영상 파일을 고르세요'));
    if (!path) return undefined;
    return attempt(async () => {
      const source = await linkSource(store, broadcastId, path);
      // 0원이고 밖으로 보내는 것도 없어서 묻지 않고 시작한다.
      void transcriber.start(broadcastId);
      return { source };
    });
  };

  const chooseMedia = async (message: string, isOne = false) => {
    const { filePaths } = await dialog.showOpenDialog(window, {
      message,
      properties: isOne ? ['openFile'] : ['openFile', 'multiSelections'],
      filters: [{ name: tr('영상, 그림, 소리'), extensions: MEDIA_FILES }],
    });
    return filePaths;
  };
  /** 받은 파일이나 고른 파일을 넣는다. 고르지 않고 닫으면 undefined */
  const bringIn = async <T>(
    paths: string[],
    add: (known: string[]) => Promise<{ added: T[]; failed: string[] }>,
  ) => {
    if (paths.length === 0) return undefined;
    // 끌어다 놓은 것에는 읽지 못하는 파일이 섞여 있을 수 있다.
    const isKnown = (path: string) => MEDIA_FILES.includes(extname(path).slice(1).toLowerCase());
    const { added, failed } = await add(paths.filter(isKnown));
    const unknown = paths.filter((path) => !isKnown(path)).map((path) => basename(path));
    return { added, failed: [...failed, ...unknown] };
  };
  const addFiles = async (given?: string[]) =>
    bringIn(
      given ?? (await chooseMedia(tr('편집에 넣을 영상, 그림, 소리를 고르세요'))),
      editor.addFiles,
    );
  const addFileMemes = async (place: FileMemePlace, given?: string[]) => {
    const { entry, channel } = place;
    const shelf = channel === null ? tr('공용 밈') : tr('{0}의 짤', channel);
    const name = entry ? tr(entry) : shelf;
    const to = josa(name, '으로', '로');
    const message = tr('{0}{1} 넣을 영상, 그림, 소리를 고르세요', name, to);
    return bringIn(given ?? (await chooseMedia(message, Boolean(place.entry))), (paths) =>
      fileMemes.add(paths, place),
    );
  };
  const findFileMeme = async (id: number) => {
    const [path] = await chooseMedia(tr('옮긴 파일을 고르세요'), true);
    if (!path) return undefined;
    return attempt(async () => {
      await fileMemes.find(id, path);
      return {};
    });
  };

  let making: AbortController | undefined;
  const makeShort = async (editId: number, choice: MakeChoice, what: ToMake) => {
    const { signal } = (making = new AbortController());
    const result = await attempt(() =>
      editor.makeShort(editId, {
        ...choice,
        ...what,
        onProgress: (ratio) => send('shortProgress', ratio),
        signal: AbortSignal.any([signal, quitting.signal]),
      }),
    );
    return signal.aborted ? undefined : result;
  };

  const aiSettings = new AiSettings(join(settings.dataDir, 'ai.json'), safeStorage);
  const aiFetch = (url: string, init?: RequestInit) => net.fetch(aiUrl(url), init);
  const aiEditor = new AiEditor(aiSettings, aiFetch, preferences.language, (id) => {
    const view = editor.open(id);
    const speech = (one: number) => transcriber.speech(one);
    return view && { view, speech, chat: (one) => chatLines(store.messages(one)) };
  });
  const modelsOf = async (draft: AiDraft) => {
    const target = aiSettings.fill(draft);
    if (!target.key && target.provider !== 'custom') throw new AiError('noKey');
    const problem = target.provider === 'custom' && addressProblem(target.address ?? '');
    if (problem) throw new AiError('failed', problem);
    return listModels(target, aiFetch, AbortSignal.timeout(20_000));
  };
  const saveAi = async (draft: AiDraft) => {
    try {
      await modelsOf(draft);
    } catch (error) {
      // 직접 적은 서버에는 모델 목록이 없을 수 있다.
      const isListless = error instanceof AiError && error.reason === 'badModel';
      if (draft.provider !== 'custom' || !isListless) throw error;
    }
    aiSettings.save(draft);
    return {};
  };

  handle('broadcasts', () => store.broadcasts());
  handle('find', find);
  handle('stopFinding', () => finding?.abort());
  handle('startFromVideo', beginWithVideo);
  handle('setChannel', (broadcastId, channel) => store.setChannel(broadcastId, channel));
  handle('open', (id) => {
    const view = openBroadcast(store, id);
    return view && { ...view, transcript: transcriber.view(id) };
  });
  handle('judge', (broadcastId, candidate) => store.judge(broadcastId, candidate));
  handle('trim', (broadcastId, candidate, scene) => store.trim(broadcastId, candidate, scene));
  handle('linkSource', chooseSource);
  handle('moveSource', (broadcastId, offsetMs) => store.moveSource(broadcastId, offsetMs));
  handle('startTranscript', (broadcastId) => void transcriber.start(broadcastId));
  handle('setSpoken', (broadcastId, language) => transcriber.setLanguage(broadcastId, language));
  handle('stopTranscript', () => transcriber.stop());
  handle('copyText', (text) => clipboard.writeText(text));
  handle('saveMeme', (broadcastId, candidate, draft) =>
    attempt(() =>
      library.save(broadcastId, candidate, draft, {
        onProgress: (ratio) => send('saveProgress', ratio),
        signal: quitting.signal,
      }),
    ),
  );
  handle('memes', () => library.all());
  handle('showMeme', (id) => {
    const path = library.pathOf(id);
    if (path) shell.showItemInFolder(path);
  });
  handle('changeMeme', (id, label) => library.change(id, label));
  handle('muteMeme', (id, isMuted) => store.muteMeme(id, isMuted));
  handle('deleteMeme', (id) => library.remove(id, (path) => shell.trashItem(path)));
  handle('fileMemes', () => fileMemes.all());
  handle('addFileMemes', addFileMemes);
  handle('changeFileMeme', (id, label) => fileMemes.change(id, label));
  handle('muteFileMeme', (id, isMuted) => fileMemes.mute(id, isMuted));
  handle('findFileMeme', findFileMeme);
  handle('removeFileMeme', (id) => fileMemes.remove(id));
  handle('showFileMeme', (id) => {
    const path = fileMemes.pathOf(id);
    if (path) shell.showItemInFolder(path);
  });
  handle('edits', () => store.edits.all());
  handle('startEdit', (broadcastId) => editor.start(broadcastId));
  handle('startNewEdit', (broadcastId) => editor.startNew(broadcastId));
  handle('openEdit', (id) => editor.open(id));
  handle('saveEdit', (id, edit) => store.edits.save(id, edit));
  handle('deleteEdit', (id) => store.edits.delete(id));
  handle('addFiles', addFiles);
  handle('removeFile', (id) => store.removeFile(id));
  handle('speech', (id) => transcriber.speech(id));
  handle('chat', (id) => chatLines(store.messages(id)));
  handle('loudness', (kind, id, block) => {
    const path = pathOf(kind, id);
    return path ? loudnessIn(path, block) : new Uint8Array();
  });
  handle('saveBeside', (name, kind, content) =>
    shell.showItemInFolder(editor.saveBeside(name, kind === 'srt' ? 'srt' : 'png', content)),
  );
  handle('makeShort', makeShort);
  handle('stopShort', () => making?.abort());
  handle('showShort', (id) => {
    const path = editor.pathOf(id);
    if (path) shell.showItemInFolder(path);
  });
  // 화면은 문구를 그리기 전에 언어를 알아야 해서, 켜질 때 한 번 기다려 받는다.
  ipcMain.on('language', (event) => (event.returnValue = preferences.language()));
  handle('setLanguage', (language) => preferences.setLanguage(language));
  handle('ai', () => aiSettings.view());
  handle('aiModels', (draft) => tryAi(async () => ({ models: await modelsOf(draft) })));
  handle('saveAi', (draft) => tryAi(() => saveAi(draft)));
  handle('forgetAi', (provider) => aiSettings.forget(provider));
  handle('openKeyPage', async (provider) => {
    const { keyPage } = providerOf(provider);
    if (keyPage) await shell.openExternal(keyPage);
  });
  handle('askAi', (id, prompt, board) => tryAi(() => aiEditor.ask(id, prompt, board)));
  handle('stopAi', () => aiEditor.stop());
  handle('play', (broadcastId, atMs, untilMs) => {
    const broadcast = store.broadcast(broadcastId);
    if (broadcast && isReplay(broadcast)) replay.play(broadcast, atMs, untilMs);
  });
  handle('pauseReplay', () => replay.pause());
  handle('placeReplay', (bounds: Bounds) => replay.place(bounds));
  handle('closeReplay', () => replay.close());
  handle('openInBrowser', async (broadcastId, atMs) => {
    const broadcast = store.broadcast(broadcastId);
    if (broadcast && isReplay(broadcast)) await shell.openExternal(replayUrl(broadcast, atMs));
  });

  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    // 받아쓰거나 짤, 숏츠를 만들던 중이면 그만두고, 만들던 파일을 치운다.
    transcriber.stop();
    aiEditor.stop();
    quitting.abort();
    store.close();
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1000,
    minHeight: 700,
    show: false,
    title: '라이브 방송 자동 편집기',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0b' : '#f9f9f9',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.js'),
      sandbox: true,
      // 다른 창에 가려져도 편집본이 끊기지 않고 이어서 재생되게 한다.
      backgroundThrottling: false,
    },
  });
  if (!settings.hidden) window.once('ready-to-show', () => window.show());
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void window.loadURL(devUrl);
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  return window;
}

// 같은 기록을 두 앱이 함께 고치지 않도록 하나만 켠다.
if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();
