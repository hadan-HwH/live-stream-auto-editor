import { describe, expect, it } from 'vitest';
import { amend, record, redo, startHistory, undo } from '@/core/history';

describe('되돌리기', () => {
  const edited = record(record(startHistory('처음'), '하나'), '둘');

  it('한 일을 차례로 되돌리고 다시 한다', () => {
    expect(undo(edited).now).toBe('하나');
    expect(undo(undo(edited)).now).toBe('처음');
    expect(redo(undo(edited))).toEqual(edited);
  });

  it('되돌릴 것이나 다시 할 것이 없으면 그대로 둔다', () => {
    const start = startHistory('처음');
    expect(undo(start)).toBe(start);
    expect(redo(edited)).toBe(edited);
  });

  it('되돌린 다음 새로 고치면 다시 할 것이 없어진다', () => {
    const next = record(undo(edited), '셋');
    expect(redo(next)).toBe(next);
    expect(undo(next).now).toBe('하나');
  });

  it('바뀐 것이 없으면 기록하지 않는다', () => {
    expect(record(edited, edited.now)).toBe(edited);
  });

  it('지운 짤이 되돌리기로 다시 나오지 않도록 기록 전체를 고칠 수 있다', () => {
    const fixed = amend(undo(edited), (text) => `${text}!`);
    expect([undo(fixed).now, fixed.now, redo(fixed).now]).toEqual(['처음!', '하나!', '둘!']);
  });
});
