import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../src/state/AppContext';
import { nativeServer } from '../src/services/nativeServer/nativeServer.service';
import { sendDirectText } from '../src/services/network/directTransfer.service';
import { UpdateBanner } from '../src/components/UpdateBanner';
import { BottomNav } from '../src/components/BottomNav';
import { COLORS } from '../src/constants';
import { formatBytes } from '../src/utils/format';

export default function DashboardScreen() {
  const router = useRouter();
  const {
    isPaired,
    credentials,
    effectiveDeviceName,
    serverOnline,
    socketStatus,
    transfers,
    refreshTransfers,
    isLoadingTransfers,
    localIp,
    listeningPort,
    isServerRunning,
    nearbyPeers,
    isScanningPeers,
    scanNearbyPeers,
    latestDirectDrop,
    clearLatestDirectDrop,
    checkForAppUpdate,
  } = useApp();

  const [vaultStats, setVaultStats] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });
  const [sendingClipboard, setSendingClipboard] = useState(false);

  const loadVaultStats = useCallback(async () => {
    try {
      const info = await nativeServer.listLocalFiles();
      setVaultStats({ count: info.count, totalBytes: info.totalBytes });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadVaultStats();
  }, [loadVaultStats, transfers.length]);

  const availableToDownload = transfers.filter(
    (t) => t.status === 'available' && t.sourceDeviceId !== credentials?.deviceId
  );
  const completedCount = transfers.filter((t) => t.status === 'completed').length;

  const handleQuickClipboardDrop = async () => {
    setSendingClipboard(true);
    try {
      const clip = (await nativeServer.getClipboardText()).trim();
      if (!clip) {
        Alert.alert('Clipboard Empty', 'Copy some text or a link first, then tap Paste & Send.');
        return;
      }

      if (isPaired && serverOnline && credentials?.serverUrl) {
        const cleanUrl = credentials.serverUrl.replace(/\/+$/, '');
        const res = await fetch(`${cleanUrl}/api/text`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${credentials.deviceToken}`,
          },
          body: JSON.stringify({
            text: clip,
            destinationDeviceId: 'pc-host',
          }),
        });
        if (!res.ok) throw new Error(`Server responded with ${res.status}`);
        Alert.alert('Sent to PC', `Pushed ${clip.length} chars from clipboard to Host PC.`);
        refreshTransfers();
        return;
      }

      if (nearbyPeers.length > 0) {
        const peer = nearbyPeers[0]!;
        await sendDirectText(peer.ip, peer.port, clip, effectiveDeviceName);
        Alert.alert('Direct Drop Sent', `Sent clipboard text directly to ${peer.name}.`);
        return;
      }

      Alert.alert(
        'No Target Connected',
        'Pair with your PC or wait for a Wi-Fi peer to appear before pushing clipboard text.'
      );
    } catch (err: any) {
      Alert.alert('Clipboard Send Failed', err?.message || 'Could not push clipboard text.');
    } finally {
      setSendingClipboard(false);
    }
  };

  const handleCopyIncomingText = async () => {
    if (!latestDirectDrop?.text) return;
    await nativeServer.copyToClipboard(latestDirectDrop.text);
    clearLatestDirectDrop();
    Alert.alert('Copied', 'Incoming text copied to Android clipboard.');
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            tintColor={COLORS.primaryLight}
            refreshing={isLoadingTransfers || isScanningPeers}
            onRefresh={() => {
              refreshTransfers();
              scanNearbyPeers();
              loadVaultStats();
              checkForAppUpdate().catch(() => {});
            }}
          />
        }
      >
        <UpdateBanner />

        {latestDirectDrop ? (
          <View style={styles.directDropBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.directDropTitle}>
                {latestDirectDrop.type === 'file' ? 'File Received Over Wi-Fi' : 'Quick Text Received'}
              </Text>
              <Text style={styles.directDropSub} numberOfLines={2}>
                {latestDirectDrop.type === 'file'
                  ? `${latestDirectDrop.name} • from ${latestDirectDrop.sender}`
                  : `${latestDirectDrop.text} — ${latestDirectDrop.sender}`}
              </Text>
            </View>
            {latestDirectDrop.type === 'text' ? (
              <TouchableOpacity style={styles.directDropBtn} onPress={handleCopyIncomingText}>
                <Text style={styles.directDropBtnText}>Copy</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[styles.directDropBtn, { backgroundColor: '#1e293b' }]}
              onPress={() => {
                clearLatestDirectDrop();
                router.push(latestDirectDrop.type === 'file' ? '/receive' : '/text');
              }}
            >
              <Text style={styles.directDropBtnText}>Open</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Hero Status Card */}
        <View style={styles.heroCard}>
          <View style={styles.cardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>
                {serverOnline ? 'CONNECTED WORKSPACE' : 'AUTONOMOUS LAN P2P'}
              </Text>
              <Text style={styles.cardTitle}>
                {serverOnline ? 'Host Computer Online' : effectiveDeviceName}
              </Text>
              <Text style={styles.cardSubtitle} numberOfLines={1}>
                {serverOnline
                  ? `${credentials?.serverUrl} • WebSocket ${socketStatus}`
                  : `Direct Wi-Fi Listener • ${localIp || 'Checking IP...'}:${listeningPort}`}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                serverOnline
                  ? styles.statusOnline
                  : isServerRunning
                  ? styles.statusP2P
                  : styles.statusOffline,
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: serverOnline
                      ? '#34d399'
                      : isServerRunning
                      ? '#818cf8'
                      : '#f87171',
                  },
                ]}
              />
              <Text style={styles.statusText}>
                {serverOnline ? 'Online' : isServerRunning ? 'P2P Ready' : 'Offline'}
              </Text>
            </View>
          </View>

          <View style={styles.statsStrip}>
            <TouchableOpacity style={styles.statBox} onPress={() => router.push('/receive')}>
              <Text style={styles.statValue}>{availableToDownload.length}</Text>
              <Text style={styles.statLabel}>Pending</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.statBox} onPress={() => router.push('/history')}>
              <Text style={styles.statValue}>{completedCount}</Text>
              <Text style={styles.statLabel}>Completed</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.statBox} onPress={() => router.push('/receive')}>
              <Text style={styles.statValue}>{vaultStats.count}</Text>
              <Text style={styles.statLabel}>Vault ({formatBytes(vaultStats.totalBytes)})</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Primary Action Grid */}
        <View style={styles.actionsGrid}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionSend]}
            onPress={() => router.push('/send')}
          >
            <Text style={styles.actionIcon}>↑</Text>
            <Text style={styles.actionBtnTitle}>Send Files</Text>
            <Text style={styles.actionBtnSub}>Batch files & media</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtn, styles.actionReceive]}
            onPress={() => router.push('/receive')}
          >
            <View style={styles.receiveTopRow}>
              <Text style={[styles.actionIcon, { color: '#34d399', backgroundColor: 'rgba(16,185,129,0.16)' }]}>
                ↓
              </Text>
              {availableToDownload.length > 0 ? (
                <View style={styles.badgeCount}>
                  <Text style={styles.badgeCountText}>{availableToDownload.length}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.actionBtnTitle}>Files & Vault</Text>
            <Text style={styles.actionBtnSub}>
              {availableToDownload.length > 0
                ? `${availableToDownload.length} ready to download`
                : 'Downloads/DevDrop'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Instant 1-Tap Clipboard Drop */}
        <TouchableOpacity
          style={styles.clipboardDropBtn}
          onPress={handleQuickClipboardDrop}
          disabled={sendingClipboard}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.clipboardDropTitle}>
              {sendingClipboard ? 'Pushing Clipboard...' : 'Paste & Send Clipboard Now'}
            </Text>
            <Text style={styles.clipboardDropSub}>
              Instantly push whatever text or link you just copied to PC or nearby peer
            </Text>
          </View>
          <Text style={styles.clipboardArrow}>➔</Text>
        </TouchableOpacity>

        {/* Pairing & Tools Strip */}
        <View style={styles.qrBarContainer}>
          <TouchableOpacity style={styles.qrBarBtn} onPress={() => router.push('/pairing')}>
            <Text style={styles.qrBarBtnText}>Scan QR to Pair</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.qrBarBtn} onPress={() => router.push('/devices')}>
            <Text style={styles.qrBarBtnText}>Network & My QR</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.qrBarBtn} onPress={() => router.push('/history')}>
            <Text style={styles.qrBarBtnText}>History</Text>
          </TouchableOpacity>
        </View>

        {/* Nearby Devices on Wi-Fi */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Nearby Wi-Fi Devices ({nearbyPeers.length})</Text>
          <TouchableOpacity onPress={scanNearbyPeers} disabled={isScanningPeers}>
            <Text style={styles.refreshLink}>
              {isScanningPeers ? 'Scanning...' : 'Scan Wi-Fi'}
            </Text>
          </TouchableOpacity>
        </View>

        {nearbyPeers.length === 0 ? (
          <View style={styles.emptyPeerCard}>
            <Text style={styles.emptyPeerTitle}>
              {isScanningPeers ? 'Scanning local subnet...' : 'No nearby nodes detected yet'}
            </Text>
            <Text style={styles.emptyPeerText}>
              Keep DevDrop open on your Windows PC or another phone on the same Wi-Fi, then pull down or tap Scan Wi-Fi.
            </Text>
          </View>
        ) : (
          nearbyPeers.map((peer) => {
            const targetKey = `peer:${peer.ip}:${peer.port}`;
            return (
              <View key={peer.id} style={styles.peerCard}>
                <View style={styles.peerIconBox}>
                  <Text style={styles.peerIconText}>
                    {peer.nodeType === 'android-peer' ? '📱' : '💻'}
                  </Text>
                </View>
                <View style={styles.peerDetails}>
                  <Text style={styles.peerName} numberOfLines={1}>
                    {peer.name}
                  </Text>
                  <Text style={styles.peerIp}>
                    {peer.ip}:{peer.port} • {peer.nodeType === 'android-peer' ? 'Android Peer' : 'PC Host'}
                  </Text>
                </View>
                <View style={styles.peerActions}>
                  <TouchableOpacity
                    style={styles.peerBtn}
                    onPress={() => router.push({ pathname: '/send', params: { target: targetKey } })}
                  >
                    <Text style={styles.peerBtnText}>File</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.peerBtn, styles.peerBtnAlt]}
                    onPress={() => router.push({ pathname: '/text', params: { target: targetKey } })}
                  >
                    <Text style={[styles.peerBtnText, { color: '#0f172a' }]}>Text</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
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
  directDropBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    borderColor: 'rgba(56, 189, 248, 0.45)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  directDropTitle: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
  },
  directDropSub: {
    color: '#e2e8f0',
    fontSize: 12,
    marginTop: 2,
  },
  directDropBtn: {
    backgroundColor: '#0284c7',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  directDropBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  heroCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  eyebrow: {
    color: COLORS.primaryLight,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  cardTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
  },
  cardSubtitle: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusOnline: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  statusP2P: {
    backgroundColor: 'rgba(99, 102, 241, 0.16)',
  },
  statusOffline: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
  },
  statusText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '700',
  },
  statsStrip: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  statBox: {
    flex: 1,
    backgroundColor: '#0c1220',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  statValue: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
  },
  statLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  actionsGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  actionBtn: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  actionSend: {
    borderColor: 'rgba(99, 102, 241, 0.35)',
  },
  actionReceive: {
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  receiveTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  actionIcon: {
    width: 34,
    height: 34,
    lineHeight: 34,
    textAlign: 'center',
    borderRadius: 10,
    backgroundColor: 'rgba(99, 102, 241, 0.16)',
    color: COLORS.primaryLight,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 10,
    overflow: 'hidden',
  },
  actionBtnTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  actionBtnSub: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  badgeCount: {
    backgroundColor: COLORS.success,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
    marginBottom: 10,
  },
  badgeCountText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  clipboardDropBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161f33',
    borderColor: 'rgba(129, 140, 248, 0.35)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    gap: 12,
  },
  clipboardDropTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  clipboardDropSub: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  clipboardArrow: {
    color: COLORS.primaryLight,
    fontSize: 18,
    fontWeight: '700',
  },
  qrBarContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
  },
  qrBarBtn: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  qrBarBtnText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  refreshLink: {
    color: COLORS.primaryLight,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyPeerCard: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  emptyPeerTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptyPeerText: {
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 18,
  },
  peerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    marginBottom: 10,
    gap: 10,
  },
  peerIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  peerIconText: {
    fontSize: 20,
  },
  peerDetails: {
    flex: 1,
  },
  peerName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  peerIp: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  peerActions: {
    flexDirection: 'row',
    gap: 6,
  },
  peerBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
  },
  peerBtnAlt: {
    backgroundColor: '#38bdf8',
  },
  peerBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
});
