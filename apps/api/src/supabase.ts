import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

/** Server-side client (service role). Never expose this key to the mobile app. */
export const supabaseAdmin = () => createClient(env.supabaseUrl, env.supabaseServiceRoleKey);
