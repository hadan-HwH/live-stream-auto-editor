import type { DatabaseSync } from 'node:sqlite';

/** 하다가 실패하면 하나도 하지 않은 것으로 되돌린다. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
