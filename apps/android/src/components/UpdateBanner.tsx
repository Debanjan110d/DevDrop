import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useApp } from '../state/AppContext';
import { COLORS } from '../constants';
import { formatBytes } from '../utils/format';
import { ProgressBar } from './ProgressBar';

export function UpdateBanner() {
  const {
    updateInfo,
    isDownloadingUpdate,
    updateProgress,
    installAvailableUpdate,
    dismissUpdateVersion,
  } = useApp();

  if (!updateInfo || !updateInfo.hasUpdate) return null;

  const isCached = Boolean(updateInfo.downloadedUri);

  const handleInstall = async () => {
    try {
      await installAvailableUpdate(updateInfo);
    } catch (err: any) {
      Alert.alert(
        'Update Notice',
        err?.message || 'Could not install update automatically.'
      );
    }
  };

  return (
    <View style={styles.banner}>
      <View style={styles.topRow}>
        <View style={styles.left}>
          <View style={styles.badgeRow}>
            <View style={styles.versionPill}>
              <Text style={styles.versionPillText}>v{updateInfo.version}</Text>
            </View>
            <Text style={styles.sourceTag}>
              {updateInfo.source === 'lan-server' ? 'Wi-Fi Direct' : 'GitHub Release'}
              {updateInfo.apkSize ? ` • ${formatBytes(updateInfo.apkSize)}` : ''}
            </Text>
          </View>
          <Text style={styles.title}>
            {isDownloadingUpdate
              ? `Downloading Update (${updateProgress}%)`
              : isCached
              ? 'Update Ready to Install'
              : 'New DevDrop Update Available'}
          </Text>
          {updateInfo.releaseNotes ? (
            <Text style={styles.notes} numberOfLines={2}>
              {updateInfo.releaseNotes}
            </Text>
          ) : null}
        </View>
      </View>

      {isDownloadingUpdate ? (
        <View style={styles.progressWrap}>
          <ProgressBar percentage={updateProgress} color={COLORS.success} height={6} />
        </View>
      ) : null}

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.installBtn, isDownloadingUpdate && styles.installBtnBusy]}
          onPress={handleInstall}
          disabled={isDownloadingUpdate}
        >
          {isDownloadingUpdate ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.installBtnText}>
              {isCached ? 'Install Ready APK' : 'Download & Install'}
            </Text>
          )}
        </TouchableOpacity>

        {!isDownloadingUpdate ? (
          <TouchableOpacity
            style={styles.skipBtn}
            onPress={() => dismissUpdateVersion(updateInfo.version)}
          >
            <Text style={styles.skipBtnText}>Later</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.4)',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  left: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  versionPill: {
    backgroundColor: 'rgba(16, 185, 129, 0.25)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  versionPillText: {
    color: '#34d399',
    fontSize: 11,
    fontWeight: '700',
  },
  sourceTag: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
  },
  title: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  notes: {
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  progressWrap: {
    marginTop: 10,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  installBtn: {
    flex: 1,
    backgroundColor: COLORS.success,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  installBtnBusy: {
    opacity: 0.7,
  },
  installBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  skipBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
  },
  skipBtnText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
});
