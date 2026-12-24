import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MAX_FONT_SCALE, ThemeProvider, useTheme, type ThemeMode } from '@/theme';

import * as UI from '..';
import { cleanMoneyTyping } from '../numberInput';

/**
 * Everything in the kit on one page, part by part (development builds: /dev/ui?part=fields&theme=dark). The English texts
 * are sample data, not app copy, so they are not in the dictionaries. STARTER: from A003's gallery without the drawing
 * parts; add the app's own components as a part of their own.
 */
export const PARTS = ['controls', 'fields', 'cards', 'lists', 'feedback', 'overlays', 'type', 'icons'] as const;
export type Part = (typeof PARTS)[number];
const noop = () => {};
/** Not in our fonts: must fall back to the phone's font, no empty boxes, accents not cut. */
const FOREIGN = 'Mèo ngủ ねこ é ñ ü';

function Controls() {
  const [seg, setSeg] = useState<'all' | 'photos'>('all');
  const [on, setOn] = useState(true);
  const [chip, setChip] = useState('all');
  const [multi, setMulti] = useState<string[]>(['food']);
  const [v, setV] = useState(60);
  return (
    <>
      <View style={styles.wrap}>
        <UI.Button label="Save note" onPress={noop} />
        <UI.Button variant="secondary" icon="download" label="Back up now" onPress={noop} />
        <UI.Button variant="tonal" icon="plus" label="Add photo" onPress={noop} />
        <UI.Button variant="text" icon="check" label="Done" onPress={noop} />
        <UI.Button variant="danger" icon="trash" label="Delete" onPress={noop} />
        <UI.Button size="sm" label="Show" onPress={noop} />
        <UI.Button label="Back up now" icon="archive" disabled />
        <UI.Button label="Saving" loading />
      </View>
      <UI.ButtonRow>
        <UI.Button variant="text" label="Cancel" onPress={noop} />
        <UI.Button label="Replace everything" onPress={noop} />
      </UI.ButtonRow>
      <UI.ChipRow inset={0}>
        {['all', 'This week', 'With photo', 'With amount'].map((c) => (
          <UI.Chip key={c} label={c === 'all' ? 'All' : c} selected={chip === c} onPress={() => setChip(c)} />
        ))}
      </UI.ChipRow>
      <UI.ChipRow wrap>
        {['food', 'car'].map((c) => (
          <UI.Chip key={c} kind="multi" label={c === 'car' ? 'Car' : 'Food'} selected={multi.includes(c)} onPress={() => setMulti((m) => (m.includes(c) ? m.filter((x) => x !== c) : [...m, c]))} />
        ))}
        <UI.Chip kind="multi" selected icon="filter" label="Filters" badge={2} onPress={noop} />
        <UI.Chip outline label="Last 30 days" onPress={noop} />
      </UI.ChipRow>
      <View style={styles.wrap}>
        <UI.Tag tone="mint" icon="check" label="Saved" />
        <UI.Tag tone="pink" label="New" />
        <UI.Tag tone="lavender" label="Weekly backup" />
        <UI.IconText color="accentInk" iconRight="check">
          Backed up on 12 Dec 2026
        </UI.IconText>
      </View>
      <UI.Segmented
        options={[
          { value: 'all', label: 'All notes' },
          { value: 'photos', label: 'With photo' },
        ]}
        value={seg}
        onChange={setSeg}
        accessibilityLabel="Show"
      />
      <View style={styles.wrap}>
        <UI.Switch value={on} onValueChange={setOn} accessibilityLabel="Weekly backup" />
        <UI.Switch value={!on} onValueChange={(x) => setOn(!x)} accessibilityLabel="Weekly backup off" />
        <UI.RadioDot on />
        <UI.RadioDot on={false} />
        <UI.IconButton icon="more" accessibilityLabel="More" onPress={noop} />
        <UI.IconButton icon="undo" tone="tonal" accessibilityLabel="Undo" onPress={noop} />
      </View>
      <UI.Slider value={v} min={0} max={100} onChange={setV} accessibilityLabel="Level" format={(x) => `${x}%`} />
      <UI.Txt variant="caption">{`Slider ${v}`}</UI.Txt>
      <UI.ProgressBar value={0.66} accessibilityLabel="4 of 6 files" />
      <UI.ToastCard message="Note saved" />
      <UI.Bubble>Tap + to add your first note</UI.Bubble>
    </>
  );
}

