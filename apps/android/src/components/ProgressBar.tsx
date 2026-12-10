import React from 'react';
import { View, StyleSheet } from 'react-native';
import { COLORS } from '../constants';

interface ProgressBarProps {
  percentage: number;
  color?: string;
  height?: number;
}

export function ProgressBar({ percentage, color = COLORS.primary, height = 6 }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, percentage));
  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }]}>
      <View
        style={[
          styles.fill,
          {
            width: `${clamped}%`,
            backgroundColor: color,
            borderRadius: height / 2,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    backgroundColor: '#1e293b',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
});
