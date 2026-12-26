import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Polygon, Rect } from 'react-native-svg';

export interface YouTubeIconProps {
  size?: number;
}

/**
 * Crisp inline YouTube play logo badge for feeds, cards, and source rows.
 */
export function YouTubeIcon({ size = 16 }: YouTubeIconProps): React.JSX.Element {
  const height = Math.max(9, Math.round(size * 0.75));
  return (
    <View
      accessibilityLabel="YouTube"
      style={[styles.wrap, { width: size, height }]}
    >
      <Svg width={size} height={height} viewBox="0 0 24 18" fill="none">
        <Rect width={24} height={18} rx={4.5} fill="#FF0000" />
        <Polygon points="9.75,5.1 16.5,9 9.75,12.9" fill="#FFFFFF" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
