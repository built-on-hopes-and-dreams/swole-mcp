import { AppState } from 'react-native';
import * as Network from 'expo-network';
import type { DownloadConditions } from './download';

/** Model downloads run only on Wi-Fi and only while the app is in front (design: "Wi-Fi only, while the app is open"). */
export const wifiWhileOpen: DownloadConditions = {
  allowed: async () => {
    if (AppState.currentState !== 'active') return false;
    const n = await Network.getNetworkStateAsync();
    return n.type === Network.NetworkStateType.WIFI && n.isConnected === true;
  },
  subscribe: (fn) => {
    const app = AppState.addEventListener('change', fn);
    const net = Network.addNetworkStateListener(fn);
    return () => {
      app.remove();
      net.remove();
    };
  },
};
