import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { FindProgress, LoreCutApi, ReplayState } from '@/core/api';
import type { TranscriptUpdate } from '@/core/transcript';

const listen =
  <T>(channel: string) =>
  (listener: (value: T) => void) => {
    const onMessage = (_: unknown, value: T) => listener(value);
    ipcRenderer.on(channel, onMessage);
    return () => void ipcRenderer.off(channel, onMessage);
  };

const api: LoreCutApi = {
  broadcasts: () => ipcRenderer.invoke('broadcasts'),
  find: (link) => ipcRenderer.invoke('find', link),
  stopFinding: () => ipcRenderer.invoke('stopFinding'),
  onFindProgress: listen<FindProgress>('findProgress'),
  startFromVideo: () => ipcRenderer.invoke('startFromVideo'),
  setChannel: (broadcastId, channel) => ipcRenderer.invoke('setChannel', broadcastId, channel),
  open: (id) => ipcRenderer.invoke('open', id),
  judge: (broadcastId, candidate) => ipcRenderer.invoke('judge', broadcastId, candidate),
  trim: (broadcastId, candidate, scene) =>
    ipcRenderer.invoke('trim', broadcastId, candidate, scene),
  linkSource: (broadcastId) => ipcRenderer.invoke('linkSource', broadcastId),
  moveSource: (broadcastId, offsetMs) => ipcRenderer.invoke('moveSource', broadcastId, offsetMs),
  startTranscript: (broadcastId) => ipcRenderer.invoke('startTranscript', broadcastId),
  setSpoken: (broadcastId, language) => ipcRenderer.invoke('setSpoken', broadcastId, language),
  stopTranscript: () => ipcRenderer.invoke('stopTranscript'),
  onTranscriptUpdate: listen<TranscriptUpdate>('transcriptUpdate'),
  copyText: (text) => ipcRenderer.invoke('copyText', text),
  saveMeme: (broadcastId, candidate, draft) =>
    ipcRenderer.invoke('saveMeme', broadcastId, candidate, draft),
  onSaveProgress: listen<number>('saveProgress'),
  memes: () => ipcRenderer.invoke('memes'),
  showMeme: (id) => ipcRenderer.invoke('showMeme', id),
  changeMeme: (id, label) => ipcRenderer.invoke('changeMeme', id, label),
  muteMeme: (id, isMuted) => ipcRenderer.invoke('muteMeme', id, isMuted),
  deleteMeme: (id) => ipcRenderer.invoke('deleteMeme', id),
  fileMemes: () => ipcRenderer.invoke('fileMemes'),
  addFileMemes: (place, paths) => ipcRenderer.invoke('addFileMemes', place, paths),
  changeFileMeme: (id, label) => ipcRenderer.invoke('changeFileMeme', id, label),
  muteFileMeme: (id, isMuted) => ipcRenderer.invoke('muteFileMeme', id, isMuted),
  findFileMeme: (id) => ipcRenderer.invoke('findFileMeme', id),
  removeFileMeme: (id) => ipcRenderer.invoke('removeFileMeme', id),
  showFileMeme: (id) => ipcRenderer.invoke('showFileMeme', id),
  edits: () => ipcRenderer.invoke('edits'),
  startEdit: (broadcastId) => ipcRenderer.invoke('startEdit', broadcastId),
  startNewEdit: (broadcastId) => ipcRenderer.invoke('startNewEdit', broadcastId),
  openEdit: (id) => ipcRenderer.invoke('openEdit', id),
  saveEdit: (id, edit) => ipcRenderer.invoke('saveEdit', id, edit),
  deleteEdit: (id) => ipcRenderer.invoke('deleteEdit', id),
  addFiles: (paths) => ipcRenderer.invoke('addFiles', paths),
  pathOf: (file) => webUtils.getPathForFile(file),
  removeFile: (id) => ipcRenderer.invoke('removeFile', id),
  speech: (broadcastId) => ipcRenderer.invoke('speech', broadcastId),
  chat: (broadcastId) => ipcRenderer.invoke('chat', broadcastId),
  loudness: (kind, id, block) => ipcRenderer.invoke('loudness', kind, id, block),
  saveBeside: (name, kind, content) => ipcRenderer.invoke('saveBeside', name, kind, content),
  makeShort: (editId, choice, what) => ipcRenderer.invoke('makeShort', editId, choice, what),
  stopShort: () => ipcRenderer.invoke('stopShort'),
  onShortProgress: listen<number>('shortProgress'),
  showShort: (id) => ipcRenderer.invoke('showShort', id),
  language: ipcRenderer.sendSync('language'),
  setLanguage: (language) => ipcRenderer.invoke('setLanguage', language),
  ai: () => ipcRenderer.invoke('ai'),
  aiModels: (draft) => ipcRenderer.invoke('aiModels', draft),
  saveAi: (draft) => ipcRenderer.invoke('saveAi', draft),
  forgetAi: (provider) => ipcRenderer.invoke('forgetAi', provider),
  openKeyPage: (provider) => ipcRenderer.invoke('openKeyPage', provider),
  askAi: (editId, prompt, board) => ipcRenderer.invoke('askAi', editId, prompt, board),
  stopAi: () => ipcRenderer.invoke('stopAi'),
  play: (broadcastId, atMs, untilMs) => ipcRenderer.invoke('play', broadcastId, atMs, untilMs),
  pauseReplay: () => void ipcRenderer.invoke('pauseReplay'),
  placeReplay: (bounds) => void ipcRenderer.invoke('placeReplay', bounds),
  closeReplay: () => void ipcRenderer.invoke('closeReplay'),
  onReplayState: listen<ReplayState>('replayState'),
  openInBrowser: (broadcastId, atMs) => ipcRenderer.invoke('openInBrowser', broadcastId, atMs),
};

contextBridge.exposeInMainWorld('lorecut', api);
