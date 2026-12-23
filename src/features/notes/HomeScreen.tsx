/**
 * STARTER demo — Home tab: the notes, newest first, "+ New note". Shows the kit's list rows, empty state and the
 * scroll-to-top on a second tab tap. Replace with the app's own home.
 */
import { useRef, type ComponentRef } from 'react';
import { StyleSheet, View, type ScrollView } from 'react-native';

import { appDeps, useNotes } from '@/db/app';
import { thumbPathFor } from '@/db/services/paths';
import { t } from '@/i18n';
import { dayLabel } from '@/i18n/dates';
import { push } from '@/navigation/push';
import { useTopOnTabPress } from '@/navigation/useTopOnTabPress';
import { routes } from '@/routes';
import { firstContentShown } from '@/theme';
import { Button, EmptyState, ListGroup, ListRow, TabHeader, Thumbnail } from '@/ui';
import { formatMoneyField } from '@/ui/numberInput';

import { PageScroll } from '../settings/page';

export function HomeScreen() {
  const notes = useNotes();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  useTopOnTabPress(() => page.current?.scrollTo({ y: 0, animated: true }));
  const add = () => push(routes.newNote());
  return (
    <View style={styles.flex} onLayout={firstContentShown}>
      <TabHeader title={t('notes:home.title')} right={<Button label={t('notes:home.new')} icon="plus" size="sm" onPress={add} testID="new-note" />} />
      {notes.length === 0 ? (
        <EmptyState title={t('notes:home.emptyTitle')} body={t('notes:home.emptyBody')} icon="note" style={styles.flex}>
          <Button label={t('notes:home.new')} icon="plus" onPress={add} testID="empty-new-note" />
        </EmptyState>
      ) : (
        <PageScroll ref={page} tab testID="notes">
          <ListGroup>
            {notes.map((n) => (
              <ListRow
                key={n.id}
                title={n.title}
                subtitle={[dayLabel(n.date), n.amountCents != null ? `$${formatMoneyField(n.amountCents)}` : null].filter(Boolean).join(' · ')}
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
            ))}
          </ListGroup>
        </PageScroll>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  thumb: { width: 44, height: 44, borderRadius: 8, overflow: 'hidden' },
});
