import { memo } from 'react';
import Svg, { G, Path } from 'react-native-svg';

import { ICON_GROUP, type IconName } from './names.gen';

export type { IconName } from './names.gen';

/** One native path of an icon. Plain strokes of an icon are merged into a single path. */
export interface IconPath {
  d: string;
  /** Filled with the icon colour. */
  fill?: 1;
  /** No stroke (solid dots). */
  bare?: 1;
  /** Own stroke width. */
  w?: number;
  dash?: string;
}

type Group = (typeof ICON_GROUP)[IconName];
const loaded: Partial<Record<Group, Record<string, readonly IconPath[]>>> = {};
/** Three files, each read the first time one of its icons is drawn: the tabs and Home only need `core`. */
function group(g: Group): Record<string, readonly IconPath[]> {
  /* eslint-disable @typescript-eslint/no-require-imports -- loaded on first use */
  return (loaded[g] ??= (g === 'core' ? require('./core.gen') : g === 'draw' ? require('./draw.gen') : require('./more.gen')).ICONS);
  /* eslint-enable @typescript-eslint/no-require-imports */
}

export const ICON_NAMES = Object.keys(ICON_GROUP) as IconName[];
export const iconPaths = (name: IconName): readonly IconPath[] => group(ICON_GROUP[name])[name]!;
/** Tests only: groups read so far. */
export const loadedIconGroups = () => Object.keys(loaded);

/**
 * The app's own icon set (24 px grid, 2 px stroke, round caps). 24 default, 20 in buttons, 18 in chips. Decorative —
 * hidden from screen readers; the pressable around it carries the label.
 */
export const Icon = memo(function Icon({ name, size = 24, color, strokeWidth = 2 }: { name: IconName; size?: number; color: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" focusable={false}>
      <G fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        {/* Keyed by icon: a Path that loses its `fill` is painted black by react-native-svg (A002, API 37). */}
        {iconPaths(name).map((p, i) => (
          <Path key={`${name}${i}`} d={p.d} fill={p.fill ? color : 'none'} stroke={p.bare ? 'none' : color} strokeWidth={p.w ?? strokeWidth} strokeDasharray={p.dash} />
        ))}
      </G>
    </Svg>
  );
});
