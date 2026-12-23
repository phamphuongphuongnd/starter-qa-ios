/**
 * STARTER demo — Home tab: the notes, newest first, "+ New note". Shows the kit's list rows, empty state and the
 * scroll-to-top on a second tab tap. A long list is a FlashList: only the rows on screen are drawn (B-05: a ScrollView of
 * 500 notes built 6,400 views — cold start 4.4 s, 37 % janky frames, 460 MB). Replace with the app's own home.
 */
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { NoteRow } from '@/db';
import { appDeps, useNotes, useSettings } from '@/db/app';
import { markTipSeen } from '@/db/services/appSettings';
import { thumbPathFor } from '@/db/services/paths';
import { t } from '@/i18n';
import { dayLabel } from '@/i18n/dates';
import { push } from '@/navigation/push';
import { useTopOnTabPress } from '@/navigation/useTopOnTabPress';
import { routes } from '@/routes';
import { firstContentShown, useRelayoutEpoch, useTheme } from '@/theme';
import { Button, EmptyState, Icon, ListRow, Note, TabHeader, Thumbnail } from '@/ui';
import { formatMoneyField } from '@/ui/numberInput';

import { COLUMN } from '../settings/page';

export function HomeScreen() {
  const notes = useNotes();
  const insets = useSafeAreaInsets();
  // The text size changed while the app is open (STARTER BB-93): the app root lays every screen out again
  // (theme/fontScaleRelayout.ts), but FlashList places its rows from the heights it measured, so it starts over on each
  // relayout. Keyed on the relayout, not on fontScale: the JS value can arrive before the native text size.
  const relayout = useRelayoutEpoch();
  const list = useRef<FlashListRef<NoteRow>>(null);
  useTopOnTabPress(() => list.current?.scrollToOffset({ offset: 0, animated: true }));
  const add = () => push(routes.newNote());
  const count = notes.length;
  // The kit's one-time tip (settings seenTips; "Show tips again" in Settings brings it back — STARTER BB-41: the
  // setting had no tip to show). An app keeps the pattern: one TipId per tip, shown until "Got it".
  const tipShown = !useSettings().seenTips.includes('home.intro');
  // One card like ListGroup's (B-10): the cells draw its background, rounded ends and hairlines.
  const renderNote = useCallback(
    ({ item, index }: { item: NoteRow; index: number }) => <NoteItem note={item} first={index === 0} last={index === count - 1} />,
    [count],
  );
  // In the list it scrolls with the notes (at 200 % text it took a fifth of the screen when it stayed put).
  const tip = tipShown ? (
    <Note
      title={t('notes:home.tipTitle')}
      icon="info"
      style={styles.tip}
      action={<Button label={t('notes:home.tipOk')} variant="text" size="sm" onPress={() => markTipSeen(appDeps, 'home.intro')} testID="tip-ok" />}
    >
      {t('notes:home.tipBody')}
    </Note>
  ) : null;
  return (
    <View style={styles.flex} onLayout={firstContentShown}>
      <TabHeader title={t('notes:home.title')} right={<Button label={t('notes:home.new')} icon="plus" size="sm" onPress={add} testID="new-note" />} />
      {/* One centred column like every other page: on a tablet the list does not run 1,500 dp wide (STARTER B-16). */}
      <View style={styles.column}>
        {notes.length === 0 ? (
          // Scrolls: at the largest text size the tip + empty state are taller than the screen, and "New note" sat half under
          // the tab bar (STARTER B-19, iOS look lane).
          <ScrollView testID="home-empty" contentContainerStyle={styles.grow}>
            {tip ? <View style={{ paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingTop: 8 }}>{tip}</View> : null}
            <EmptyState title={t('notes:home.emptyTitle')} body={t('notes:home.emptyBody')} icon="note" style={styles.flex}>
              <Button label={t('notes:home.new')} icon="plus" onPress={add} testID="empty-new-note" />
            </EmptyState>
          </ScrollView>
        ) : (
          <FlashList
            key={relayout}
            ref={list}
            testID="notes"
            data={notes}
            keyExtractor={keyOf}
            renderItem={renderNote}
            ListHeaderComponent={tip}
            extraData={count}
            contentContainerStyle={{
              paddingLeft: insets.left + 16,
              paddingRight: insets.right + 16,
              paddingTop: 8,
              paddingBottom: 24,
            }}
            maintainVisibleContentPosition={{ disabled: true }}
          />
        )}
      </View>
    </View>
  );
}

const keyOf = (n: NoteRow) => String(n.id);

function NoteItem({ note: n, first, last }: { note: NoteRow; first: boolean; last: boolean }) {
  const { colors, radius } = useTheme();
  // Keyed by the photo: a recycled cell does not keep another note's "broken" (FlashList reuses cells).
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const photo = n.photoPath && brokenPhoto !== n.photoPath ? n.photoPath : null;
  const money = n.amountCents != null ? '$' + formatMoneyField(n.amountCents) : null;
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderTopLeftRadius: first ? radius.card : 0,
        borderTopRightRadius: first ? radius.card : 0,
        borderBottomLeftRadius: last ? radius.card : 0,
        borderBottomRightRadius: last ? radius.card : 0,
        overflow: 'hidden',
      }}
    >
      {first ? null : <View style={[styles.hair, { backgroundColor: colors.line }]} />}
      <ListRow
        title={n.title}
        subtitle={[dayLabel(n.date), money].filter(Boolean).join(' · ')}
        // The same 44 px box with or without a photo: titles line up (B-10); a missing / unreadable photo shows the
        // note icon instead of an empty box (B-11).
        leading={
          // Centred only for the icon: a centred column gives the picture (flex: 1) no width — B-10 fix showed no photos.
          <View
            style={[styles.thumb, !photo && styles.center, { backgroundColor: colors.surfaceSunken }]}
            testID={photo ? `note-thumb-${n.id}` : `note-icon-${n.id}`}
          >
            {photo ? (
              <Thumbnail id={photo} source={{ uri: appDeps.files.uri(thumbPathFor(photo)) }} onError={() => setBrokenPhoto(photo)} />
            ) : (
              <Icon name="note" size={22} color={colors.inkMuted} />
            )}
          </View>
        }
        chevron
        onPress={() => push(routes.note(n.id))}
        testID={`note-${n.id}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  thumb: { width: 44, height: 44, borderRadius: 8, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  hair: { height: 1 },
  tip: { marginBottom: 12 },
  grow: { flexGrow: 1, paddingBottom: 24 },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: COLUMN + 32,
    alignSelf: 'center',
  },
});
