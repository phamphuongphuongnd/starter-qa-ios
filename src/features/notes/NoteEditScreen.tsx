/**
 * STARTER demo — new / edit note: the form pattern every app copies (pattern-registry "Form có ô bắt buộc", A001 B-176):
 * Save is never disabled; pressing it with something wrong shows every error under its field (red, icon + text), focuses
 * the first, buzzes and reads it out. A photo is copied into the app's files before the row is written (A003 "nhận file
 * vào app"). Leaving with changes asks first (useDiscardGuard). Replace the fields with the app's own.
 * "Remind me" (./NoteReminder.tsx) = the notifications block's demo: only when the block is on; the permission is asked when a
 * reminder is saved (never at app start), and a refusal still saves it and says how to turn notifications on.
 */
import * as ImagePicker from 'expo-image-picker';
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { appDeps, useNote, useToday } from '@/db/app';
import { deleteNote, saveNote, type PhotoChange } from '@/db/services/notes';
import { BODY_MAX, TITLE_MAX, latestAllowedDay, newNoteDraft, validateNote, type NoteDraft, type NoteField, type NoteFieldError } from '@/domain/notes';
import { cleanReminder, reminderDraftOf, validateReminder, type ReminderDraft, type ReminderField, type ReminderFieldError } from '@/domain/reminders';
import { t } from '@/i18n';
import { withLockSuspended } from '@/lock/outside';
import { ensureNotificationPermission, notificationsEnabled, openNotificationSettings, useOnTimePrompt } from '@/notifications';
import { Button, ConfirmDialog, DateField, EmptyState, showToast, TextField, Thumbnail, useDiscardGuard, useFormErrors } from '@/ui';
import { cleanMoneyTyping, editMoneyField } from '@/ui/numberInput';

import { PageScroll } from '../settings/page';
import { NoteReminder } from './NoteReminder';

const MESSAGE: Record<NoteFieldError['code'], (f: NoteField) => string> = {
  required: () => t('notes:edit.errors.required'),
  tooLong: (f) => t('notes:edit.errors.tooLong', { max: f === 'title' ? TITLE_MAX : BODY_MAX }),
  invalid: (f) => (f === 'date' ? t('notes:edit.errors.date') : t('notes:edit.errors.amount')),
  tooLarge: () => t('notes:edit.errors.tooLarge'),
  future: () => t('notes:edit.errors.future'),
};

const REMIND_MESSAGE: Record<ReminderField, Record<ReminderFieldError['code'], () => string>> = {
  remindDate: {
    required: () => t('notes:edit.errors.remindDateRequired'),
    invalid: () => t('notes:edit.errors.remindDate'),
    past: () => t('notes:edit.errors.remindDatePast'),
  },
  remindTime: {
    required: () => t('notes:edit.errors.remindTimeRequired'),
    invalid: () => t('notes:edit.errors.remindTime'),
    past: () => t('notes:edit.errors.remindTimePast'),
  },
};

type FormField = NoteField | ReminderField;

/** `id` null = new note. */
export function NoteEditScreen({ id }: { id: number | null }) {
  const row = useNote(id);
  // A link or a stale screen to a note that is gone: say so — never an empty form whose Save adds a new note.
  if (id != null && !row) {
    return (
      <View style={styles.flex}>
        <Stack.Screen options={{ title: t('notes:edit.editTitle') }} />
        <EmptyState icon="note" title={t('notes:edit.goneTitle')} body={t('notes:edit.goneBody')} style={styles.flex}>
          <Button label={t('common:actions.back')} onPress={() => router.back()} testID="gone-back" />
        </EmptyState>
      </View>
    );
  }
  return <NoteForm id={id} row={row} />;
}

