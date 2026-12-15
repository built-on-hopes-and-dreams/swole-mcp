import { ASSISTANT_MODEL } from '@swole/shared';
import RNBlobUtil from 'react-native-blob-util';
import { llm, wrapAsync } from 'react-native-executorch';
import { createSynchronizable, createWorkletRuntime, scheduleOnRN, type WorkletRuntime } from 'react-native-worklets';
import { useLoadedModel } from '../models/loaded';
import { localPath } from '../models/native';
import { recordRun } from '../models/timing';
import type { Assistant } from './assistant';

/**
 * Hammer 2.1 0.5B on the phone (react-native-executorch). Each answer starts from an empty context
 * (the two jobs have different instructions), is held to the job's JSON schema while it is written
 * (`compileJsonSchemaConstraints`), and streams its text. One answer at a time: a newer question
 * waits for the one before, and an aborted one is stopped. It runs on its own worklet runtime, so
 * meaning search (on the library's default runtime) never waits behind it (design doc: the
 * keyword and embedding layers never wait for the assistant).
 */
let assistantRuntime: WorkletRuntime | null = null;
const runtime = () => (assistantRuntime ??= createWorkletRuntime({ name: 'swole-assistant' }));

/** A cap so a stop that is missed can never run on: the answers are short JSON objects. */
const MAX_ANSWER_TOKENS = 256;

async function loadAssistant(): Promise<Assistant & { dispose: () => void }> {
  const files = {
    model: localPath(ASSISTANT_MODEL.modelUrl),
    tokenizerPath: localPath(ASSISTANT_MODEL.tokenizerUrl),
    tokenizerConfigPath: localPath(ASSISTANT_MODEL.tokenizerConfigUrl),
  };
  const config = llm.parseTokenizerConfig(JSON.parse(await RNBlobUtil.fs.readFile(files.tokenizerConfigPath, 'utf8')));
  const runner = await llm.createLLMRunner(files.model, files.tokenizerPath, undefined, runtime());
  let chat: ReturnType<typeof llm.createChatPreprocessor>;
  try {
    chat = llm.createChatPreprocessor({ chatTemplate: config.chatTemplate, bosToken: config.bosToken, eosToken: config.eosToken });
  } catch (e) {
    runner.dispose();
    throw e;
  }
  const stopTokens = [...config.stopTokens];
  // Each job's schema is compiled once against the tokenizer; a failed compile is tried again next time.
  const compiled = new Map<object, ReturnType<typeof llm.compileJsonSchemaConstraints>>();
  const constraintsFor = (schema: object) => {
    let c = compiled.get(schema);
    if (!c) {
      c = llm.compileJsonSchemaConstraints(schema as llm.JsonSchema, files);
      compiled.set(schema, c);
      c.catch(() => compiled.delete(schema));
    }
    return c;
  };

  // Set before an answer starts and on abort. The library clears its own stop flag when `generate`
  // begins, so a stop that comes before then would be lost; the token callback checks this one.
  const cancelled = createSynchronizable(false);
  const run = wrapAsync((prompt: llm.Prompt, genConfig: llm.LLMGenerationConfig, onToken: (t: string) => void): { text: string; tokens: number } => {
    'worklet';
    let text = '';
    let tokens = 0;
    runner.generate(prompt, genConfig, (token) => {
      if (cancelled.getBlocking()) {
        runner.stop();
        return;
      }
      if (stopTokens.includes(token)) return;
      text += token;
      tokens += 1;
      scheduleOnRN(onToken, token);
    });
    return { text, tokens };
  }, runtime());

  let tail: Promise<unknown> = Promise.resolve();
  let disposed = false;
  const generate: Assistant['generate'] = (messages, jsonSchema, signal, onText) => {
    const turn = tail.then(async () => {
      const stopped = () => disposed || signal?.aborted === true;
      if (stopped()) throw new Error('aborted');
      const constraints = (await constraintsFor(jsonSchema)).forGeneration();
      const stop = () => {
        cancelled.setBlocking(true);
        runner.stop();
      };
      cancelled.setBlocking(false);
      signal?.addEventListener('abort', stop);
      try {
        // Checked after the listener is on: an abort during the schema compile is not missed.
        if (stopped()) throw new Error('aborted');
        runner.reset();
        const prompt = chat.process(messages, messages.length, { addGenPrompt: true });
        let soFar = '';
        // Timed from here (the schema is compiled already) for the settings line (timing.ts).
        const start = performance.now();
        let firstTokenMs: number | undefined;
        // Greedy: the same name gives the same answer.
        const { text, tokens } = await run(prompt, { temperature: 0, topK: 1, maxNewTokens: MAX_ANSWER_TOKENS, constraints }, (token) => {
          soFar += token;
          firstTokenMs ??= performance.now() - start;
          if (!stopped()) onText?.(soFar);
        });
        // Stopped part-way (aborted, or the model is being freed): never a finished answer.
        if (stopped()) throw new Error('aborted');
        recordRun('assistant', { ms: performance.now() - start, firstTokenMs, tokens });
        return text;
      } finally {
        signal?.removeEventListener('abort', stop);
        chat.clear();
      }
    });
    tail = turn.catch(() => {});
    return turn;
  };

  return {
    model: ASSISTANT_MODEL.id,
    generate,
    dispose: () => {
      disposed = true;
      cancelled.setBlocking(true);
      runner.stop();
      // Freed once the answer under way has stopped, never under it.
      void tail.then(() => {
        chat.dispose();
        runner.dispose();
      });
    },
  };
}

/**
 * The on-device assistant (Hammer 2.1 0.5B, ADR 0027), or null when there is none: not turned on
 * (its download is what turning it on starts), not downloaded yet, or still loading.
 */
export function useAssistant(): Assistant | null {
  return useLoadedModel('assistant', loadAssistant);
}
