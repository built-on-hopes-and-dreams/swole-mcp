// The pipeline's last step: exercise photos the public bucket lacks (the baseline makes the bucket).
// Last, so a photo source that is down never holds back the database, the API or the app. It still
// fails the run, with the list; the next run copies the rest.
import { need, printOnlyMessages, run } from './lib.mjs';
import { readSettings } from './settings.mjs';
import { link } from './supabase.mjs';

printOnlyMessages();
need('SUPABASE_ACCESS_TOKEN');
await link(readSettings().ref);
run('npm run catalog:images -- --remote');
