// Stands in for src/api/client.ts in render tests: no session and no network. A test says what the server answers;
// answers are parsed by the caller's schema, as the real client does.
import type { z } from 'zod';

export const server: { answer: (method: string, path: string, body: unknown) => unknown } = {
  answer: () => {
    throw new Error('say what the server answers first');
  },
};
export const api = async <S extends z.ZodType>(path: string, schema: S, init?: RequestInit): Promise<z.infer<S>> => schema.parse(await server.answer(init?.method ?? 'GET', path, init?.body ? JSON.parse(String(init.body)) : undefined));
export const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export const command = async () => {
  throw new Error('no server');
};
