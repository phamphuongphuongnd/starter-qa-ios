import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Txt, type TxtProps } from './Txt';

/**
 * Android draws some labels wider than it measured them (Samsung "bold text" 300 on the emulator, any text size): the
 * label is measured as ONE line, its view is exactly that wide and one line high, then it wraps to two lines and only
 * the first shows — "Start row" → "Start", "Add photo" → "Add" (A001 B-80 / B-81 / B-85; family of A006 B-153).
 *
 * Reacting to the wrap (`onTextLayout`) does not work: the lines Android reports come from the measure pass (one line),
 * and a JS text scale that is stale after a size change at run time switched the reaction off (B-85). So the room is
 * made up front, always, from numbers that do not depend on what Android reports: `SlackText` measures itself with an
 * invisible copy that has `slackPad()` of extra width, and draws the visible copy over that box. Both copies wrap at the
 * same width, so a label that really needs two lines still gets the height of both; and the box only SHRINKS when the
 * room is short (never a floor like the minWidth of the first try, which spilled "Reset baseline" over the button, B-08).
 */

/** Extra width (dp) for a label: ~12 % of its estimated width (≈ 0.5 em a letter), at the drawn text size. */
export function slackPad(label: string, fontSize: number, fontScale: number): number {
  return Math.ceil(label.length * fontSize * Math.max(1, Math.min(fontScale, 2)) * 0.12);
}

/**
 * A label with room to grow. `pad` (from slackPad) is shared with the caller so it can pull the neighbour (an icon)
 * `pad / 2` closer and keep the look of the label unchanged. Not for text in a box that is wider than the text anyway.
 */
export function SlackText({
  pad,
  grow,
  style,
  children,
  ...rest
}: Omit<TxtProps, 'children'> & { pad: number; grow?: boolean; children: string }) {
  const side = pad / 2;
  return (
    <View style={grow ? styles.boxGrow : styles.box}>
      <Txt
        {...rest}
        onTextLayout={undefined}
        testID={undefined}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[style, { opacity: 0, paddingHorizontal: side }]}
      >
        {children}
      </Txt>
      {/* The visible copy gets the WHOLE box (the slack included), centred: with the same padding as the measuring copy its
          room was exactly the measured width, and a tablet at density 2.0 rounds that down → "Add photo" drew "Add"
          (STARTER B-14). Centred in the box it sits where the padded copy would, so the look does not change. Centred up and
          down too: when the slack makes the measuring copy wrap and the visible one does not, the box is a line taller and
          the label stuck to its top with the empty line below (A005-B127, "Review and restore" at 200 % on 320 dp). */}
      <View style={[StyleSheet.absoluteFill, styles.middle]}>
        <Txt {...rest} style={[style, styles.visible]}>
          {children}
        </Txt>
      </View>
    </View>
  );
}

/** `pad` of a label for the current window text scale. */
export function useSlackPad(label: string, fontSize: number): number {
  return slackPad(label, fontSize, useWindowDimensions().fontScale);
}

const styles = StyleSheet.create({
  visible: { paddingHorizontal: 0, textAlign: 'center', width: '100%' },
  middle: { justifyContent: 'center' },
  box: { flexShrink: 1, minWidth: 0 },
  // A label that wraps on purpose (explicit line break): the box takes the whole button, so glyphs drawn wider than measured still fit (B-170).
  boxGrow: { flexShrink: 1, flexGrow: 1, minWidth: 0 },
});
