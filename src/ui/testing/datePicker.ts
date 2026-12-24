/**
 * Test double of `@react-native-community/datetimepicker` (jest.setup.js mocks it for every test): the iOS picker is a plain
 * View that keeps its props (call `props.onChange` to turn the wheel); the Android dialog is recorded and waits for
 * `answerDialog`.
 */
import { createElement } from 'react';
import { View } from 'react-native';

export interface DialogCall {
  value: Date;
  mode: 'date' | 'time';
  minimumDate?: Date;
  maximumDate?: Date;
  is24Hour?: boolean;
  onChange: (event: { type: 'set' | 'dismissed' }, date?: Date) => void;
}

/** Every Android dialog opened / dismissed since the last `resetDialogs()`. */
export const dialogs = { opened: [] as DialogCall[], dismissed: [] as string[] };

export function resetDialogs() {
  dialogs.opened.length = 0;
  dialogs.dismissed.length = 0;
}

/** The person answers the last dialog: a date (OK) or null (Cancel / Back / outside). */
export function answerDialog(date: Date | null) {
  const call = dialogs.opened.at(-1);
  if (!call) throw new Error('no picker dialog is open');
  if (date) call.onChange({ type: 'set' }, date);
  else call.onChange({ type: 'dismissed' });
}

export function datePickerMock() {
  const Picker = (props: Record<string, unknown>) => createElement(View, props);
  return {
    __esModule: true,
    default: Picker,
    DateTimePickerAndroid: {
      open: (call: DialogCall) => void dialogs.opened.push(call),
      dismiss: async (mode: string) => {
        dialogs.dismissed.push(mode);
        return true;
      },
    },
  };
}
