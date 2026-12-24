/**
 * The Android date / time picker (src/ui/DateField.tsx) is a system dialog that takes its colour from the app theme's
 * `colorAccent`. Expo's template sets none, so the dialog came up in the platform teal, off-brand (A009 B-59g). This adds
 * a `dialogAccent` colour (light + values-night) and points AppTheme's colorAccent at it. Its own colour, not colorPrimary:
 * nothing else of the template changes.
 *
 * The colours are the design system's: white text sits on them (dialog header, chosen day, clock hand) and they are the
 * OK / Cancel text, so each must read with white AND on the dialog's ground (plugins/__tests__/withDialogAccent.test.js
 * checks them against src/theme/tokens.gen.ts — a new theme fails there until these follow).
 * The dialog's own words (month names, OK / Cancel) follow the phone's language (fact native-picker-language-skipped).
 */
const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins');

/** light = palettes.light.primaryInk; dark = palettes.dark.primary (src/theme/tokens.gen.ts). */
const ACCENT = { light: '#C2185F', dark: '#FF4F9A' };
const NAME = 'dialogAccent';

const setColor = (xml, value) => AndroidConfig.Colors.assignColorValue(xml, { name: NAME, value });

/** AppTheme gets `colorAccent` → @color/dialogAccent (idempotent). */
function accentStyles(styles) {
  const app = (styles.resources.style ?? []).find((s) => s.$.name === 'AppTheme');
  if (!app) throw new Error('withDialogAccent: AppTheme not found in styles.xml');
  app.item = (app.item ?? []).filter((i) => i.$.name !== 'colorAccent');
  app.item.push({ $: { name: 'colorAccent' }, _: `@color/${NAME}` });
  return styles;
}

module.exports = (config) => {
  config = withAndroidColors(config, (c) => {
    c.modResults = setColor(c.modResults, ACCENT.light);
    return c;
  });
  config = withAndroidColorsNight(config, (c) => {
    c.modResults = setColor(c.modResults, ACCENT.dark);
    return c;
  });
  return withAndroidStyles(config, (c) => {
    c.modResults = accentStyles(c.modResults);
    return c;
  });
};
module.exports.accentStyles = accentStyles;
module.exports.ACCENT = ACCENT;
