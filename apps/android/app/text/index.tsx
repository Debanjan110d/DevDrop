import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Share,
  Alert,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useApp } from '../../src/state/AppContext';
import { fetchDevices } from '../../src/services/api/client';
import { socketService } from '../../src/services/sockets/socket.service';
import { sendDirectText } from '../../src/services/network/directTransfer.service';
import { nativeServer } from '../../src/services/nativeServer/nativeServer.service';
import { BottomNav } from '../../src/components/BottomNav';
import { COLORS } from '../../src/constants';
import { formatRelativeTime } from '../../src/utils/format';
import type { Device } from '../../src/types';

interface TextSnippet {
  id: string;
  text: string;
  senderName: string;
  createdAt: number;
}

const URL_REGEX = /(https?:\/\/[^\s]+)/i;

export default function TextScreen() {
  const { target } = useLocalSearchParams<{ target?: string }>();
  const { credentials, effectiveDeviceName, nearbyPeers } = useApp();

  const [textInput, setTextInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [snippets, setSnippets] = useState<TextSnippet[]>([]);
  const [loadingSnippets, setLoadingSnippets] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string>(target || 'pc-host');

  useEffect(() => {
    if (target) setSelectedTargetId(target);
  }, [target]);

  useEffect(() => {
    (async () => {
      try {
        const list = await fetchDevices();
        const others = list.filter((d) => d.id !== credentials?.deviceId && d.platform !== 'server');
        setDevices(others);
      } catch {
        // PC is default
      }
    })();
  }, [credentials?.deviceId]);

  const loadSnippets = useCallback(async () => {
    if (!credentials?.serverUrl) return;
    try {
      setLoadingSnippets(true);
      const cleanUrl = credentials.serverUrl.replace(/\/+$/, '');
      const res = await fetch(`${cleanUrl}/api/text`, {
        headers: {
          Authorization: `Bearer ${credentials.deviceToken}`,
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setSnippets(json.data);
        }
      }
    } catch {
      // Ignore
    } finally {
      setLoadingSnippets(false);
    }
  }, [credentials?.serverUrl, credentials?.deviceToken]);

  useEffect(() => {
    loadSnippets();

    const socket = socketService.getRawSocket();
    if (!socket) return;

    const handleTextReceived = (data: any) => {
      if (data?.text) {
        setSnippets((prev) => [
          {
            id: data.id || String(Date.now()),
            text: data.text,
            senderName: data.senderName || 'PC',
            createdAt: data.createdAt || data.timestamp || Date.now(),
          },
          ...prev.filter((item) => item.id !== data.id),
        ]);
      }
    };

    socket.on('text:received', handleTextReceived);
    return () => {
      socket.off('text:received', handleTextReceived);
    };
  }, [loadSnippets]);

  const handlePasteFromClipboard = async () => {
    const clip = await nativeServer.getClipboardText();
    if (!clip) {
      Alert.alert('Clipboard Empty', 'No text found in Android clipboard.');
      return;
    }
    setTextInput((prev) => (prev ? `${prev}\n${clip}` : clip));
  };

  const handleNativeCopy = async (id: string, text: string) => {
    const copied = await nativeServer.copyToClipboard(text);
    if (copied) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } else {
      await Share.share({ message: text }).catch(() => {});
    }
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

  const handleSendText = async () => {
    if (!textInput.trim()) return;

    setIsSending(true);
    const content = textInput.trim();
    try {
      if (selectedTargetId.startsWith('peer:')) {
        const parts = selectedTargetId.split(':');
        const peerIp = parts[1];
        const peerPort = parseInt(parts[2], 10) || 4545;
        await sendDirectText(peerIp, peerPort, content, effectiveDeviceName);
        setSnippets((prev) => [
          {
            id: `sent-${Date.now()}`,
            text: content,
            senderName: `You → ${getTargetName()}`,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
        setTextInput('');
        Alert.alert('Sent', `Text sent directly to ${getTargetName()}.`);
      } else {
        if (!credentials?.serverUrl) {
          Alert.alert('Offline', 'PC Server is not connected. Select a nearby Wi-Fi device instead.');
          return;
        }

        const cleanUrl = credentials.serverUrl.replace(/\/+$/, '');
        try {
          const res = await fetch(`${cleanUrl}/api/text`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${credentials.deviceToken}`,
            },
            body: JSON.stringify({
              text: content,
              destinationDeviceId: selectedTargetId || 'pc-host',
            }),
          });
          if (!res.ok) {
            const urlObj = new URL(cleanUrl);
            await sendDirectText(
              urlObj.hostname,
              parseInt(urlObj.port, 10) || 4545,
              content,
              effectiveDeviceName
            );
          }
        } catch {
          const urlObj = new URL(cleanUrl);
          await sendDirectText(
            urlObj.hostname,
            parseInt(urlObj.port, 10) || 4545,
            content,
            effectiveDeviceName
          );
        }

        setSnippets((prev) => [
          {
            id: `sent-${Date.now()}`,
            text: content,
            senderName: 'You',
            createdAt: Date.now(),
          },
          ...prev,
        ]);
        setTextInput('');
        loadSnippets();
      }
    } catch (err: any) {
      Alert.alert('Send Failed', err.message || 'Could not deliver text.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        {/* Target Picker */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Send Text To</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.deviceRow}>
            <TouchableOpacity
              style={[styles.deviceChip, selectedTargetId === 'pc-host' && styles.deviceChipSelected]}
              onPress={() => setSelectedTargetId('pc-host')}
            >
              <Text style={styles.chipIcon}>💻</Text>
              <Text
                style={[styles.chipName, selectedTargetId === 'pc-host' && styles.chipNameSelected]}
              >
                Host PC
              </Text>
            </TouchableOpacity>

            {nearbyPeers.map((peer) => {
              const peerId = `peer:${peer.ip}:${peer.port}`;
              const isSelected = selectedTargetId === peerId;
              return (
                <TouchableOpacity
                  key={peer.id}
                  style={[styles.deviceChip, isSelected && styles.deviceChipSelected]}
                  onPress={() => setSelectedTargetId(peerId)}
                >
                  <Text style={styles.chipIcon}>
                    {peer.nodeType === 'android-peer' ? '📱' : '💻'}
                  </Text>
                  <Text
                    style={[styles.chipName, isSelected && styles.chipNameSelected]}
                    numberOfLines={1}
                  >
                    {peer.name}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {devices.map((d) => (
              <TouchableOpacity
                key={d.id}
                style={[styles.deviceChip, selectedTargetId === d.id && styles.deviceChipSelected]}
                onPress={() => setSelectedTargetId(d.id)}
              >
                <Text style={styles.chipIcon}>📱</Text>
                <Text style={[styles.chipName, selectedTargetId === d.id && styles.chipNameSelected]}>
                  {d.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Text Composer */}
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <Text style={styles.sectionTitle}>Quick Text & Clipboard</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity style={styles.pastePill} onPress={handlePasteFromClipboard}>
                <Text style={styles.pastePillText}>Paste Clipboard</Text>
              </TouchableOpacity>
              {textInput.length > 0 ? (
                <TouchableOpacity onPress={() => setTextInput('')}>
                  <Text style={styles.clearLink}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <TextInput
            style={styles.textInput}
            multiline
            numberOfLines={5}
            value={textInput}
            onChangeText={setTextInput}
            placeholder="Type or paste links, code, notes..."
            placeholderTextColor="#64748b"
            textAlignVertical="top"
          />

          <View style={styles.composerFooter}>
            <Text style={styles.charCount}>{textInput.length} chars</Text>
            <TouchableOpacity
              style={[styles.sendBtn, (!textInput.trim() || isSending) && styles.sendBtnDisabled]}
              disabled={!textInput.trim() || isSending}
              onPress={handleSendText}
            >
              {isSending ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.sendBtnText}>Send to {getTargetName()} ➔</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* History Snippets */}
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <Text style={styles.sectionTitle}>Recent Snippets ({snippets.length})</Text>
            <TouchableOpacity onPress={loadSnippets}>
              <Text style={styles.refreshText}>Refresh</Text>
            </TouchableOpacity>
          </View>

          {loadingSnippets ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 20 }} />
          ) : snippets.length === 0 ? (
            <Text style={styles.emptyText}>No shared snippets yet.</Text>
          ) : (
            <View style={styles.snippetsList}>
              {snippets.map((snip) => {
                const isCopied = copiedId === snip.id;
                const urlMatch = snip.text.match(URL_REGEX);
                return (
                  <View key={snip.id} style={styles.snippetCard}>
                    <View style={styles.snippetHeader}>
                      <View>
                        <Text style={styles.snippetSender}>{snip.senderName || 'PC'}</Text>
                        <Text style={styles.snippetTime}>{formatRelativeTime(snip.createdAt)}</Text>
                      </View>
                      <View style={styles.snippetActions}>
                        {urlMatch?.[1] ? (
                          <TouchableOpacity
                            style={styles.urlBtn}
                            onPress={() => Linking.openURL(urlMatch[1]!).catch(() => {})}
                          >
                            <Text style={styles.urlBtnText}>Open ↗</Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                          style={[styles.copyBtn, isCopied && styles.copyBtnDone]}
                          onPress={() => handleNativeCopy(snip.id, snip.text)}
                        >
                          <Text style={[styles.copyBtnText, isCopied && { color: '#34d399' }]}>
                            {isCopied ? '✓ Copied!' : 'Copy'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.shareBtn}
                          onPress={() => Share.share({ message: snip.text }).catch(() => {})}
                        >
                          <Text style={styles.shareBtnText}>Share</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    <Text selectable style={styles.snippetText}>
                      {snip.text}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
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
  headerRow: {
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
  pastePill: {
    backgroundColor: 'rgba(99, 102, 241, 0.16)',
    borderColor: 'rgba(99, 102, 241, 0.4)',
    borderWidth: 1,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  pastePillText: {
    color: COLORS.primaryLight,
    fontSize: 11,
    fontWeight: '700',
  },
  clearLink: {
    color: '#f87171',
    fontSize: 12,
    fontWeight: '700',
    paddingVertical: 4,
  },
  refreshText: {
    color: COLORS.primaryLight,
    fontSize: 12,
    fontWeight: '700',
  },
  deviceRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  deviceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    fontSize: 16,
  },
  chipName: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  chipNameSelected: {
    color: '#fff',
  },
  textInput: {
    backgroundColor: '#0a0f1c',
    borderColor: '#293548',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    color: '#f8fafc',
    fontSize: 14,
    minHeight: 110,
    fontFamily: 'monospace',
  },
  composerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  charCount: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  sendBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  sendBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginVertical: 16,
  },
  snippetsList: {
    gap: 10,
  },
  snippetCard: {
    backgroundColor: '#0a0f1c',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  snippetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  snippetSender: {
    color: COLORS.primaryLight,
    fontSize: 12,
    fontWeight: '700',
  },
  snippetTime: {
    color: '#64748b',
    fontSize: 10,
  },
  snippetActions: {
    flexDirection: 'row',
    gap: 6,
  },
  copyBtn: {
    backgroundColor: '#1e293b',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#334155',
  },
  copyBtnDone: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: 'rgba(16, 185, 129, 0.4)',
  },
  copyBtnText: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
  },
  urlBtn: {
    backgroundColor: 'rgba(99, 102, 241, 0.18)',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  urlBtnText: {
    color: COLORS.primaryLight,
    fontSize: 11,
    fontWeight: '700',
  },
  shareBtn: {
    backgroundColor: '#1e293b',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  shareBtnText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  snippetText: {
    color: '#e2e8f0',
    fontSize: 13,
    fontFamily: 'monospace',
    lineHeight: 19,
  },
});
