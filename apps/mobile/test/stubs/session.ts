// Stands in for src/auth/session.ts in render tests: no Supabase, no stored session.
export const signOut = async () => {};
export const useSession = <T,>(select: (s: { user: { id: string } | null }) => T): T => select({ user: null });
