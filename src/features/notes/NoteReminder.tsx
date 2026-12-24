/**
 * STARTER demo — "Remind me" on the note form (the notifications block's demo, src/notifications). A switch row, and when it is
 * on a day + time picked with the kit's DateField / TimeField (side by side while both fit). The form owns the values and the
 * errors (useFormErrors: `remindDate`, `remindTime` come after the note's own fields). Rendered only when the block is on.
 */
import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ReminderDraft } from '@/domain/reminders';
import { t } from '@/i18n';
import { DateField, FieldCell, FieldRow, ListGroup, ListRow, TimeField, type FieldFocus } from '@/ui';

export function NoteReminder({
  value,
  onChange,
  today,
  errors,
  dateRef,
  timeRef,
}: {
  value: ReminderDraft;
  onChange: (patch: Partial<ReminderDraft>) => void;
  /** The picker offers no day before it. */
  today: string;
  errors: { remindDate?: string | null; remindTime?: string | null };
  dateRef?: Ref<FieldFocus>;
  timeRef?: Ref<FieldFocus>;
}) {
  return (
    <View style={styles.gap}>
      <ListGroup>
        <ListRow title={t('notes:edit.remind')} switchValue={value.on} onSwitch={(on) => onChange({ on })} testID="remind-switch" />
      </ListGroup>
      {value.on ? (
        <FieldRow>
          <FieldCell style={styles.cell}>
            <DateField label={t('notes:edit.remindDate')} ref={dateRef} value={value.date} min={today} onChange={(date) => onChange({ date })} error={errors.remindDate} testID="field-remind-date" />
          </FieldCell>
          <FieldCell style={styles.cell}>
            <TimeField label={t('notes:edit.remindTime')} ref={timeRef} value={value.time} onChange={(time) => onChange({ time })} error={errors.remindTime} testID="field-remind-time" />
          </FieldCell>
        </FieldRow>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 8 },
  // Side by side while both fit (≥ 150 dp each); wraps to two lines at large text / 320 dp.
  cell: { flexGrow: 1, flexBasis: 150, minWidth: 0 },
});
