/* The system date / time picker's colour (A009 B-59g): AppTheme's colorAccent → @color/dialogAccent, once; the colours are the design system's. */
const withDialogAccent = require('../withDialogAccent');

const { accentStyles, ACCENT } = withDialogAccent;
const { palettes } = require('../../src/theme/tokens.gen');
const { contrastRatio } = require('../../src/theme/contrast');

const styles = () => ({ resources: { style: [{ $: { name: 'AppTheme' }, item: [{ $: { name: 'colorPrimary' }, _: '@color/colorPrimary' }] }] } });

describe('withDialogAccent', () => {
  it('adds colorAccent to AppTheme once, leaves colorPrimary alone', () => {
    const twice = accentStyles(accentStyles(styles()));
    expect(twice.resources.style[0].item).toEqual([
      { $: { name: 'colorPrimary' }, _: '@color/colorPrimary' },
      { $: { name: 'colorAccent' }, _: '@color/dialogAccent' },
    ]);
  });

  it('a theme with no items yet, and a template without AppTheme (fails the build instead of a teal picker)', () => {
    expect(accentStyles({ resources: { style: [{ $: { name: 'AppTheme' } }] } }).resources.style[0].item).toHaveLength(1);
    expect(() => accentStyles({ resources: { style: [] } })).toThrow('AppTheme');
    expect(() => accentStyles({ resources: {} })).toThrow('AppTheme');
  });

  it('the colours are the theme tokens; white text reads on them (≥ 3:1, large text / UI) — re-theme an app → change ACCENT', () => {
    expect(ACCENT).toEqual({ light: palettes.light.primaryInk, dark: palettes.dark.primary });
    expect(contrastRatio('#FFFFFF', ACCENT.light)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#FFFFFF', ACCENT.dark)).toBeGreaterThanOrEqual(3);
  });

  it('writes the light colour, the night colour and the theme item through the config mods', async () => {
    const config = withDialogAccent({ name: 'x', slug: 'x' });
    const mods = config.mods.android;
    const run = (mod, modResults) => mod({ modResults, modRequest: { platform: 'android' } });
    const colors = await run(mods.colors, { resources: {} });
    const night = await run(mods.colorsNight, { resources: {} });
    const theme = await run(mods.styles, styles());
    expect(colors.modResults.resources.color).toEqual([{ $: { name: 'dialogAccent' }, _: ACCENT.light }]);
    expect(night.modResults.resources.color).toEqual([{ $: { name: 'dialogAccent' }, _: ACCENT.dark }]);
    expect(theme.modResults.resources.style[0].item.at(-1)).toEqual({ $: { name: 'colorAccent' }, _: '@color/dialogAccent' });
  });
});
