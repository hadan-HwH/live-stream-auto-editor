import { t } from './language';
import type { EditView } from './api';
import { boardMs, placeOf } from './board';
import type { Board, Clip } from './edit';
import { EFFECTS } from './effect';
import { josa } from './josa';
import { splitOf, SPLITS } from './panes';
import { formatClock, formatSceneLength } from './time';
import { layOut } from './timeline';
import type { Span } from './types';

// 부탁하기 전과 뒤의 편집본을 견줘 바뀐 것을 센다. 언어 모델이 적은 말은 보지 않는다.

export interface Change {
  /** 편집본의 어디인지. 한 곳이 아니면 비어 있다 */
  atMs?: number;
  text: string;
  /** 바뀐 것이 아니라 그대로 둔 것을 알리는 줄인지 */
  isKept?: boolean;
}

type Names = Pick<EditView, 'memes' | 'fileMemes' | 'files'>;
type Scene = Extract<Clip, { kind: 'scene' }>;

const scenesOn = (b: Board) => b.clips.filter((c): c is Scene => c.kind === 'scene');
const sum = (list: Span[]) => list.reduce((ms, c) => ms + c.endMs - c.startMs, 0);
const meets = (a: Scene, b: Scene) =>
  a.broadcastId === b.broadcastId && a.startMs < b.endMs && b.startMs < a.endMs;
const quoted = (text: string, closed: string, open: string) =>
  `‘${text}’${josa(text, closed, open)}`;
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const LOOKS: [what: string, of: (clip: Clip) => unknown][] = [
  [t('화면 배치를'), (c) => [c.framing, c.panes]],
  [t('빠르기를'), (c) => c.speed ?? 1],
  [t('소리 크기를'), (c) => c.volume ?? 1],
  [t('움직임을'), (c) => c.motion],
  [t('색을'), (c) => c.tone],
  [t('전환을'), (c) => c.transition],
  [t('채팅을'), (c) => c.chat],
];

