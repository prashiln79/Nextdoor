import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Path,
  Polygon,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import type { BusinessBrandTheme } from '../../shared';

export interface BusinessBrandLogoProps {
  theme: BusinessBrandTheme;
  size?: number;
  borderRadius?: number;
}

/**
 * Renders a crisp vector icon for recognized famous brands (e.g. Domino's, KFC, McDonald's)
 * when a custom business logo image is not provided, falling back to a category monogram.
 */
export function BusinessBrandLogo({
  theme,
  size = 52,
  borderRadius,
}: BusinessBrandLogoProps): React.JSX.Element {
  const radius = borderRadius ?? Math.round(size * 0.26);

  if (theme.svgShapes && theme.svgShapes.length > 0) {
    return (
      <View
        accessibilityLabel={theme.brandName ?? theme.categoryLabel}
        style={[
          styles.svgBox,
          {
            width: size,
            height: size,
            borderRadius: radius,
            borderColor: theme.borderHex,
          },
        ]}
      >
        <Svg width={size} height={size} viewBox="0 0 64 64">
          {theme.svgShapes.map((shape, idx) => {
            if (shape.kind === 'rect') {
              return (
                <Rect
                  key={idx}
                  x={shape.x}
                  y={shape.y}
                  width={shape.width}
                  height={shape.height}
                  rx={shape.rx}
                  fill={shape.fill}
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                />
              );
            }
            if (shape.kind === 'circle') {
              return (
                <Circle
                  key={idx}
                  cx={shape.cx}
                  cy={shape.cy}
                  r={shape.r}
                  fill={shape.fill}
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                />
              );
            }
            if (shape.kind === 'path') {
              return (
                <Path
                  key={idx}
                  d={shape.d}
                  fill={shape.fill ?? 'none'}
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                  strokeLinecap={shape.strokeLinecap}
                  strokeLinejoin={shape.strokeLinejoin}
                />
              );
            }
            if (shape.kind === 'polygon') {
              return (
                <Polygon
                  key={idx}
                  points={shape.points}
                  fill={shape.fill}
                  stroke={shape.stroke}
                  strokeWidth={shape.strokeWidth}
                />
              );
            }
            return (
              <SvgText
                key={idx}
                x={shape.x}
                y={shape.y}
                fill={shape.fill}
                fontSize={shape.fontSize}
                fontWeight={shape.fontWeight ?? '900'}
                letterSpacing={shape.letterSpacing}
                textAnchor={shape.textAnchor ?? 'middle'}
              >
                {shape.content}
              </SvgText>
            );
          })}
        </Svg>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.monogramBox,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: theme.tintHex,
          borderColor: theme.borderHex,
        },
      ]}
    >
      <Text
        style={[
          styles.monogramText,
          {
            color: theme.accentHex,
            fontSize: Math.max(12, Math.round(size * 0.33)),
          },
        ]}
      >
        {theme.initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  svgBox: {
    overflow: 'hidden',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramBox: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});