function Fields() {
  const [q, setQ] = useState('');
  const [title, setTitle] = useState(FOREIGN);
  const [pw, setPw] = useState('secret');
  const [body, setBody] = useState('Bread, butter, tea');
  const form = UI.useFormErrors<'title'>();
  const [day, setDay] = useState<string | null>('2026-12-23');
  const [time, setTime] = useState<string | null>(null);
  const [amount, setAmount] = useState('12.50');
  const [qty, setQty] = useState('');
  return (
    <>
      <UI.SearchField value={q} onChangeText={setQ} placeholder="Search notes" />
      <UI.TextField
        label="Title"
        ref={form.ref('title')}
        error={form.errors.title}
        value={title}
        maxLength={80}
        showCount
        onChangeText={(x) => {
          setTitle(x);
          form.clear('title');
        }}
      />
      <UI.FieldRow>
        <UI.FieldCell style={styles.cell}>
          <UI.SelectField label="Date" icon="calendar" value="15 Dec 2026" onPress={noop} />
        </UI.FieldCell>
        <UI.FieldCell style={styles.cell}>
          <UI.SelectField label="A label long enough for two lines here" placeholder="Not set" onPress={noop} />
        </UI.FieldCell>
      </UI.FieldRow>
      <UI.FieldRow>
        <UI.FieldCell style={styles.cell}>
          <UI.DateField label="Day" value={day} max="2026-12-31" onChange={setDay} />
        </UI.FieldCell>
        <UI.FieldCell style={styles.cell}>
          <UI.TimeField label="Time" value={time} onChange={setTime} />
        </UI.FieldCell>
      </UI.FieldRow>
      <UI.DateField label="Due (optional)" value={null} help="Leave it empty for no date." onChange={noop} />
      <UI.DateField label="Date" value="2027-01-04" error="The date can't be after today" onChange={noop} />
      <UI.TimeField label="Reminder" value="21:05" disabled onChange={noop} />
      {/* Number keypads: on an iPhone a "Done" bar sits above them (doneBar.tsx), one per field. */}
      <UI.FieldRow>
        <UI.FieldCell style={styles.cell}>
          <UI.TextField label="Amount" keyboardType="decimal-pad" value={amount} onChangeText={(x) => setAmount(cleanMoneyTyping(x))} testID="gallery-amount" />
        </UI.FieldCell>
        <UI.FieldCell style={styles.cell}>
          <UI.TextField label="Quantity" keyboardType="number-pad" value={qty} onChangeText={setQty} placeholder="0" testID="gallery-qty" />
        </UI.FieldCell>
      </UI.FieldRow>
      <UI.TextField label="Password (optional)" password value={pw} onChangeText={setPw} help="If you forget it, the backup can't be opened." />
      <UI.TextField label="Password" password value="123456" error="Wrong password" onChangeText={noop} />
      <UI.TextField label="Note" multiline value={body} maxLength={2000} showCount={1800} onChangeText={setBody} placeholder="Add a note" />
      <UI.Button
        label="Save"
        block
        onPress={() => {
          if (form.check({ title: title.trim() ? null : 'Add a title' })) UI.showToast({ message: 'Note saved' });
        }}
      />
    </>
  );
}

