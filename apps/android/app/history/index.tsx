import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../../src/state/AppContext';
import { BottomNav } from '../../src/components/BottomNav';
import { COLORS } from '../../src/constants';
import { formatBytes, formatRelativeTime, getFileBadge } from '../../src/utils/format';

type FilterType = 'all' | 'completed' | 'active' | 'failed';

export default function HistoryScreen() {
  const router = useRouter();
  const { transfers, refreshTransfers, isLoadingTransfers } = useApp();
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');

  const summary = useMemo(() => {
    const completed = transfers.filter((t) => t.status === 'completed');
    const totalBytes = completed.reduce((acc, t) => acc + (t.fileSize || 0), 0);
    return {
      total: transfers.length,
      completed: completed.length,
      totalBytes,
    };
  }, [transfers]);

  const filteredTransfers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transfers.filter((t) => {
      if (q && !t.fileName.toLowerCase().includes(q)) return false;
      if (filter === 'completed') return t.status === 'completed';
      if (filter === 'active') {
        return t.status === 'uploading' || t.status === 'downloading' || t.status === 'pending' || t.status === 'available';
      }
      if (filter === 'failed') return t.status === 'failed' || t.status === 'cancelled';
      return true;
    });
  }, [transfers, filter, search]);

  return (
    <View style={styles.screen}>
      {/* Stats Strip */}
      <View style={styles.statsBar}>
        <View style={styles.statItem}>
          <Text style={styles.statValue}>{summary.total}</Text>
          <Text style={styles.statLabel}>Transfers</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={[styles.statValue, { color: '#34d399' }]}>{summary.completed}</Text>
          <Text style={styles.statLabel}>Completed</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={[styles.statValue, { color: COLORS.accent }]}>{formatBytes(summary.totalBytes)}</Text>
          <Text style={styles.statLabel}>Volume</Text>
        </View>
      </View>

      {/* Search */}
      <View style={styles.controlsWrap}>
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search transfer history..."
          placeholderTextColor={COLORS.textMuted}
        />

        <View style={styles.filterRow}>
          {(['all', 'completed', 'active', 'failed'] as FilterType[]).map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[styles.filterChip, filter === tab && styles.activeChip]}
              onPress={() => setFilter(tab)}
            >
              <Text style={[styles.filterText, filter === tab && styles.activeFilterText]}>
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            tintColor={COLORS.primaryLight}
            refreshing={isLoadingTransfers}
            onRefresh={refreshTransfers}
          />
        }
      >
        {filteredTransfers.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No matching transfers</Text>
            <Text style={styles.emptyText}>
              Completed and queued transfers across PC & Wi-Fi peers appear here.
            </Text>
          </View>
        ) : (
          filteredTransfers.map((item) => {
            const badge = getFileBadge(item.fileName, item.mimeType);
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.itemCard}
                onPress={() => router.push('/receive')}
                activeOpacity={0.8}
              >
                <View style={[styles.itemIconBox, { backgroundColor: badge.bg }]}>
                  <Text style={styles.itemIcon}>{badge.icon}</Text>
                </View>
                <View style={styles.itemInfo}>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.fileName}
                  </Text>
                  <Text style={styles.itemMeta}>
                    {formatBytes(item.fileSize)} •{' '}
                    {item.direction === 'mobile-to-pc' ? 'Outgoing ↑' : 'Incoming ↓'} •{' '}
                    {formatRelativeTime(item.createdAt)}
                  </Text>
                </View>
                <View
                  style={[
                    styles.badge,
                    item.status === 'completed'
                      ? styles.badgeSuccess
                      : item.status === 'failed' || item.status === 'cancelled'
                      ? styles.badgeDanger
                      : styles.badgeWarning,
                  ]}
                >
                  <Text style={styles.badgeText}>{item.status}</Text>
                </View>
              </TouchableOpacity>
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
  statsBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
  },
  statItem: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  statValue: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
  },
  statLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  controlsWrap: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.cardBorder,
  },
  searchInput: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.text,
    fontSize: 13,
    marginBottom: 10,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 9999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  activeChip: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  activeFilterText: {
    color: '#fff',
  },
  listContent: {
    padding: 16,
    paddingBottom: 28,
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 32,
    alignItems: 'center',
    marginTop: 24,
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
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  itemIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  itemIcon: {
    fontSize: 18,
  },
  itemInfo: {
    flex: 1,
    marginRight: 10,
  },
  itemName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  itemMeta: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeSuccess: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
  },
  badgeWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
  },
  badgeDanger: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
  },
  badgeText: {
    color: COLORS.text,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
});
