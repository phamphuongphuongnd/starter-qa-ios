import { createContext, useCallback, useContext, useId, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

/**
 * B-49: fields side by side whose labels wrap to a different number of lines ("Qty" 1 line, "Item discount
 * (optional)" 2 lines) must still start their inputs at the same y. A field is a column [label, input, message], so
 * the row cannot align the inputs by itself. Each cell measures its label's natural height; the cells on the same
 * line (same y inside the row — wrapped cells are separate lines) give every label the tallest height. Nothing
 * depends on the text length or the font scale: it follows the real layout, so 130–200 % text works too.
 */
interface CellInfo {
  y: number;
  label: number;
}

interface RowApi {
  report: (id: string, info: Partial<CellInfo>) => void;
  minLabel: (id: string) => number;
}

const RowContext = createContext<RowApi | null>(null);

/** What a FieldShell inside a FieldCell reads: the label height to reserve and where to report its own. */
export interface CellApi {
  minLabel: number;
  setLabel: (height: number) => void;
}

const CellContext = createContext<CellApi | null>(null);

/** Pure for tests: the label height `id` should reserve = tallest label among the cells on its line. */
export function labelFloor(cells: Record<string, CellInfo>, id: string): number {
  const me = cells[id];
  if (!me) return 0;
  let max = 0;
  for (const c of Object.values(cells)) {
    if (Math.abs(c.y - me.y) < 1 && c.label > max) max = c.label;
  }
  return max;
}

export function FieldRow({ children, style, onLayout }: { children: ReactNode; style?: StyleProp<ViewStyle>; onLayout?: (e: LayoutChangeEvent) => void }) {
  const [cells, setCells] = useState<Record<string, CellInfo>>({});
  const report = useCallback((id: string, info: Partial<CellInfo>) => {
    setCells((prev) => {
      const old = prev[id] ?? { y: 0, label: 0 };
      const next = { ...old, ...info };
      if (next.y === old.y && next.label === old.label && prev[id]) return prev;
      return { ...prev, [id]: next };
    });
  }, []);
  const api = useMemo<RowApi>(() => ({ report, minLabel: (id) => labelFloor(cells, id) }), [report, cells]);
  return (
    <RowContext.Provider value={api}>
      <View style={[styles.row, style]} onLayout={onLayout}>
        {children}
      </View>
    </RowContext.Provider>
  );
}

/** One item of a FieldRow (carries the flex sizing in `style`); put the field (or a field + its extras) inside. */
export function FieldCell({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const id = useId();
  const row = useContext(RowContext);
  const report = row?.report;
  const cell = useMemo<CellApi>(
    () => ({ minLabel: row?.minLabel(id) ?? 0, setLabel: (label) => report?.(id, { label }) }),
    [row, id, report],
  );
  const onLayout = useCallback((e: LayoutChangeEvent) => report?.(id, { y: e.nativeEvent.layout.y }), [id, report]);
  return (
    <CellContext.Provider value={cell}>
      <View style={style} onLayout={onLayout}>
        {children}
      </View>
    </CellContext.Provider>
  );
}

/** For FieldShell: the cell it sits in (null outside a FieldRow → plain layout). */
export function useFieldCell(): CellApi | null {
  return useContext(CellContext);
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