function Cards() {
  return (
    <>
      <UI.Card panel style={styles.gap}>
        <UI.Txt variant="micro" color="primaryInk">
          THIS WEEK
        </UI.Txt>
        <UI.Txt variant="title">5 notes · $173.39</UI.Txt>
        <UI.Button label="New note" block onPress={noop} />
      </UI.Card>
      <UI.Card style={styles.row} onPress={noop} accessibilityLabel={`${FOREIGN}, Today, $23.40`}>
        <View style={styles.thumb}>
          <UI.Thumbnail id="gallery" source={{ uri: 'about:blank' }} />
        </View>
        <View style={styles.cell}>
          <UI.Txt variant="bodyStrong">{FOREIGN}</UI.Txt>
          <UI.Txt variant="caption" color="inkMuted">
            Today · $23.40
          </UI.Txt>
        </View>
      </UI.Card>
      <UI.ActionCard primary icon="archive" title="Back up to a folder" body="Google Drive, Files, or a folder on this phone" onPress={noop} />
      <UI.ActionCard icon="download" title="Restore from a file" body="Replaces everything on this phone" onPress={noop} />
    </>
  );
}

function Lists() {
  const [a, setA] = useState(true);
  const [pick, setPick] = useState('System');
  return (
    <>
      <UI.SectionHeader title="Recent notes" linkLabel="See all" onLink={noop} />
      <UI.GroupLabel>Data</UI.GroupLabel>
      <UI.ListGroup>
        <UI.ListRow title="Appearance" value="System" onPress={noop} />
        <UI.ListRow title="Back up every week" subtitle="To: Drive / Backups" switchValue={a} onSwitch={setA} />
        <UI.ListRow title="Show tips again" right={<UI.Button size="sm" variant="tonal" label="Show" onPress={noop} />} />
        <UI.ListRow title="Backup & restore" subtitle="Last backup: 3 Dec 2026" chevron onPress={noop} />
        <UI.ListRow title="Delete all data" danger chevron onPress={noop} />
      </UI.ListGroup>
      <View accessibilityRole="radiogroup">
        {['System', 'Light', 'Dark'].map((c) => (
          <UI.RadioRow key={c} label={c} selected={pick === c} onPress={() => setPick(c)} />
        ))}
      </View>
    </>
  );
}

function Feedback() {
  return (
    <>
      <UI.EmptyState icon="note" title="No notes yet" body="Add your first note. It stays on this phone.">
        <UI.Button variant="secondary" label="New note" onPress={noop} />
      </UI.EmptyState>
      <UI.Note title="Tips" icon="bulb">
        Back up to Google Drive to keep a copy off this phone
      </UI.Note>
      <UI.Note tone="danger" icon="alert">
        This file isn’t a backup of this app
      </UI.Note>
      <View style={styles.wrap}>
        <UI.ProgressRing value={0.42} label="42%" accessibilityLabel="Restoring" />
        <UI.PageDots count={3} index={0} />
        <UI.Spinner />
      </View>
      <UI.StepBar count={5} index={2} onChange={noop} accessibilityLabel="Step 3 of 5" />
      <UI.ToastCard tone="info" icon="check" message="Backed up" />
      <UI.ToastCard tone="error" message="Can’t write to that folder — choose it again" action={{ label: 'Choose', onPress: noop }} />
      <UI.Bubble tail="center">Tip with the tail in the middle</UI.Bubble>
    </>
  );
}