export function changesOf(before: Board, after: Board, names: Names): Change[] {
  if (isSame(before, after)) return [];
  const out: Change[] = [];
  const say = (text: string, atMs?: number) =>
    out.push(atMs === undefined ? { text } : { atMs, text });
  const nameOf = (c: Clip) => {
    if (c.kind === 'scene') return t('장면');
    if (c.kind === 'meme') return names.memes.find((m) => m.id === c.memeId)?.name ?? t('짤');
    const meme = names.fileMemes.find((m) => m.media.id === c.fileId);
    return meme?.name ?? names.files.find((f) => f.id === c.fileId)?.name ?? t('파일');
  };
  const [was, now] = [boardMs(before), boardMs(after)];
  if (Math.abs(was - now) >= 100)
    say(t('길이 {0} → {1}', formatClock(was, true), formatClock(now, true)));

  const [old, left] = [scenesOn(before), scenesOn(after)];
  const gone = old.filter((a) => !left.some((b) => meets(a, b)));
  if (gone.length > 0) say(t('장면 {0}개를 뺐어요', gone.length));
  const kept = left.filter((b) => old.some((a) => meets(a, b)));
  const cutMs = sum(old.filter((a) => !gone.includes(a))) - sum(kept);
  if (cutMs >= 100) say(t('남은 장면에서 {0}를 잘라냈어요', formatSceneLength(cutMs)));
  const fresh = left.length - kept.length;
  if (fresh > 0) say(t('장면 {0}개를 넣었어요', fresh));

  const all = (b: Board) => [...b.clips, ...b.over, ...b.sounds];
  const known = new Map(all(before).map((c) => [c.id, c]));
  const rest = new Set(all(after).map((c) => c.id));
  const removed = all(before).filter((c) => !rest.has(c.id) && !gone.includes(c as Scene));
  for (const c of removed)
    if (c.kind !== 'scene') say(t('{0} 뺐어요', quoted(nameOf(c), '을', '를')));
  for (const { clip, fromMs } of layOut(after.clips))
    if (!known.has(clip.id) && clip.kind !== 'scene')
      say(t('{0} 넣었어요', quoted(nameOf(clip), '을', '를')), fromMs);
  for (const [laid, verb] of [
    [after.over, '{0} 얹었어요'],
    [after.sounds, '{0} 깔았어요'],
  ] as const)
    for (const c of laid)
      if (!known.has(c.id))
        say(t(verb, quoted(nameOf(c), '을', '를')), placeOf(after, c.id)!.startMs);

  const order = (b: Board, on: Board) => {
    const ids = new Set(on.clips.map((c) => c.id));
    return b.clips.map((c) => c.id).filter((id) => ids.has(id));
  };
  if (!isSame(order(before, after), order(after, before))) say(t('순서를 바꿨어요'));

  const splitsOn = (b: Board) => new Set(scenesOn(b).map((c) => splitOf(c.panes)));
  const [split] = splitsOn(after);
  const isSplit = splitsOn(after).size === 1 && split && !splitsOn(before).has(split);
  if (isSplit) say(t('캠과 게임을 나눠 놓았어요({0})', SPLITS.find(([key]) => key === split)![1]));
  for (const [what, of] of LOOKS) {
    if (isSplit && what === LOOKS[0]![0]) continue;
    const count = all(after).filter((c) => {
      const one = known.get(c.id);
      return one && !isSame(of(one), of(c));
    }).length;
    if (count > 0) say(t('클립 {0}개의 {1} 바꿨어요', count, what));
  }

  const lost = (a: { id: number }[], b: { id: number }[]) =>
    a.filter(({ id }) => !b.some((one) => one.id === id)).length;
  const lostEffects = lost(before.effects, after.effects);
  if (lostEffects > 0) say(t('효과 {0}개를 뺐어요', lostEffects));
  const labelOf = (kind: string) => EFFECTS.find((one) => one.kind === kind)!.label;
  for (const e of after.effects) {
    const one = before.effects.find(({ id }) => id === e.id);
    const label = labelOf(e.kind);
    if (!one)
      say(
        e.endMs >= now - 50
          ? t('끝까지 {0}', label)
          : t('{0}까지 {1}', formatClock(e.endMs, true), label),
        e.startMs,
      );
    else if (one.amount !== e.amount) say(t('{0}의 세기를 바꿨어요', label), e.startMs);
  }

  const [captions, texts] = [true, false].map((isCaption) => {
    const of = (b: Board) => b.texts.filter((one) => Boolean(one.isCaption) === isCaption);
    return {
      lost: lost(of(before), of(after)),
      added: of(after).filter((one) => lost([one], before.texts)),
    };
  }) as [{ lost: number; added: Board['texts'] }, { lost: number; added: Board['texts'] }];
  const { length } = captions.added;
  if (length > 0)
    say(
      captions.lost > 0
        ? t('자막 {0}개를 새로 깔았어요', length)
        : t('자막 {0}개를 깔았어요', length),
    );
  else if (captions.lost > 0) say(t('자막 {0}개를 뺐어요', captions.lost));
  if (texts.lost > 0) say(t('글자 {0}개를 뺐어요', texts.lost));
  for (const { text, startMs } of texts.added)
    say(t('글자 {0} 넣었어요', quoted(text, '을', '를')), startMs);
  for (const { id, isCaption, text, startMs } of after.texts) {
    const one = before.texts.find((o) => o.id === id);
    if (one && one.text !== text)
      say(`${isCaption ? t('자막') : t('글자')} ‘${one.text}’ → ‘${text}’`, startMs);
  }
  if (before.canvas.ratio !== after.canvas.ratio)
    say(t('화면 비율을 {0}로 바꿨어요', after.canvas.ratio));
  if (before.canvas.background !== after.canvas.background) say(t('배경을 바꿨어요'));
  if (out.length === 0) say(t('편집본을 조금 고쳤어요'));
  const byHand = after.texts.filter(
    (one) => one.byHand && before.texts.some((o) => o.id === one.id && o.text === one.text),
  );
  if (byHand.length > 0)
    out.push({ text: t('직접 고친 자막 {0}개는 그대로예요', byHand.length), isKept: true });
  return out;
}
