// The app's settings on Expo, written before the database and the API change: when Expo refuses them, the deploy
// stops while the live server still answers the installed app.
import { need, printOnlyMessages } from './lib.mjs';
import { appEnv, pushEnv } from './mobile.mjs';
import { findService, renderApi } from './render.mjs';
import { readSettings } from './settings.mjs';

printOnlyMessages();
need('EXPO_TOKEN', 'RENDER_API_KEY');
const settings = readSettings();
const service = await findService(renderApi(process.env.RENDER_API_KEY), settings.service);
pushEnv(appEnv(settings, service.url));