function Overlays() {
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [body, setBody] = useState('');
  const [sort, setSort] = useState('newest');
  return (
    <>
      <View style={styles.wrap}>
        <UI.Menu
          items={['newest', 'oldest', 'amount'].map((k) => ({ key: k, label: k, selected: sort === k, onPress: () => setSort(k) }))}
          trigger={(open) => <UI.Button size="sm" variant="text" tone="muted" icon="sort" iconRight="down" label="Newest" accessibilityLabel="Sort: Newest" onPress={open} />}
        />
        <UI.Button size="sm" variant="tonal" label="Toast" onPress={() => UI.showToast({ message: 'Note saved' })} />
        <UI.Button size="sm" variant="tonal" label="Open sheet" onPress={() => setSheet(true)} />
        <UI.Button size="sm" variant="tonal" label="Open dialog" onPress={() => setDialog(true)} />
      </View>
      <UI.DialogCard title="Replace everything on this phone?" body="Your notes, photos and settings will be replaced by the backup." confirmLabel="Replace" destructive onCancel={noop} onConfirm={noop} />
      <UI.DialogCard single title="Not enough storage to create the backup" body="Nothing on this phone was changed." confirmLabel="OK" onCancel={noop} onConfirm={noop} />
      <UI.Sheet visible={sheet} onClose={() => setSheet(false)} title="Quick note" dirty={!!body} discard={{ title: 'Discard note?', keep: 'Cancel' }} footer={<UI.Button label="Save" block onPress={() => setSheet(false)} />} testID="gallery-sheet">
        <UI.TextField label="Title" value="Groceries" onChangeText={noop} />
        <UI.TextField label="Note" multiline value={body} onChangeText={setBody} placeholder="Add a note" />
      </UI.Sheet>
      <UI.ConfirmDialog visible={dialog} title="Delete this note?" body="Its photo is deleted too." confirmLabel="Delete" destructive onCancel={() => setDialog(false)} onConfirm={() => setDialog(false)} />
    </>
  );
}

function Type() {
  return (
    <>
      <UI.Txt>
        Tap{' '}
        <UI.Txt variant="bodyStrong" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          New note
        </UI.Txt>{' '}
        to start — text inside text keeps the limit of the text around it
      </UI.Txt>
      {(['display', 'titleLg', 'title', 'titleSm', 'bodyLg', 'body', 'bodyStrong', 'label', 'caption', 'micro'] as const).map((v) => (
        <UI.Txt key={v} variant={v}>{`${v} · ${FOREIGN} ‹ › × ~15`}</UI.Txt>
      ))}
    </>
  );
}

function Icons() {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      {UI.ICON_NAMES.map((n) => (
        <View key={n} style={styles.icon}>
          <UI.Icon name={n} color={colors.ink} />
          <UI.Txt variant="micro" maxFontSizeMultiplier={1} numberOfLines={1} color="inkMuted">
            {n}
          </UI.Txt>
        </View>
      ))}
    </View>
  );
}

const VIEWS: Record<Part, () => ReactNode> = { controls: Controls, fields: Fields, cards: Cards, lists: Lists, feedback: Feedback, overlays: Overlays, type: Type, icons: Icons };

export function GalleryPart({ part }: { part: Part }) {
  const View_ = VIEWS[part];
  return <View_ />;
}

function Page({ part, onPart, mode, onMode }: { part: Part; onPart: (p: Part) => void; mode: ThemeMode; onMode: (m: ThemeMode) => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <UI.KeyboardAvoid style={[styles.flex, { backgroundColor: colors.bg }]}>
      <UI.KeyboardScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 24 }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <UI.ChipRow inset={0}>
            <UI.Chip outline icon="lamp" label={mode} onPress={() => onMode(mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system')} />
            {PARTS.map((p) => (
              <UI.Chip key={p} label={p} selected={p === part} onPress={() => onPart(p)} />
            ))}
          </UI.ChipRow>
        </ScrollView>
        <GalleryPart key={part} part={part} />
      </UI.KeyboardScrollView>
    </UI.KeyboardAvoid>
  );
}

export function Gallery({ part: first = 'controls', mode: firstMode = 'system' }: { part?: Part; mode?: ThemeMode }) {
  const [part, setPart] = useState<Part>(first);
  const [mode, setMode] = useState<ThemeMode>(firstMode);
  return (
    <ThemeProvider mode={mode}>
      <Page part={part} onPart={setPart} mode={mode} onMode={setMode} />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { padding: 16, gap: 14, width: '100%', maxWidth: 900, alignSelf: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cell: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0 },
  gap: { gap: 10 },
  thumb: { width: 56, height: 56, borderRadius: 10, overflow: 'hidden' },
  icon: { width: 58, alignItems: 'center', gap: 4, paddingVertical: 4 },
});
