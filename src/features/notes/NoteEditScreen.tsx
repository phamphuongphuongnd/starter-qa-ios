/**
 * STARTER demo — new / edit note: the form pattern every app copies (pattern-registry "Form có ô bắt buộc", A001 B-176):
 * Save is never disabled; pressing it with something wrong shows every error under its field (red, icon + text), focuses
 * the first, buzzes and reads it out. A photo is copied into the app's files before the row is written (A003 "nhận file
 * vào app"). Leaving with changes asks first (useDiscardGuard). Replace the fields with the app's own.
 */
import * as ImagePicker from 'expo-image-picker';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { appDeps, useNote, useToday } from '@/db/app';
import { deleteNote, saveNote, type PhotoChange } from '@/db/services/notes';
import { BODY_MAX, TITLE_MAX, newNoteDraft, validateNote, type NoteDraft, type NoteField, type NoteFieldError } from '@/domain/notes';
import { t } from '@/i18n';
import { Button, ConfirmDialog, showToast, TextField, Thumbnail, useDiscardGuard, useFormErrors } from '@/ui';
import { cleanMoneyTyping, editMoneyField } from '@/ui/numberInput';

import { PageScroll } from '../settings/page';

const MESSAGE: Record<NoteFieldError['code'], (f: NoteField) => string> = {
  required: () => t('notes:edit.errors.required'),
  tooLong: (f) => t('notes:edit.errors.tooLong', { max: f === 'title' ? TITLE_MAX : BODY_MAX }),
  invalid: (f) => (f === 'date' ? t('notes:edit.errors.date') : t('notes:edit.errors.amount')),
  tooLarge: () => t('notes:edit.errors.tooLarge'),
  future: () => t('notes:edit.errors.future'),
};

/** `id` null = new note. */
export function NoteEditScreen({ id }: { id: number | null }) {
  const today = useToday();
  const row = useNote(id);
  const initial: NoteDraft = row
    ? { title: row.title, body: row.body, amount: editMoneyField(row.amountCents), date: row.date }
    : newNoteDraft(today);
  const [draft, setDraft] = useState<NoteDraft>(initial);
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' });
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const form = useFormErrors<NoteField>();
  const dirty = !busy && (JSON.stringify(draft) !== JSON.stringify(initial) || photo.kind !== 'keep');
  const guard = useDiscardGuard(dirty);

  const set = (field: NoteField, value: string) => {
    setDraft((d) => ({ ...d, [field]: value }));
    form.clear(field);
  };
  const shownPhoto = photo.kind === 'new' ? photo.uri : photo.kind === 'remove' ? null : row?.photoPath ? appDeps.files.uri(row.photoPath) : null;

  const pickPhoto = async () => {
    // The system picker: no permission asked (app.json expo-image-picker photosPermission false).
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, exif: false }).catch(() => null);
    const uri = r && !r.canceled ? r.assets[0]?.uri : null;
    if (uri) setPhoto({ kind: 'new', uri });
  };

  const save = async () => {
    const found: Partial<Record<NoteField, string>> = {};
    for (const e of validateNote(draft, today)) found[e.field] ??= MESSAGE[e.code](e.field);
    if (!form.check(found)) return;
    setBusy(true);
    try {
      const r = await saveNote(appDeps, id, draft, photo);
      if (!r.ok) {
        setBusy(false);
        form.check(Object.fromEntries(r.errors.map((e) => [e.field, MESSAGE[e.code](e.field)])));
        return;
      }
      router.back();
    } catch {
      setBusy(false);
      showToast({ message: t('notes:edit.saveFailed'), tone: 'error' });
    }
  };

  const remove = () => {
    setAsking(false);
    if (id == null) return;
    try {
      setBusy(true);
      deleteNote(appDeps, id);
      router.back();
    } catch {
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
          maxLength={TITLE_MAX + 20}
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
        <TextField
          label={t('notes:edit.date')}
          help={t('notes:edit.dateHelp')}
          ref={form.ref('date')}
          value={draft.date}
          onChangeText={(v) => set('date', v.trim())}
          error={form.errors.date}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          testID="field-date"
        />
        <TextField
          label={t('notes:edit.body')}
          ref={form.ref('body')}
          value={draft.body}
          onChangeText={(v) => set('body', v)}
          error={form.errors.body}
          multiline
          maxLength={BODY_MAX + 200}
          showCount={BODY_MAX - 200}
          testID="field-body"
        />

        {shownPhoto ? (
          <View style={styles.photo}>
            <Thumbnail id={shownPhoto} source={{ uri: shownPhoto }} priority="high" />
          </View>
        ) : null}
        <View style={styles.row}>
          <Button label={shownPhoto ? t('notes:edit.changePhoto') : t('notes:edit.addPhoto')} icon="image" variant="secondary" onPress={() => void pickPhoto()} testID="pick-photo" />
          {shownPhoto ? <Button label={t('notes:edit.removePhoto')} variant="text" onPress={() => setPhoto({ kind: 'remove' })} testID="remove-photo" /> : null}
        </View>

        <Button label={t('common:actions.save')} onPress={() => void save()} loading={busy} testID="save" />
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
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 16, paddingTop: 16 },
  photo: { height: 180, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
