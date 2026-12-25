/**
 * What runs whenever the app's JS starts, before anything renders. Android also starts it with no screen, for the
 * background task alone: nothing renders then, so expo-router never loads the routes, `src/app/_layout.tsx` included.
 * So what a start without a screen needs is loaded here, and the router last.
 */
import './src/lib/query-runtime';
import './src/features/background/task';
import './src/features/notifications/signOut';
import 'expo-router/entry';
