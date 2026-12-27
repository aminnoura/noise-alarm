import { useState } from 'react';
import { LayoutChangeEvent, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { useTheme } from '../lib/theme';

/**
 * Simple bar chart. `labels` are shown under every `labelEvery`-th bar.
 * Bars are drawn left-to-right in time order regardless of layout direction.
 */
export function BarChart({ values, labels, height = 160, labelEvery = 1, highlightLast = false }: { values: number[]; labels: string[]; height?: number; labelEvery?: number; highlightLast?: boolean }) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const max = Math.max(1, ...values);
  const top = 16;
  const bottom = 20;
  const chartH = height - top - bottom;
  const slot = values.length > 0 ? width / values.length : 0;
  const barW = Math.max(2, slot * 0.62);

  return (
    <View onLayout={onLayout} style={{ height, direction: 'ltr' }}>
      {width > 0 && (
        <Svg width={width} height={height}>
          <Line x1={0} x2={width} y1={top + chartH} y2={top + chartH} stroke={c.border} strokeWidth={1} />
          {values.map((v, i) => {
            const h = (v / max) * chartH;
            const x = i * slot + (slot - barW) / 2;
            const isLast = highlightLast && i === values.length - 1;
            return (
              <Rect
                key={i}
                x={x}
                y={top + chartH - h}
                width={barW}
                height={Math.max(v > 0 ? 3 : 0, h)}
                rx={Math.min(4, barW / 2)}
                fill={isLast ? c.accent : c.primary}
                opacity={v > 0 ? 1 : 0.3}
              />
            );
          })}
          {values.map((v, i) =>
            v === max && v > 0 ? (
              <SvgText key={`v${i}`} x={i * slot + slot / 2} y={top - 4} fontSize={10} fill={c.muted} textAnchor="middle">
                {v}
              </SvgText>
            ) : null
          )}
          {labels.map((l, i) =>
            i % labelEvery === 0 ? (
              <SvgText key={`l${i}`} x={i * slot + slot / 2} y={height - 4} fontSize={10} fill={c.muted} textAnchor="middle">
                {l}
              </SvgText>
            ) : null
          )}
        </Svg>
      )}
    </View>
  );
}
