// The pipeline's first step: every key is there and render.yaml reads, before anything is touched.
import { need, SECRETS } from './lib.mjs';
import { readSettings } from './settings.mjs';

readSettings();
need(...Object.keys(SECRETS));
console.log('Every key the deploy needs is set.');
