/**
 * "Done" bar over the iPhone number keypads (src/ui/doneBar.tsx, A010 iOS-07): every branch, iPhone / iPad / Android
 * (`mockIos` / `mockPad` switch the flags). Checks what the person gets: a bar on each number field of its own, none on a
 * text keyboard, Android or an iPad, and "Done" closing the keyboard, spoken as a button with a hint, light and dark.
 */
import { act, type ReactElement } from 'react';
import { Keyboard, StyleSheet } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { palettes, ThemeProvider } from '@/theme';

import { needsDoneBar, TextField } from '..';

let mockIos = true;
let mockPad = false;
jest.mock('../platform', () => ({
  get IS_IOS() {
    return mockIos;
  },
  get IS_ANDROID() {
    return !mockIos;
  },
  get IS_PAD() {
    return mockPad;
  },
}));

let root: Root;
let dismiss: jest.SpyInstance;
beforeEach(() => {
  mockIos = true;
  mockPad = false;
  dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

async function show(el: ReactElement, mode: 'light' | 'dark' = 'light') {
  await act(async () => root.render(<ThemeProvider mode={mode}>{el}</ThemeProvider>));
}
function one(from: Pick<TestInstance, 'queryAll'>, pred: (n: TestInstance) => boolean): TestInstance {
  const [n] = from.queryAll(pred);
  if (!n) throw new Error('not found');
  return n;
}
const input = (testID: string) => one(root.container, (n) => n.props.testID === testID && typeof n.type === 'string' && n.props.onChangeText !== undefined);
/** The native accessory views (one per number field). */
const accessories = () => root.container.queryAll((n) => n.type === 'RCTInputAccessoryView');
const bars = () => root.container.queryAll((n) => n.props.testID === 'keyboard-done-bar' && typeof n.type === 'string');
const doneButton = (): TestInstance => one(root.container, (n) => n.props.testID === 'keyboard-done' && n.props.accessibilityRole === 'button');
const noop = () => {};

describe('needsDoneBar', () => {
  it.each(['decimal-pad', 'number-pad', 'numeric', 'phone-pad', 'ascii-capable-number-pad'] as const)('iPhone %s has no Return key: needs it', (kb) => {
    expect(needsDoneBar(kb, true, false)).toBe(true);
  });
  it('text keyboards have a Return key', () => {
    expect(needsDoneBar('default', true, false)).toBe(false);
    expect(needsDoneBar(undefined, true, false)).toBe(false);
    expect(needsDoneBar('email-address', true, false)).toBe(false);
    expect(needsDoneBar('numbers-and-punctuation', true, false)).toBe(false);
  });
  it('Android keypads have their own key; an iPad keypad has a hide key', () => {
    expect(needsDoneBar('decimal-pad', false, false)).toBe(false);
    expect(needsDoneBar('decimal-pad', true, true)).toBe(false);
  });
  it('reads the platform flags when not told', () => {
    expect(needsDoneBar('number-pad')).toBe(true);
    mockPad = true;
    expect(needsDoneBar('number-pad')).toBe(false);
    mockPad = false;
    mockIos = false;
    expect(needsDoneBar('number-pad')).toBe(false);
  });
});

describe('TextField on an iPhone', () => {
  it('a number field gets its own bar, tied to it by id; "Done" closes the keyboard', async () => {
    await show(
      <>
        <TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />
        <TextField label="Quantity" keyboardType="number-pad" value="" onChangeText={noop} testID="qty" />
        <TextField label="Title" value="" onChangeText={noop} testID="title" />
      </>,
    );
    const ids = [input('amount').props.inputAccessoryViewID, input('qty').props.inputAccessoryViewID];
    expect(ids[0]).toEqual(expect.stringMatching(/^done-bar/));
    expect(ids[1]).toEqual(expect.stringMatching(/^done-bar/));
    // One id per field: a shared one attaches the bar to the first number field of the form only.
    expect(ids[0]).not.toBe(ids[1]);
    expect(accessories().map((a) => a.props.nativeID)).toEqual(ids);
    // The text field keeps its Return key and gets nothing.
    expect(input('title').props.inputAccessoryViewID).toBeUndefined();
    expect(bars()).toHaveLength(2);

    const done = root.container.queryAll((n) => n.props.testID === 'keyboard-done' && n.props.accessibilityRole === 'button')[0]!;
    expect(one(done, (n) => n.type === 'Text').props.children).toBe('Done');
    expect(done.props.accessibilityHint).toBe('Closes the keyboard');
    await act(async () => done.props.onClick());
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('a field that brings its own accessory id keeps it when it needs no bar', async () => {
    await show(<TextField label="Title" value="" onChangeText={noop} inputAccessoryViewID="mine" testID="title" />);
    expect(input('title').props.inputAccessoryViewID).toBe('mine');
    expect(accessories()).toHaveLength(0);
  });

  it('the accessory\'s own view in the field row never shows: opacity 0, no colour of its own (B-DB-01)', async () => {
    await show(<TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />);
    const own = accessories()[0]!;
    // A new native view is un-hidden by its first layout: as wide as the screen, over the input, grey on Edit note.
    expect(StyleSheet.flatten(own.props.style)).toMatchObject({ opacity: 0, position: 'absolute' });
    expect(own.props.backgroundColor).toBeUndefined();
    // The bar itself (mounted in the keyboard) keeps its colour.
    expect(StyleSheet.flatten(bars()[0]!.props.style).backgroundColor).toBe(palettes.light.surfaceSunken);
  });

  it('follows the theme: light and dark', async () => {
    await show(<TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />);
    expect(StyleSheet.flatten(bars()[0]!.props.style)).toMatchObject({ backgroundColor: palettes.light.surfaceSunken, borderTopColor: palettes.light.line });
    await show(<TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />, 'dark');
    expect(StyleSheet.flatten(bars()[0]!.props.style)).toMatchObject({ backgroundColor: palettes.dark.surfaceSunken, borderTopColor: palettes.dark.line });
  });

  it('"Done" grows with the text up to 200 %', async () => {
    await show(<TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />);
    const label = one(doneButton(), (n) => n.type === 'Text');
    expect(label.props.maxFontSizeMultiplier).toBe(2);
  });
});

it('Android: no bar, no accessory id (the keypad has its own Done key)', async () => {
  mockIos = false;
  await show(<TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />);
  expect(input('amount').props.inputAccessoryViewID).toBeUndefined();
  expect(bars()).toHaveLength(0);
});

it('iPad: no bar (a hide-keyboard key; a floating or hardware keyboard would leave the bar alone at the bottom)', async () => {
  mockPad = true;
  await show(<TextField label="Amount" keyboardType="decimal-pad" value="" onChangeText={noop} testID="amount" />);
  expect(input('amount').props.inputAccessoryViewID).toBeUndefined();
  expect(bars()).toHaveLength(0);
});
