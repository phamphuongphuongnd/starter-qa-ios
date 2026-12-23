/**
 * STARTER demo — Home tab: the notes, newest first, "+ New note". Shows the kit's list rows, empty state and the
 * scroll-to-top on a second tab tap. A long list is a FlashList: only the rows on screen are drawn (B-05: a ScrollView of
 * 500 notes built 6,400 views — cold start 4.4 s, 37 % janky frames, 460 MB). Replace with the app's own home.
 */
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { NoteRow } from '@/db';
import { appDeps, useNotes } from '@/db/app';
import { thumbPathFor } from '@/db/services/paths';
import { t } from '@/i18n';
import { dayLabel } from '@/i18n/dates';
import { push } from '@/navigation/push';
import { useTopOnTabPress } from '@/navigation/useTopOnTabPress';
import { routes } from '@/routes';
import { firstContentShown } from '@/theme';
import { Button, EmptyState, ListRow, TabHeader, Thumbnail } from '@/ui';
import { formatMoneyField } from '@/ui/numberInput';

export function HomeScreen() {
  const notes = useNotes();
  const insets = useSafeAreaInsets();
  const list = useRef<FlashListRef<NoteRow>>(null);
  useTopOnTabPress(() => list.current?.scrollToOffset({ offset: 0, animated: true }));
  const add = () => push(routes.newNote());
  return (
    <View style={styles.flex} onLayout={firstContentShown}>
      <TabHeader title={t('notes:home.title')} right={<Button label={t('notes:home.new')} icon="plus" size="sm" onPress={add} testID="new-note" />} />
      {notes.length === 0 ? (
        <EmptyState title={t('notes:home.emptyTitle')} body={t('notes:home.emptyBody')} icon="note" style={styles.flex}>
          <Button label={t('notes:home.new')} icon="plus" onPress={add} testID="empty-new-note" />
        </EmptyState>
      ) : (
        <FlashList
          ref={list}
          testID="notes"
          data={notes}
          keyExtractor={keyOf}
          renderItem={renderNote}
          contentContainerStyle={{ paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingTop: 8, paddingBottom: 24 }}
          maintainVisibleContentPosition={{ disabled: true }}
        />
      )}
    </View>
  );
}

const keyOf = (n: NoteRow) => String(n.id);
const renderNote = ({ item }: { item: NoteRow }) => <NoteItem note={item} />;

function NoteItem({ note: n }: { note: NoteRow }) {
  const money = n.amountCents != null ? '$' + formatMoneyField(n.amountCents) : null;
  return (
    <ListRow
      title={n.title}
      subtitle={[dayLabel(n.date), money].filter(Boolean).join(' · ')}
      leading={
        n.photoPath ? (
          <View style={styles.thumb}>
            <Thumbnail id={n.photoPath} source={{ uri: appDeps.files.uri(thumbPathFor(n.photoPath)) }} />
          </View>
        ) : undefined
      }
      icon={n.photoPath ? undefined : 'note'}
      chevron
      onPress={() => push(routes.note(n.id))}
      testID={`note-${n.id}`}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  thumb: { width: 44, height: 44, borderRadius: 8, overflow: 'hidden' },
});
