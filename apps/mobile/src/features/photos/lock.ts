/**
 * The photo lock's state (lifestyle O-6): whether a user has passed the fingerprint, face or screen
 * lock since the app came to the front. It is kept per signed-in user, so one account's unlock never
 * opens another's photos, and it is forgotten when the app goes to the background and when that user
 * signs out. RN-free: service.ts passes the lock setting and the system check.
 */
export interface PhotoLock {
  /** True when the lock is off, already passed for this user, or passed now. */
  unlock(owner: string): Promise<boolean>;
  /** The user just passed the check (turning the lock on). */
  passed(owner: string): void;
  /** Forgets one user's unlock (signed out), or everyone's (the app went to the background). */
  forget(owner?: string): void;
}

export function createPhotoLock(d: { isOn: (owner: string) => Promise<boolean>; check: () => Promise<boolean> }): PhotoLock {
  const unlocked = new Set<string>();
  return {
    async unlock(owner) {
      if (unlocked.has(owner) || !(await d.isOn(owner))) return true;
      if (!(await d.check())) return false;
      unlocked.add(owner);
      return true;
    },
    passed: (owner) => void unlocked.add(owner),
    forget(owner) {
      if (owner === undefined) unlocked.clear();
      else unlocked.delete(owner);
    },
  };
}
