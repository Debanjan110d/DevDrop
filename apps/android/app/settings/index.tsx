import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  Linking,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../../src/state/AppContext';
import { nativeServer, type AppVersionInfo } from '../../src/services/nativeServer/nativeServer.service';
import { requestStoragePermissions } from '../../src/services/permissions/storagePermission';
import { UpdateBanner } from '../../src/components/UpdateBanner';
import { BottomNav } from '../../src/components/BottomNav';
import { ProgressBar } from '../../src/components/ProgressBar';
import { COLORS, FALLBACK_APP_VERSION, FALLBACK_VERSION_CODE } from '../../src/constants';
import { formatBytes, formatRelativeTime } from '../../src/utils/format';

export default function SettingsScreen() {
  const router = useRouter();
  const {
    credentials,
    effectiveDeviceName,
    preferences,
    updatePreferences,
    setCustomDeviceName,
    localIp,
    listeningPort,
    isServerRunning,
    startMobileHost,
    stopMobileHost,
    unpairDevice,
    updateInfo,
    isCheckingUpdate,
    isDownloadingUpdate,
    updateProgress,
    checkForAppUpdate,
    installAvailableUpdate,
  } = useApp();

  const [deviceNameInput, setDeviceNameInput] = useState(effectiveDeviceName);
  const [savingName, setSavingName] = useState(false);
  const [appVersion, setAppVersion] = useState<AppVersionInfo>({
    versionName: FALLBACK_APP_VERSION,
    versionCode: FALLBACK_VERSION_CODE,
    packageName: 'com.devdrop.android',
  });
  const [canInstallApk, setCanInstallApk] = useState(true);
  const [vaultSummary, setVaultSummary] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });

  const refreshSystemInfo = useCallback(async () => {
    const [ver, installAllowed, vault] = await Promise.all([
      nativeServer.getAppVersionInfo(),
      nativeServer.canRequestPackageInstalls(),
      nativeServer.listLocalFiles().catch(() => ({ count: 0, totalBytes: 0 })),
    ]);
    setAppVersion(ver);
    setCanInstallApk(installAllowed);
    setVaultSummary({ count: vault.count, totalBytes: vault.totalBytes });
  }, []);

  useEffect(() => {
    refreshSystemInfo();
  }, [refreshSystemInfo]);

  useEffect(() => {
    setDeviceNameInput(effectiveDeviceName);
  }, [effectiveDeviceName]);

  const handleSaveDeviceName = async () => {
    const trimmed = deviceNameInput.trim();
    if (!trimmed) return;
    setSavingName(true);
    try {
      await setCustomDeviceName(trimmed);
      Alert.alert('Saved', `Device will broadcast as "${trimmed}" on Wi-Fi.`);
    } finally {
      setSavingName(false);
    }
  };

  const handleManualUpdateCheck = async () => {
    const found = await checkForAppUpdate({ ignoreSkipped: true });
    if (found && found.hasUpdate) {
      Alert.alert(
        `Update Found (v${found.version})`,
        found.releaseNotes || 'Download and install the latest DevDrop APK now?',
        [
          { text: 'Later', style: 'cancel' },
          {
            text: found.downloadedUri ? 'Install Now' : 'Download & Install',
            onPress: () => {
              installAvailableUpdate(found).catch((err: any) =>
                Alert.alert('Update Error', err?.message || 'Could not install APK')
              );
            },
          },
        ]
      );
    } else {
      Alert.alert(
        'Up to Date',
        `You are running the latest version (v${appVersion.versionName}, build ${appVersion.versionCode}).`
      );
    }
  };

  const handleUnpair = () => {
    Alert.alert(
      'Reset & Disconnect',
      'Disconnect from your paired PC? Local pairing keys will be removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await unpairDevice();
            router.replace('/pairing');
          },
        },
      ]
    );
  };

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <UpdateBanner />

        {/* Auto-Update Engine */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Auto-Update Engine</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.label}>Installed Version</Text>
              <Text style={[styles.value, { color: COLORS.primaryLight, fontWeight: '700' }]}>
                v{appVersion.versionName} (build {appVersion.versionCode})
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.label}>Last Checked</Text>
              <Text style={styles.value}>
                {preferences.lastUpdateCheckAt ? formatRelativeTime(preferences.lastUpdateCheckAt) : 'Never'}
              </Text>
            </View>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={styles.label}>Auto-Check on Launch</Text>
                <Text style={styles.toggleSub}>Checks paired PC & GitHub automatically</Text>
              </View>
              <Switch
                value={preferences.autoCheckUpdates}
                onValueChange={(val) => updatePreferences({ autoCheckUpdates: val })}
                trackColor={{ false: '#334155', true: COLORS.primary }}
                thumbColor="#fff"
              />
            </View>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={styles.label}>Auto-Download Updates</Text>
                <Text style={styles.toggleSub}>Pre-download APK in cache over Wi-Fi</Text>
              </View>
              <Switch
                value={preferences.autoDownloadUpdates}
                onValueChange={(val) => updatePreferences({ autoDownloadUpdates: val })}
                trackColor={{ false: '#334155', true: COLORS.success }}
                thumbColor="#fff"
              />
            </View>
            <View style={[styles.row, { borderBottomWidth: 0 }]}>
              <Text style={styles.label}>APK Install Permission</Text>
              {canInstallApk ? (
                <Text style={[styles.value, { color: '#34d399', fontWeight: '700' }]}>Granted</Text>
              ) : (
                <TouchableOpacity
                  onPress={async () => {
                    await nativeServer.openInstallPermissionSettings();
                    setTimeout(refreshSystemInfo, 1500);
                  }}
                >
                  <Text style={{ color: '#fbbf24', fontSize: 13, fontWeight: '700' }}>
                    Allow in Settings ↗
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {isDownloadingUpdate ? (
              <View style={{ marginTop: 10 }}>
                <ProgressBar percentage={updateProgress} color={COLORS.success} height={6} />
                <Text style={{ color: COLORS.textMuted, fontSize: 11, marginTop: 4 }}>
                  Downloading v{updateInfo?.version}: {updateProgress}%
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: '#059669', marginTop: 12 }]}
              onPress={handleManualUpdateCheck}
              disabled={isCheckingUpdate || isDownloadingUpdate}
            >
              {isCheckingUpdate ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.primaryBtnText}>Check for Updates Now</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Device Identity & P2P Listener */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Device & Wi-Fi P2P Node</Text>
          <View style={styles.card}>
            <Text style={styles.inputLabel}>Broadcast Name</Text>
            <View style={styles.nameRow}>
              <TextInput
                style={styles.nameInput}
                value={deviceNameInput}
                onChangeText={setDeviceNameInput}
                placeholder="Android Device"
                placeholderTextColor={COLORS.textMuted}
              />
              <TouchableOpacity
                style={styles.saveNameBtn}
                onPress={handleSaveDeviceName}
                disabled={savingName}
              >
                <Text style={styles.saveNameText}>{savingName ? '...' : 'Save'}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.row}>
              <Text style={styles.label}>Local Listener</Text>
              <Text style={[styles.value, { color: isServerRunning ? '#34d399' : '#f87171' }]}>
                {isServerRunning ? `Active (${localIp || 'LAN'}:${listeningPort})` : 'Stopped'}
              </Text>
            </View>

            <TouchableOpacity
              style={[
                styles.outlineBtn,
                { marginTop: 10, borderColor: isServerRunning ? '#f59e0b' : COLORS.primary },
              ]}
              onPress={() => (isServerRunning ? stopMobileHost() : startMobileHost())}
            >
              <Text style={[styles.outlineBtnText, { color: isServerRunning ? '#fbbf24' : COLORS.primaryLight }]}>
                {isServerRunning ? 'Pause P2P Listener' : 'Start P2P Listener'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Storage & Vault */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Storage & Vault</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.label}>Save Directory</Text>
              <Text style={[styles.value, { color: COLORS.primaryLight, fontWeight: '700' }]}>
                Downloads/DevDrop
              </Text>
            </View>
            <View style={[styles.row, { borderBottomWidth: 0 }]}>
              <Text style={styles.label}>Saved Files</Text>
              <Text style={styles.value}>
                {vaultSummary.count} files ({formatBytes(vaultSummary.totalBytes)})
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.outlineBtn, { marginTop: 8, borderColor: COLORS.primary }]}
              onPress={async () => {
                const granted = await requestStoragePermissions();
                Alert.alert(
                  'Storage Permission',
                  granted ? 'Storage access granted for Downloads/DevDrop.' : 'Permission denied.'
                );
              }}
            >
              <Text style={styles.outlineBtnText}>Verify Storage Permissions</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Support & Open Source */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>About & Support</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.label}>Author</Text>
              <Text style={[styles.value, { color: COLORS.primaryLight, fontWeight: '700' }]}>
                Debanjan (@Debanjan110d)
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.label}>Security</Text>
              <Text style={[styles.value, { color: '#34d399' }]}>100% LAN Only (No Cloud)</Text>
            </View>

            <TouchableOpacity
              style={styles.chaiPill}
              onPress={() => Linking.openURL('https://buymeachai.in/debanjan110d')}
            >
              <Text style={{ fontSize: 16 }}>☕</Text>
              <Text style={styles.chaiText}>Buy me a chai</Text>
              <Text style={styles.chaiArrow}>↗</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Danger Zone */}
        {credentials ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>PC Connection</Text>
            <View style={styles.card}>
              <Text style={styles.notice}>
                Paired to {credentials.serverUrl}. Disconnecting clears local device tokens.
              </Text>
              <TouchableOpacity style={styles.dangerBtn} onPress={handleUnpair}>
                <Text style={styles.dangerBtnText}>Disconnect & Unpair PC</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <BottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 28,
  },
  section: {
    marginBottom: 18,
  },
  sectionTitle: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  toggleSub: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  label: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  value: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  inputLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  nameRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  nameInput: {
    flex: 1,
    backgroundColor: '#0a0f1c',
    borderColor: '#293548',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.text,
    fontSize: 14,
  },
  saveNameBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  saveNameText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  primaryBtn: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  outlineBtn: {
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  outlineBtnText: {
    color: COLORS.primaryLight,
    fontSize: 13,
    fontWeight: '700',
  },
  chaiPill: {
    backgroundColor: COLORS.chaiGold,
    borderRadius: 9999,
    paddingVertical: 11,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
  },
  chaiText: {
    color: COLORS.chaiInk,
    fontWeight: '800',
    fontSize: 14,
  },
  chaiArrow: {
    color: COLORS.chaiInk,
    fontWeight: '800',
    fontSize: 14,
  },
  notice: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginBottom: 12,
    lineHeight: 18,
  },
  dangerBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: COLORS.danger,
    borderWidth: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  dangerBtnText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '700',
  },
});
