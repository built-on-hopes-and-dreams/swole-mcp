import { ASSISTANT_MODEL } from '@swole/shared';
import RNBlobUtil from 'react-native-blob-util';
import { llm, wrapAsync } from 'react-native-executorch';
import { scheduleOnRN } from 'react-native-worklets';
import { useLoadedModel } from '../models/loaded';
import { localPath } from '../models/native';
import type { Assistant } from './assistant';

/**
 * Hammer 2.1 0.5B on the phone (react-native-executorch). Each answer starts from an empty context
 * (the two jobs have different instructions), is held to the job's JSON schema while it is written
 * (`compileJsonSchemaConstraints`), and streams its text. One answer at a time: a newer question
 * waits for the one before, and an aborted one is stopped.
 */
async function loadAssistant(): Promise<Assistant & { dispose: () => void }> {
  const files = {
    model: localPath(ASSISTANT_MODEL.modelUrl),
    tokenizerPath: localPath(ASSISTANT_MODEL.tokenizerUrl),
    tokenizerConfigPath: localPath(ASSISTANT_MODEL.tokenizerConfigUrl),
  };
  const config = llm.parseTokenizerConfig(JSON.parse(await RNBlobUtil.fs.readFile(files.tokenizerConfigPath, 'utf8')));
  const runner = await llm.createLLMRunner(files.model, files.tokenizerPath);
  const chat = llm.createChatPreprocessor({ chatTemplate: config.chatTemplate, bosToken: config.bosToken, eosToken: config.eosToken });
  const stopTokens = [...config.stopTokens];
  // Each job's schema is compiled once against the tokenizer.
  const compiled = new Map<object, ReturnType<typeof llm.compileJsonSchemaConstraints>>();
  const constraintsFor = (schema: object) => {
    let c = compiled.get(schema);
    if (!c) compiled.set(schema, (c = llm.compileJsonSchemaConstraints(schema as llm.JsonSchema, files)));
    return c;
  };

  const run = wrapAsync((prompt: llm.Prompt, genConfig: llm.LLMGenerationConfig, onToken: (t: string) => void): string => {
    'worklet';
    let text = '';
    runner.generate(prompt, genConfig, (token) => {
      if (stopTokens.includes(token)) return;
      text += token;
      scheduleOnRN(onToken, token);
    });
    return text;
  });

  let tail: Promise<unknown> = Promise.resolve();
  let disposed = false;
  const generate: Assistant['generate'] = (messages, jsonSchema, signal, onText) => {
    const turn = tail.then(async () => {
      if (signal?.aborted || disposed) throw new Error('aborted');
      const constraints = (await constraintsFor(jsonSchema)).forGeneration();
      runner.reset();
      const prompt = chat.process(messages, messages.length, { addGenPrompt: true });
      const stop = () => runner.stop();
      signal?.addEventListener('abort', stop);
      let soFar = '';
      try {
        // Greedy: the same name gives the same answer.
        const text = await run(prompt, { temperature: 0, topK: 1, constraints }, (token) => {
          soFar += token;
          if (!signal?.aborted) onText?.(soFar);
        });
        if (signal?.aborted) throw new Error('aborted');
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
      runner.stop();
      chat.dispose();
      runner.dispose();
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
