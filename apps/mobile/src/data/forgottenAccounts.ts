/**
 * The marks of accounts whose data leaves this phone (data/forget.ts says when an account is marked;
 * ADR 0058). Every mark has a generation, new each time the account is marked, even while it is
 * marked already: what acts on a mark (a readmission, the launch deletion) ends only the mark it began
 * with, so a mark recorded meanwhile (a 401 `account_deleted` during a readmission) stays.
 */

/** The device storage the marks live in (expo-sqlite/kv-store on the phone). */
export interface MarkStore {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
}

export interface ForgottenAccounts {
  /** Marks the account with a new generation (marked already or not). */
  mark(userId: string): void;
  /** The generation of the account's mark, or null when it is not marked. */
  generation(userId: string): number | null;
  /** The marked accounts. */
  list(): readonly string[];
  /** Ends the account's mark if it is still this generation; true if it ended. */
  end(userId: string, generation: number): boolean;
}

const KEY = 'deleted-account-marks';

/** `last` is the latest generation given, over every account, so no generation is ever given twice. */
interface Marks {
  last: number;
  marks: Record<string, number>;
}

export function createForgottenAccounts(store: MarkStore): ForgottenAccounts {
  const read = (): Marks => JSON.parse(store.getItemSync(KEY) ?? '{"last":0,"marks":{}}') as Marks;
  const write = (m: Marks) => store.setItemSync(KEY, JSON.stringify(m));
  return {
    mark(userId) {
      const m = read();
      const generation = m.last + 1;
      write({ last: generation, marks: { ...m.marks, [userId]: generation } });
    },
    generation: (userId) => read().marks[userId] ?? null,
    list: () => Object.keys(read().marks),
    end(userId, generation) {
      const m = read();
      if (m.marks[userId] !== generation) return false;
      const marks = { ...m.marks };
      delete marks[userId];
      write({ last: m.last, marks });
      return true;
    },
  };
}