function NoteForm({ id, row }: { id: number | null; row: ReturnType<typeof useNote> }) {
  const today = useToday();
  const initial: NoteDraft = row
    ? { title: row.title, body: row.body, amount: editMoneyField(row.amountCents), date: row.date }
    : newNoteDraft(today);
  const [draft, setDraft] = useState<NoteDraft>(initial);
  // Notifications block: off → no reminder UI, and Save leaves the stored reminder alone.
  const remindable = notificationsEnabled();
  const [initialReminder] = useState(() => reminderDraftOf(row?.remindAt, new Date()));
  const [reminder, setReminder] = useState<ReminderDraft>(initialReminder);
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' });
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  // From "Add photo" until the picked file is ready (a 48 MP photo takes seconds): the photo button shows it, Save waits
  // (B-02: Save in that time saved the note WITHOUT the photo, silently).
  const [picking, setPicking] = useState(false);
  /** STARTER B-18: two taps before a re-render both read `picking` false — the ref stops the second system picker. */
  const pickingNow = useRef(false);
  // Saved or deleted: leave once the screen has drawn without the unsaved-changes guard (B-NE-3: leaving in the same tap
  // still asked "Discard changes?" and Keep left a form whose Save made a new note). `once`: a second fast tap does nothing (B-NE-1).
  const [done, setDone] = useState(false);
  const once = useRef(false);
  const form = useFormErrors<FormField>();
  const dirty =
    !busy && !done && (JSON.stringify(draft) !== JSON.stringify(initial) || photo.kind !== 'keep' || JSON.stringify(reminder) !== JSON.stringify(initialReminder));
  const guard = useDiscardGuard(dirty);
  // Switch's exactAlarms only (medicine-style apps): "Get reminders on time?" before the first exact reminder.
  const onTime = useOnTimePrompt();
  useEffect(() => {
    if (done) router.back();
  }, [done]);

  const set = (field: NoteField, value: string) => {
    setDraft((d) => ({ ...d, [field]: value }));
    form.clear(field);
  };
  const setRemind = (patch: Partial<ReminderDraft>) => {
    setReminder((r) => ({ ...r, ...patch }));
    if (patch.date !== undefined || patch.on === false) form.clear('remindDate');
    if (patch.time !== undefined || patch.date !== undefined || patch.on === false) form.clear('remindTime');
  };
  const shownPhoto = photo.kind === 'new' ? photo.uri : photo.kind === 'remove' ? null : row?.photoPath ? appDeps.files.uri(row.photoPath) : null;

  const pickPhoto = async () => {
    if (pickingNow.current) return;
    pickingNow.current = true;
    setPicking(true);
    try {
      // The system picker: no permission asked (app.json expo-image-picker photosPermission false). quality 1 = the file as
      // it is: the app only copies it, a re-compress is slow on a big photo and loses quality (B-02).
      // App lock: the picker is not leaving the app (src/lock/outside.ts).
      const r = await withLockSuspended(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false })).catch(() => null);
      const asset = r && !r.canceled ? r.assets[0] : undefined;
      if (asset?.uri) setPhoto({ kind: 'new', uri: asset.uri, png: asset.mimeType === 'image/png' || /\.png$/i.test(asset.fileName ?? asset.uri) });
    } finally {
      pickingNow.current = false;
      setPicking(false);
    }
  };

  const save = async () => {
    if (once.current || picking) return;
    const found: Partial<Record<FormField, string>> = {};
    for (const e of validateNote(draft, latestAllowedDay(today, draft.date, row?.date))) found[e.field] ??= MESSAGE[e.code](e.field);
    const reminding = remindable && reminder.on;
    if (reminding) for (const e of validateReminder(reminder, new Date())) found[e.field] ??= REMIND_MESSAGE[e.field][e.code]();
    if (!form.check(found)) return;
    once.current = true;
    setBusy(true);
    try {
      // The prompt comes while the user is still on the form, right after asking for a reminder (iOS: the only time it shows).
      const permission = reminding ? await ensureNotificationPermission() : 'granted';
      if (reminding && permission === 'granted') await onTime.ask();
      const r = await saveNote(appDeps, id, draft, photo, remindable ? cleanReminder(reminder) : undefined);
      if (!r.ok) {
        once.current = false;
        setBusy(false);
        form.check(Object.fromEntries(r.errors.map((e) => [e.field, MESSAGE[e.code](e.field)])));
        return;
      }
      if (permission !== 'granted') {
        showToast({ message: t('notes:edit.remindOff'), tone: 'info', action: { label: t('notes:edit.remindSettings'), onPress: openNotificationSettings } });
      }
      setDone(true);
    } catch {
      once.current = false;
      setBusy(false);
      showToast({ message: t('notes:edit.saveFailed'), tone: 'error' });
    }
  };

  const remove = () => {
    setAsking(false);
    if (id == null || once.current) return;
    once.current = true;
    try {
      setBusy(true);
      deleteNote(appDeps, id);
      setDone(true);
    } catch {
      once.current = false;
      setBusy(false);
      showToast({ message: t('notes:edit.deleteFailed'), tone: 'error' });
    }
  };

  return (
    <View style={styles.flex}>
      <Stack.Screen options={{ title: id == null ? t('notes:edit.newTitle') : t('notes:edit.editTitle') }} />
      <PageScroll form testID="note-form" style={styles.gap}>
        <TextField
          label={t('notes:edit.title')}
          ref={form.ref('title')}
          value={draft.title}
          onChangeText={(v) => set('title', v)}
          error={form.errors.title}
          maxLength={TITLE_MAX * 2 + 20} // room for a paste over the limit, and for emoji (2 units each to Android)
          limit={TITLE_MAX}
          showCount={TITLE_MAX - 10}
          returnKeyType="next"
          testID="field-title"
        />
        <TextField
          label={t('notes:edit.amount')}
          help={t('notes:edit.amountHelp')}
          ref={form.ref('amount')}
          value={draft.amount}
          onChangeText={(v) => set('amount', cleanMoneyTyping(v))}
          error={form.errors.amount}
          keyboardType="decimal-pad"
          testID="field-amount"
        />
        {/* The picker offers nothing after today; a later day saved before the clock went back stays as it is (B-NE-2). */}
        <DateField label={t('notes:edit.date')} ref={form.ref('date')} value={draft.date} max={today} onChange={(v) => set('date', v)} error={form.errors.date} testID="field-date" />
        <TextField
          label={t('notes:edit.body')}
          ref={form.ref('body')}
          value={draft.body}
          onChangeText={(v) => set('body', v)}
          error={form.errors.body}
          multiline
          maxLength={BODY_MAX * 2 + 200}
          limit={BODY_MAX}
          showCount={BODY_MAX - 200}
          testID="field-body"
        />

        {shownPhoto ? (
          <View style={styles.photo}>
            <Thumbnail id={shownPhoto} source={{ uri: shownPhoto }} priority="high" />
          </View>
        ) : null}
        <View style={styles.row}>
          <Button label={shownPhoto ? t('notes:edit.changePhoto') : t('notes:edit.addPhoto')} icon="image" variant="secondary" loading={picking} onPress={() => void pickPhoto()} testID="pick-photo" />
          {shownPhoto ? <Button label={t('notes:edit.removePhoto')} variant="text" onPress={() => setPhoto({ kind: 'remove' })} testID="remove-photo" /> : null}
        </View>

        {remindable ? (
          <NoteReminder
            value={reminder}
            onChange={setRemind}
            today={today}
            errors={form.errors}
            dateRef={form.ref('remindDate')}
            timeRef={form.ref('remindTime')}
          />
        ) : null}

        <Button label={t('common:actions.save')} onPress={() => void save()} loading={busy || picking} testID="save" />
        {id != null ? <Button label={t('notes:edit.delete')} variant="danger" onPress={() => setAsking(true)} testID="delete" /> : null}
      </PageScroll>
      <ConfirmDialog
        visible={asking}
        title={t('notes:edit.deleteTitle')}
        body={t('notes:edit.deleteBody')}
        confirmLabel={t('common:actions.delete')}
        destructive
        onCancel={() => setAsking(false)}
        onConfirm={remove}
      />
      {guard}
      {onTime.dialog}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 16, paddingTop: 16 },
  photo: { height: 180, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
