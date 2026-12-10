import * as SecureStore from 'expo-secure-store';
import { STORAGE_KEYS } from '../../constants';
import type { AppPreferences, ServerConnectionConfig } from '../../types';

export async function saveCredentials(config: ServerConnectionConfig): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(STORAGE_KEYS.SERVER_URL, config.serverUrl),
    SecureStore.setItemAsync(STORAGE_KEYS.DEVICE_ID, config.deviceId),
    SecureStore.setItemAsync(STORAGE_KEYS.DEVICE_TOKEN, config.deviceToken),
    SecureStore.setItemAsync(STORAGE_KEYS.DEVICE_NAME, config.deviceName),
    SecureStore.setItemAsync(STORAGE_KEYS.PAIRED_AT, config.pairedAt.toString()),
  ]);
}

export async function getCredentials(): Promise<ServerConnectionConfig | null> {
  const [serverUrl, deviceId, deviceToken, deviceName, pairedAtStr] = await Promise.all([
    SecureStore.getItemAsync(STORAGE_KEYS.SERVER_URL),
    SecureStore.getItemAsync(STORAGE_KEYS.DEVICE_ID),
    SecureStore.getItemAsync(STORAGE_KEYS.DEVICE_TOKEN),
    SecureStore.getItemAsync(STORAGE_KEYS.DEVICE_NAME),
    SecureStore.getItemAsync(STORAGE_KEYS.PAIRED_AT),
  ]);

  if (!serverUrl || !deviceId || !deviceToken) {
    return null;
  }

  return {
    serverUrl,
    deviceId,
    deviceToken,
    deviceName: deviceName || 'Android Device',
    pairedAt: pairedAtStr ? parseInt(pairedAtStr, 10) : Date.now(),
  };
}

export async function clearCredentials(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(STORAGE_KEYS.SERVER_URL),
    SecureStore.deleteItemAsync(STORAGE_KEYS.DEVICE_ID),
    SecureStore.deleteItemAsync(STORAGE_KEYS.DEVICE_TOKEN),
    SecureStore.deleteItemAsync(STORAGE_KEYS.DEVICE_NAME),
    SecureStore.deleteItemAsync(STORAGE_KEYS.PAIRED_AT),
    SecureStore.deleteItemAsync(STORAGE_KEYS.PC_NAME),
  ]);
}

export async function getAppPreferences(): Promise<AppPreferences> {
  const [autoCheck, autoDownload, lastCheck, skippedVersion, customDeviceName] = await Promise.all([
    SecureStore.getItemAsync(STORAGE_KEYS.AUTO_CHECK_UPDATES),
    SecureStore.getItemAsync(STORAGE_KEYS.AUTO_DOWNLOAD_UPDATES),
    SecureStore.getItemAsync(STORAGE_KEYS.LAST_UPDATE_CHECK),
    SecureStore.getItemAsync(STORAGE_KEYS.SKIPPED_VERSION),
    SecureStore.getItemAsync(STORAGE_KEYS.CUSTOM_DEVICE_NAME),
  ]);

  return {
    autoCheckUpdates: autoCheck !== 'false',
    autoDownloadUpdates: autoDownload === 'true',
    lastUpdateCheckAt: lastCheck ? parseInt(lastCheck, 10) : null,
    skippedVersion: skippedVersion || null,
    customDeviceName: customDeviceName || null,
  };
}

export async function saveAppPreferences(partial: Partial<AppPreferences>): Promise<void> {
  const tasks: Promise<void>[] = [];

  if (partial.autoCheckUpdates !== undefined) {
    tasks.push(SecureStore.setItemAsync(STORAGE_KEYS.AUTO_CHECK_UPDATES, String(partial.autoCheckUpdates)));
  }
  if (partial.autoDownloadUpdates !== undefined) {
    tasks.push(SecureStore.setItemAsync(STORAGE_KEYS.AUTO_DOWNLOAD_UPDATES, String(partial.autoDownloadUpdates)));
  }
  if (partial.lastUpdateCheckAt !== undefined && partial.lastUpdateCheckAt !== null) {
    tasks.push(SecureStore.setItemAsync(STORAGE_KEYS.LAST_UPDATE_CHECK, String(partial.lastUpdateCheckAt)));
  }
  if (partial.skippedVersion !== undefined) {
    if (partial.skippedVersion) {
      tasks.push(SecureStore.setItemAsync(STORAGE_KEYS.SKIPPED_VERSION, partial.skippedVersion));
    } else {
      tasks.push(SecureStore.deleteItemAsync(STORAGE_KEYS.SKIPPED_VERSION));
    }
  }
  if (partial.customDeviceName !== undefined) {
    if (partial.customDeviceName) {
      tasks.push(SecureStore.setItemAsync(STORAGE_KEYS.CUSTOM_DEVICE_NAME, partial.customDeviceName));
      tasks.push(SecureStore.setItemAsync(STORAGE_KEYS.DEVICE_NAME, partial.customDeviceName));
    } else {
      tasks.push(SecureStore.deleteItemAsync(STORAGE_KEYS.CUSTOM_DEVICE_NAME));
    }
  }

  await Promise.all(tasks);
}
