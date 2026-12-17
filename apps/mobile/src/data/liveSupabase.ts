import { AppState } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Foreground, LiveTransport } from './live';

/**
 * The live channel over Supabase Realtime Broadcast, private
 * (https://supabase.com/docs/guides/realtime/broadcast, /authorization): the user's token is set on
 * the socket before joining, so the realtime.messages policy can check the topic is theirs.
 * supabase-js passes refreshed tokens to the socket itself. Realtime rejoins a dropped channel on
 * its own; each join reports `joined` again.
 */
export function supabaseLiveTransport(client: SupabaseClient): LiveTransport {
  // realtime-js hands back a channel on the same topic that is still leaving, and subscribing it
  // again throws: a new open waits until the last close has finished.
  let leaving: Promise<unknown> = Promise.resolve();
  return {
    open(topic, events, on) {
      let closed = false;
      let channel: ReturnType<SupabaseClient['channel']> | null = null;
      const join = () => {
        if (closed) return;
        try {
          const ch = client.channel(topic, { config: { private: true } });
          for (const event of events) ch.on('broadcast', { event }, (m) => on.message(event, m.payload));
          ch.subscribe((status) => {
            if (status === 'SUBSCRIBED') on.status('joined');
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') on.status('failed');
            else if (status === 'CLOSED') on.status('closed');
          });
          channel = ch;
        } catch {
          on.status('failed');
        }
      };
      // A token that can't be set now (offline at launch) still joins: realtime-js retries a failed
      // join on its own, and supabase-js hands it the token once auth refreshes.
      void leaving
        .then(() => client.realtime.setAuth())
        .then(join, join);
      return () => {
        closed = true;
        // The last channel removed also closes the socket: nothing stays open in the background.
        if (channel) leaving = client.removeChannel(channel).catch(() => {});
        channel = null;
      };
    },
  };
}

/**
 * The app is in front unless React Native says `background`: iOS's short `inactive` (Control
 * Center, a permission prompt, Face ID) keeps the channel. Only changes are reported.
 */
const inFront = (s: string | null | undefined) => s !== 'background';
export const appForeground: Foreground = {
  active: () => inFront(AppState.currentState),
  subscribe: (fn) => {
    let last = inFront(AppState.currentState);
    const sub = AppState.addEventListener('change', (s) => {
      const now = inFront(s);
      if (now !== last) {
        last = now;
        fn(now);
      }
    });
    return () => sub.remove();
  },
};
