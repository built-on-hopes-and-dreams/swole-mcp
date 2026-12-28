import { AppState, Platform } from 'react-native';
import * as Network from 'expo-network';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { networkIs } from './connection';

// https://tanstack.com/query/latest/docs/framework/react/react-native
onlineManager.setEventListener((setOnline) => {
  const hear = (s: Network.NetworkState) => {
    console.log(`PROBE network ${s.type} connected ${s.isConnected}`);
    setOnline(!!s.isConnected);
    networkIs(s);
  };
  Network.getNetworkStateAsync().then(hear);
  const sub = Network.addNetworkStateListener(hear);
  return () => sub.remove();
});

AppState.addEventListener('change', (status) => {
  if (Platform.OS !== 'web') focusManager.setFocused(status === 'active');
});
