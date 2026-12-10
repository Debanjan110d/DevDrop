import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../constants';

const TABS = [
  { label: 'Home', path: '/dashboard', icon: '⌂' },
  { label: 'Send', path: '/send', icon: '↑' },
  { label: 'Vault', path: '/receive', icon: '↓' },
  { label: 'Text', path: '/text', icon: '✎' },
  { label: 'Settings', path: '/settings', icon: '⚙' },
] as const;

export function BottomNav() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {TABS.map((tab) => {
        const active = pathname === tab.path || (tab.path !== '/dashboard' && pathname.startsWith(tab.path));
        return (
          <TouchableOpacity
            key={tab.path}
            style={[styles.tab, active && styles.tabActive]}
            onPress={() => {
              if (!active) {
                router.replace(tab.path);
              }
            }}
            activeOpacity={0.75}
          >
            <Text style={[styles.icon, active && styles.iconActive]}>{tab.icon}</Text>
            <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: '#0c111d',
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    paddingTop: 8,
    paddingHorizontal: 8,
    justifyContent: 'space-around',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 10,
  },
  tabActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
  },
  icon: {
    fontSize: 16,
    color: COLORS.textMuted,
    fontWeight: '700',
  },
  iconActive: {
    color: COLORS.primaryLight,
  },
  label: {
    fontSize: 11,
    color: COLORS.textMuted,
    fontWeight: '600',
    marginTop: 2,
  },
  labelActive: {
    color: COLORS.primaryLight,
  },
});
