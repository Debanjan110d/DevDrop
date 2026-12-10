import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useApp } from '../../src/state/AppContext';
import { downloadFileFromPc, openFile } from '../../src/services/transfers/transfer.service';
import { nativeServer } from '../../src/services/nativeServer/nativeServer.service';
import { requestStoragePermissions } from '../../src/services/permissions/storagePermission';
import { BottomNav } from '../../src/components/BottomNav';
import { ProgressBar } from '../../src/components/ProgressBar';
import { COLORS } from '../../src/constants';
import {
  formatBytes,
  formatRelativeTime,
  getFileBadge,
  getFileCategory,
  type FileCategory,
} from '../../src/utils/format';
import type { LocalVaultFile, Transfer } from '../../src/types';

type ViewMode = 'inbox' | 'vault';

const CATEGORY_TABS: { key: FileCategory; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'image', label: 'Images' },
  { key: 'video', label: 'Videos' },
  { key: 'doc', label: 'Docs' },
  { key: 'apk', label: 'APKs' },
];

export default function ReceiveScreen() {
  const { credentials, transfers, refreshTransfers, isLoadingTransfers } = useApp();
  const [mode, setMode] = useState<ViewMode>('inbox');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<FileCategory>('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [batchDownloading, setBatchDownloading] = useState(false);

  // Local Downloads/DevDrop vault files
  const [vaultFiles, setVaultFiles] = useState<LocalVaultFile[]>([]);
  const [vaultSize, setVaultSize] = useState(0);
  const [loadingVault, setLoadingVault] = useState(false);

  const loadVault = useCallback(async () => {
    setLoadingVault(true);
    try {
      const info = await nativeServer.listLocalFiles();
      setVaultFiles(info.files || []);
      setVaultSize(info.totalBytes || 0);
    } catch {
      // ignore
    } finally {
      setLoadingVault(false);
    }
  }, []);

  useEffect(() => {
    loadVault();
  }, [loadVault, transfers.length]);

  const incomingTransfers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transfers.filter((t) => {
      if (credentials?.deviceId && t.sourceDeviceId === credentials.deviceId) return false;
      if (q && !t.fileName.toLowerCase().includes(q)) return false;
      if (category !== 'all' && getFileCategory(t.fileName, t.mimeType) !== category) return false;
      return true;
    });
  }, [transfers, credentials?.deviceId, search, category]);

  const pendingTransfers = useMemo(
    () => incomingTransfers.filter((t) => t.status === 'available'),
    [incomingTransfers]
  );

  const filteredVaultFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vaultFiles.filter((f) => {
      if (q && !f.name.toLowerCase().includes(q)) return false;
      if (category !== 'all' && getFileCategory(f.name, f.mimeType) !== category) return false;
      return true;
    });
  }, [vaultFiles, search, category]);

  const openPathCleanly = async (filePath: string, mimeType?: string) => {
    const opened = await nativeServer.openLocalFile(filePath, mimeType).catch(() => false);
    if (!opened) {
      const uri = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
      await openFile(uri, mimeType);
    }
  };

  const handleOpenTransfer = async (transfer: Transfer) => {
    try {
      await requestStoragePermissions();

      if (transfer.status === 'completed') {
        const destPath = (transfer as any).storagePath || (transfer as any).filePath;
        if (destPath) {
          await openPathCleanly(destPath, transfer.mimeType);
          return;
        }
      }

      setDownloadingId(transfer.id);
      setDownloadProgress(0);
      const localUri = await downloadFileFromPc(transfer, ({ percentage }) => {
        setDownloadProgress(percentage);
      });

      await Promise.all([refreshTransfers(), loadVault()]);
      await openPathCleanly(localUri, transfer.mimeType);
    } catch (err: any) {
      Alert.alert('Cannot Open File', err.message || 'Error downloading or opening file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadAllPending = async () => {
    if (pendingTransfers.length === 0) return;
    setBatchDownloading(true);
    try {
      await requestStoragePermissions();
      for (const item of pendingTransfers) {
        setDownloadingId(item.id);
        setDownloadProgress(0);
        await downloadFileFromPc(item, ({ percentage }) => setDownloadProgress(percentage));
      }
      await Promise.all([refreshTransfers(), loadVault()]);
      Alert.alert('All Saved', `Saved ${pendingTransfers.length} file(s) to Downloads/DevDrop.`);
    } catch (err: any) {
      Alert.alert('Batch Download Stopped', err.message || 'Error downloading queued files.');
    } finally {
      setDownloadingId(null);
      setBatchDownloading(false);
    }
  };

  const handleDeleteVaultFile = (file: LocalVaultFile) => {
    Alert.alert('Delete File?', `Remove "${file.name}" from Downloads/DevDrop?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await nativeServer.deleteLocalFile(file.path);
          loadVault();
        },
      },
    ]);
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            tintColor={COLORS.primaryLight}
            refreshing={isLoadingTransfers || loadingVault}
            onRefresh={() => {
              refreshTransfers();
              loadVault();
            }}
          />
        }
      >
        {/* Mode Switcher */}
        <View style={styles.modeTabs}>
          <TouchableOpacity
            style={[styles.modeTab, mode === 'inbox' && styles.modeTabActive]}
            onPress={() => setMode('inbox')}
          >
            <Text style={[styles.modeTabText, mode === 'inbox' && styles.modeTabTextActive]}>
              Transfer Inbox ({incomingTransfers.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeTab, mode === 'vault' && styles.modeTabActive]}
            onPress={() => {
              setMode('vault');
              loadVault();
            }}
          >
            <Text style={[styles.modeTabText, mode === 'vault' && styles.modeTabTextActive]}>
              Phone Vault ({vaultFiles.length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Search Input */}
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search files by name..."
          placeholderTextColor={COLORS.textMuted}
        />

        {/* Category Filter Strip */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
          {CATEGORY_TABS.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              style={[styles.filterPill, category === tab.key && styles.filterPillActive]}
              onPress={() => setCategory(tab.key)}
            >
              <Text
                style={[styles.filterPillText, category === tab.key && styles.filterPillTextActive]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {mode === 'inbox' ? (
          <>
            {pendingTransfers.length > 1 ? (
              <TouchableOpacity
                style={styles.batchBtn}
                onPress={handleDownloadAllPending}
                disabled={batchDownloading}
              >
                <Text style={styles.batchBtnText}>
                  {batchDownloading
                    ? `Downloading queue (${downloadProgress}%)...`
                    : `Save All ${pendingTransfers.length} Pending Files to Phone ↓`}
                </Text>
              </TouchableOpacity>
            ) : null}

            {incomingTransfers.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No matching incoming files</Text>
                <Text style={styles.emptyText}>
                  Files sent from your PC or nearby Wi-Fi devices will appear here automatically.
                </Text>
              </View>
            ) : (
              incomingTransfers.map((t) => {
                const isDownloading = downloadingId === t.id;
                const badge = getFileBadge(t.fileName, t.mimeType);
                const isPending = t.status === 'available';

                return (
                  <View key={t.id} style={styles.fileCard}>
                    <View style={styles.fileRow}>
                      <View style={[styles.iconBox, { backgroundColor: badge.bg }]}>
                        <Text style={{ fontSize: 18 }}>{badge.icon}</Text>
                      </View>
                      <View style={styles.fileInfo}>
                        <Text style={styles.fileName} numberOfLines={1}>
                          {t.fileName}
                        </Text>
                        <Text style={styles.fileMeta}>
                          {formatBytes(t.fileSize)} • {t.sourceDeviceId === 'pc-host' ? 'Host PC' : t.sourceDeviceId} •{' '}
                          {formatRelativeTime(t.createdAt)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.actionPill,
                          isPending ? styles.actionDownload : styles.actionOpen,
                        ]}
                        onPress={() => handleOpenTransfer(t)}
                        disabled={isDownloading}
                      >
                        {isDownloading ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Text style={styles.actionPillText}>
                            {isPending ? 'Save' : 'Open'}
                          </Text>
                        )}
                      </TouchableOpacity>
                    </View>
                    {isDownloading ? (
                      <View style={{ marginTop: 10 }}>
                        <ProgressBar percentage={downloadProgress} color={COLORS.accent} height={5} />
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </>
        ) : (
          <>
            <View style={styles.vaultSummary}>
              <Text style={styles.vaultSummaryText}>
                Folder: <Text style={{ color: COLORS.primaryLight }}>Downloads/DevDrop</Text>
              </Text>
              <Text style={styles.vaultSummarySize}>{formatBytes(vaultSize)}</Text>
            </View>

            {filteredVaultFiles.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Vault is empty</Text>
                <Text style={styles.emptyText}>
                  Any file saved to Downloads/DevDrop can be browsed, opened, or shared offline right here.
                </Text>
              </View>
            ) : (
              filteredVaultFiles.map((file) => {
                const badge = getFileBadge(file.name, file.mimeType);
                return (
                  <View key={file.path} style={styles.fileCard}>
                    <View style={styles.fileRow}>
                      <View style={[styles.iconBox, { backgroundColor: badge.bg }]}>
                        <Text style={{ fontSize: 18 }}>{badge.icon}</Text>
                      </View>
                      <View style={styles.fileInfo}>
                        <Text style={styles.fileName} numberOfLines={1}>
                          {file.name}
                        </Text>
                        <Text style={styles.fileMeta}>
                          {formatBytes(file.size)} • {formatRelativeTime(file.modifiedAt)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.actionPill, styles.actionOpen]}
                        onPress={() => openPathCleanly(file.path, file.mimeType)}
                      >
                        <Text style={styles.actionPillText}>Open</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.shareBtn}
                        onPress={() => openFile(`file://${file.path}`, file.mimeType).catch(() => {})}
                      >
                        <Text style={styles.shareBtnText}>↗</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => handleDeleteVaultFile(file)}
                      >
                        <Text style={styles.deleteBtnText}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}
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
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 12,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 9,
  },
  modeTabActive: {
    backgroundColor: COLORS.primary,
  },
  modeTabText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  modeTabTextActive: {
    color: '#fff',
  },
  searchInput: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 13,
    marginBottom: 10,
  },
  filterRow: {
    flexDirection: 'row',
    marginBottom: 14,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 9999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginRight: 8,
  },
  filterPillActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.22)',
    borderColor: COLORS.primary,
  },
  filterPillText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  filterPillTextActive: {
    color: COLORS.primaryLight,
  },
  batchBtn: {
    backgroundColor: COLORS.success,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginBottom: 12,
  },
  batchBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  vaultSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 12,
  },
  vaultSummaryText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  vaultSummarySize: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  fileCard: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 10,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  fileMeta: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  actionPill: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  actionDownload: {
    backgroundColor: COLORS.primary,
  },
  actionOpen: {
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
  },
  actionPillText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  shareBtn: {
    backgroundColor: '#1e293b',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  shareBtnText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  deleteBtn: {
    padding: 6,
  },
  deleteBtnText: {
    color: '#f87171',
    fontSize: 13,
    fontWeight: '700',
  },
});
