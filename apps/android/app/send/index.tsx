import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { uploadFileToPc } from '../../src/services/transfers/transfer.service';
import { sendDirectFile } from '../../src/services/network/directTransfer.service';
import { fetchDevices } from '../../src/services/api/client';
import { requestStoragePermissions } from '../../src/services/permissions/storagePermission';
import { useApp } from '../../src/state/AppContext';
import { BottomNav } from '../../src/components/BottomNav';
import { ProgressBar } from '../../src/components/ProgressBar';
import { COLORS } from '../../src/constants';
import { formatBytes, formatSpeed, getFileBadge } from '../../src/utils/format';
import type { Device } from '../../src/types';

interface SelectedFile {
  name: string;
  size: number;
  uri: string;
  mimeType: string;
}

export default function SendScreen() {
  const router = useRouter();
  const { target } = useLocalSearchParams<{ target?: string }>();
  const { credentials, effectiveDeviceName, refreshTransfers, nearbyPeers, serverOnline } = useApp();

  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [currentFileIndex, setCurrentFileIndex] = useState(0);
  const [currentFileProgress, setCurrentFileProgress] = useState(0);
  const [currentBytesSent, setCurrentBytesSent] = useState(0);
  const [currentTotalBytes, setCurrentTotalBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);

  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string>(target || 'pc-host');

  const speedTrackerRef = useRef<{ lastBytes: number; lastTime: number }>({
    lastBytes: 0,
    lastTime: Date.now(),
  });

  useEffect(() => {
    if (target) {
      setSelectedTargetId(target);
    }
  }, [target]);

  useEffect(() => {
    (async () => {
      try {
        const list = await fetchDevices();
        const others = list.filter((d) => d.id !== credentials?.deviceId && d.platform !== 'server');
        setDevices(others);
      } catch {
        // PC & Wi-Fi peers remain selectable
      }
    })();
  }, [credentials?.deviceId]);

  const handlePickFiles = async (mimeFilter: string = '*/*') => {
    try {
      await requestStoragePermissions();

      const result = await DocumentPicker.getDocumentAsync({
        type: mimeFilter,
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const newFiles: SelectedFile[] = result.assets.map((asset) => ({
          name: asset.name,
          size: asset.size || 0,
          uri: asset.uri,
          mimeType: asset.mimeType || 'application/octet-stream',
        }));

        setSelectedFiles((prev) => {
          const existingUris = new Set(prev.map((f) => f.uri));
          return [...prev, ...newFiles.filter((f) => !existingUris.has(f.uri))];
        });
      }
    } catch (err: any) {
      Alert.alert('File Picker Error', err.message || 'Could not select files');
    }
  };

  const removeFile = (index: number) => {
    if (isUploading) return;
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const clearAllFiles = () => {
    if (isUploading) return;
    setSelectedFiles([]);
  };

  const getTargetName = () => {
    if (selectedTargetId === 'pc-host') return 'Host PC';
    if (selectedTargetId.startsWith('peer:')) {
      const parts = selectedTargetId.split(':');
      const peer = nearbyPeers.find((p) => p.ip === parts[1]);
      return peer ? peer.name : `Peer (${parts[1]})`;
    }
    const d = devices.find((dev) => dev.id === selectedTargetId);
    return d?.name || 'Selected Device';
  };

  const totalBatchSize = selectedFiles.reduce((acc, f) => acc + f.size, 0);

  const onProgressTick = ({
    percentage,
    bytesSent,
    totalBytes,
  }: {
    percentage: number;
    bytesSent: number;
    totalBytes: number;
  }) => {
    setCurrentFileProgress(percentage);
    setCurrentBytesSent(bytesSent);
    setCurrentTotalBytes(totalBytes);

    const now = Date.now();
    const dtMs = now - speedTrackerRef.current.lastTime;
    if (dtMs >= 350) {
      const deltaBytes = Math.max(0, bytesSent - speedTrackerRef.current.lastBytes);
      setSpeedBps((deltaBytes / dtMs) * 1000);
      speedTrackerRef.current = { lastBytes: bytesSent, lastTime: now };
    }
  };

  const handleUploadAll = async () => {
    if (selectedFiles.length === 0) return;
    if (!selectedTargetId.startsWith('peer:') && !credentials?.serverUrl) {
      Alert.alert('PC Not Connected', 'Pair with your PC or select a nearby Wi-Fi peer above.');
      return;
    }

    try {
      setIsUploading(true);
      setSpeedBps(0);

      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i]!;
        setCurrentFileIndex(i);
        setCurrentFileProgress(0);
        setCurrentBytesSent(0);
        setCurrentTotalBytes(file.size);
        speedTrackerRef.current = { lastBytes: 0, lastTime: Date.now() };

        if (selectedTargetId.startsWith('peer:')) {
          const parts = selectedTargetId.split(':');
          const peerIp = parts[1];
          const peerPort = parseInt(parts[2], 10) || 4545;
          await sendDirectFile(peerIp, peerPort, file, effectiveDeviceName, onProgressTick);
        } else {
          await uploadFileToPc(file, onProgressTick, selectedTargetId);
        }
      }

      await refreshTransfers();
      const count = selectedFiles.length;
      setSelectedFiles([]);

      Alert.alert('Transfer Complete', `Sent ${count} file(s) to ${getTargetName()}.`, [
        { text: 'Send More' },
        { text: 'Dashboard', onPress: () => router.replace('/dashboard') },
      ]);
    } catch (err: any) {
      Alert.alert('Upload Interrupted', err.message || 'Network error during upload');
    } finally {
      setIsUploading(false);
    }
  };

  const currentFile = selectedFiles[currentFileIndex];

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        {/* Destination Picker */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Destination</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.deviceRow}>
            <TouchableOpacity
              style={[styles.deviceChip, selectedTargetId === 'pc-host' && styles.deviceChipSelected]}
              onPress={() => !isUploading && setSelectedTargetId('pc-host')}
            >
              <Text style={styles.chipIcon}>💻</Text>
              <View>
                <Text
                  style={[
                    styles.chipName,
                    selectedTargetId === 'pc-host' && styles.chipNameSelected,
                  ]}
                >
                  Host PC
                </Text>
                <Text style={styles.chipMeta}>
                  {serverOnline ? 'Connected' : 'Offline'}
                </Text>
              </View>
            </TouchableOpacity>

            {nearbyPeers.map((peer) => {
              const peerId = `peer:${peer.ip}:${peer.port}`;
              const isSelected = selectedTargetId === peerId;
              return (
                <TouchableOpacity
                  key={peer.id}
                  style={[styles.deviceChip, isSelected && styles.deviceChipSelected]}
                  onPress={() => !isUploading && setSelectedTargetId(peerId)}
                >
                  <Text style={styles.chipIcon}>
                    {peer.nodeType === 'android-peer' ? '📱' : '💻'}
                  </Text>
                  <View>
                    <Text
                      style={[styles.chipName, isSelected && styles.chipNameSelected]}
                      numberOfLines={1}
                    >
                      {peer.name}
                    </Text>
                    <Text style={styles.chipMeta}>{peer.ip}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {devices.map((d) => (
              <TouchableOpacity
                key={d.id}
                style={[styles.deviceChip, selectedTargetId === d.id && styles.deviceChipSelected]}
                onPress={() => !isUploading && setSelectedTargetId(d.id)}
              >
                <Text style={styles.chipIcon}>📱</Text>
                <View>
                  <Text
                    style={[styles.chipName, selectedTargetId === d.id && styles.chipNameSelected]}
                    numberOfLines={1}
                  >
                    {d.name}
                  </Text>
                  <Text style={styles.chipMeta}>Paired</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* File Picker Buttons */}
        <View style={styles.pickerRow}>
          <TouchableOpacity
            style={styles.pickerPrimary}
            onPress={() => handlePickFiles('*/*')}
            disabled={isUploading}
          >
            <Text style={styles.pickerTitle}>+ Select Files</Text>
            <Text style={styles.pickerSub}>Documents, APKs, Archives, Any</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.pickerSecondary}
            onPress={() => handlePickFiles('image/*')}
            disabled={isUploading}
          >
            <Text style={styles.pickerTitle}>+ Photos</Text>
            <Text style={styles.pickerSub}>Images</Text>
          </TouchableOpacity>
        </View>

        {/* Queue List */}
        {selectedFiles.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.queueHeader}>
              <Text style={styles.sectionTitle}>
                Queue ({selectedFiles.length}) • {formatBytes(totalBatchSize)}
              </Text>
              {!isUploading ? (
                <TouchableOpacity onPress={clearAllFiles}>
                  <Text style={styles.clearLink}>Clear All</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {selectedFiles.map((file, idx) => {
              const badge = getFileBadge(file.name, file.mimeType);
              const isCurrent = isUploading && idx === currentFileIndex;
              const isDone = isUploading && idx < currentFileIndex;
              return (
                <View key={`${file.uri}-${idx}`} style={styles.fileRow}>
                  <View style={[styles.fileBadge, { backgroundColor: badge.bg }]}>
                    <Text style={{ fontSize: 16 }}>{badge.icon}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fileName} numberOfLines={1}>
                      {file.name}
                    </Text>
                    <Text style={styles.fileMeta}>
                      {formatBytes(file.size)}
                      {isCurrent ? ` • Uploading ${currentFileProgress}%` : ''}
                      {isDone ? ' • Sent' : ''}
                    </Text>
                  </View>
                  {!isUploading ? (
                    <TouchableOpacity style={styles.removeBtn} onPress={() => removeFile(idx)}>
                      <Text style={styles.removeBtnText}>✕</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No files queued</Text>
            <Text style={styles.emptyText}>
              Pick one or multiple files above to stream at full local Wi-Fi speed to {getTargetName()}.
            </Text>
          </View>
        )}

        {/* Active Progress Card */}
        {isUploading && currentFile ? (
          <View style={styles.progressCard}>
            <View style={styles.progressTop}>
              <Text style={styles.progressTitle} numberOfLines={1}>
                Sending {currentFileIndex + 1}/{selectedFiles.length}: {currentFile.name}
              </Text>
              <Text style={styles.progressPct}>{currentFileProgress}%</Text>
            </View>
            <ProgressBar percentage={currentFileProgress} color={COLORS.primaryLight} height={8} />
            <View style={styles.progressMetaRow}>
              <Text style={styles.progressMeta}>
                {formatBytes(currentBytesSent)} / {formatBytes(currentTotalBytes)}
              </Text>
              <Text style={styles.progressSpeed}>{formatSpeed(speedBps)}</Text>
            </View>
          </View>
        ) : null}

        <TouchableOpacity
          style={[
            styles.sendBtn,
            (selectedFiles.length === 0 || isUploading) && styles.sendBtnDisabled,
          ]}
          disabled={selectedFiles.length === 0 || isUploading}
          onPress={handleUploadAll}
        >
          {isUploading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.sendBtnText}>
              Send {selectedFiles.length > 0 ? `${selectedFiles.length} File(s)` : ''} to {getTargetName()} ➔
            </Text>
          )}
        </TouchableOpacity>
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
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 14,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  deviceRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  deviceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#172033',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#293548',
  },
  deviceChipSelected: {
    backgroundColor: 'rgba(99, 102, 241, 0.22)',
    borderColor: COLORS.primary,
  },
  chipIcon: {
    fontSize: 18,
  },
  chipName: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  chipNameSelected: {
    color: '#fff',
  },
  chipMeta: {
    color: COLORS.textMuted,
    fontSize: 10,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  pickerPrimary: {
    flex: 2,
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
    borderColor: 'rgba(99, 102, 241, 0.4)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  pickerSecondary: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  pickerTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  pickerSub: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 3,
  },
  queueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  clearLink: {
    color: '#f87171',
    fontSize: 12,
    fontWeight: '700',
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  fileBadge: {
    width: 36,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  fileMeta: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  removeBtn: {
    padding: 6,
  },
  removeBtnText: {
    color: COLORS.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 24,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 14,
    alignItems: 'center',
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  progressCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.4)',
    marginBottom: 14,
  },
  progressTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  progressTitle: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  progressPct: {
    color: COLORS.primaryLight,
    fontSize: 13,
    fontWeight: '800',
  },
  progressMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  progressMeta: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  progressSpeed: {
    color: '#34d399',
    fontSize: 11,
    fontWeight: '700',
  },
  sendBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  sendBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
});
