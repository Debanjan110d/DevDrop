import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider } from '../src/state/AppContext';
import { COLORS } from '../src/constants';
import { requestStoragePermissions } from '../src/services/permissions/storagePermission';

export default function RootLayout() {
  useEffect(() => {
    requestStoragePermissions().catch(() => {});
  }, []);

  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: {
              backgroundColor: COLORS.background,
            },
            headerTintColor: COLORS.text,
            headerTitleStyle: {
              fontWeight: '700',
              fontSize: 17,
            },
            headerShadowVisible: false,
            contentStyle: {
              backgroundColor: COLORS.background,
            },
            animation: 'fade_from_bottom',
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="dashboard" options={{ title: 'DevDrop', headerBackVisible: false }} />
          <Stack.Screen name="pairing/index" options={{ title: 'Connect & Pair' }} />
          <Stack.Screen name="send/index" options={{ title: 'Send Files' }} />
          <Stack.Screen name="receive/index" options={{ title: 'Files & Vault' }} />
          <Stack.Screen name="text/index" options={{ title: 'Quick Text & Clipboard' }} />
          <Stack.Screen name="devices/index" options={{ title: 'Network & QR' }} />
          <Stack.Screen name="history/index" options={{ title: 'Transfer History' }} />
          <Stack.Screen name="settings/index" options={{ title: 'Settings & Updates' }} />
        </Stack>
      </AppProvider>
    </SafeAreaProvider>
  );
}
