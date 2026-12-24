/**
 * First open (RootStack's gate shows it until `onboarded`): pages from ./pages.ts — swipe or "Next", "Back" (and Android's
 * Back) one page back, "Skip" / "Get started" mark it seen and open Home. The chrome is the block's; the pages are the
 * app's (README "Onboarding: thay nội dung"). Patterns + fixes from A009 / A001 (pattern-registry "Onboarding nhiều trang").
 */
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '@/db';
import { completeOnboarding } from '@/db/services/appSettings';
import { t } from '@/i18n';
import { useOnboarded } from '@/navigation/useOnboarded';
import { routes } from '@/routes';
import { firstContentShown, useTheme } from '@/theme';
import { Button, Icon, PageDots, showToast, Txt, useBackStep } from '@/ui';

import { artSize, BAR_MAX_SCALE, clampPage, COLUMN_MAX, hasMoreBelow, pageAt, settledPage, SLIDE_MAX_MS, TITLE_MAX_SCALE, type ArtSize } from './layout';
import { ONBOARDING_PAGES, type OnboardingPage } from './pages';

/** "Skip" and "Get started": the flag, then Home once the gate has seen it. */
function useFinish() {
  const onboarded = useOnboarded();
  const [finishing, setFinishing] = useState(false);
  const left = useRef(false);
  // Home opens only once the root gate has seen the flag (a live query, a moment after the write): replacing earlier is
  // redirected straight back here and the user is stuck on onboarding (A003).
  useEffect(() => {
    if (!finishing || !onboarded) return;
    // A link the gate turned away left a second onboarding underneath: Back on Home must not show it.
    if (router.canDismiss()) router.dismissAll();
    router.replace(routes.home());
  }, [finishing, onboarded]);
  return () => {
    if (left.current) return; // a second fast tap
    try {
      // Skip writes it too: skipped, then reopened, must not show onboarding again.
      completeOnboarding({ db });
      left.current = true;
      setFinishing(true);
    } catch {
      showToast({ message: t('onboarding:failed'), tone: 'error' });
    }
  };
}

export function OnboardingScreen({ pages = ONBOARDING_PAGES }: { pages?: readonly OnboardingPage[] }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const finish = useFinish();
  const count = pages.length;
  const last = count - 1;
  const [page, setPage] = useState(0);
  // The one truth about the page (handlers read it, not a render's `page`, which can be a frame behind).
  const pageRef = useRef(0);
  const show = (i: number) => {
    pageRef.current = i;
    setPage(i);
  };
  // The pager's own size (the window minus the safe area, the bars): every page is exactly this wide and high.
  const [box, setBox] = useState({ width: 0, height: 0 });
  const width = box.width || win.width;
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const [more, setMore] = useState<readonly boolean[]>(() => pages.map(() => false));
  const art = artSize(win.fontScale, win.height);

  // Where Next / Back are sliding to: until the pager is there, its scroll events still pass the old page.
  const target = useRef<number | null>(null);
  const sentAt = useRef(0);
  // STARTER B-OB2 (iOS): one Next jumped two pages — the pager was moved twice (a `contentOffset` prop that followed the
  // page + scrollTo). Now only scrollTo moves it, and a tap while a slide is on its way is not taken (a slide that never
  // reports back is given up after SLIDE_MAX_MS).
  const goTo = (step: -1 | 1) => {
    if (target.current !== null && Date.now() - sentAt.current < SLIDE_MAX_MS) return;
    const next = clampPage(pageRef.current + step, count);
    if (next === pageRef.current) return;
    target.current = next;
    sentAt.current = Date.now();
    show(next);
    pager.current?.scrollTo({ x: next * width, animated: true });
  };

  // B-03 (A001): Android Back steps back one page; on page 1 it leaves the app as usual. Only while this screen is in
  // front — BackHandler is global.
  const focused = useIsFocused();
  useBackStep(focused && page > 0, () => {
    goTo(-1);
    return true;
  });

  // TalkBack / VoiceOver: a new page is read out ("Page 2 of 3. <title>") — focus stays on Next, which says nothing new.
  const spoken = useRef(page);
  useEffect(() => {
    if (spoken.current === page) return;
    spoken.current = page;
    AccessibilityInfo.announceForAccessibility(`${t('onboarding:page', { page: page + 1, total: count })}. ${pages[page]!.title()}`);
  }, [page, count, pages]);

  const onDrag = () => {
    target.current = null; // the finger wins over a slide still on its way
  };
  const onSwipe = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // iOS also ends a scrollTo slide here: one cut short on its way is not where the user went.
    if (target.current !== null) return onScroll(e);
    show(pageAt(e.nativeEvent.contentOffset.x, width, count));
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const settled = settledPage(e.nativeEvent.contentOffset.x, width, count);
    if (settled === null) return;
    if (target.current !== null && settled !== target.current) return; // still leaving the old page
    target.current = null;
    show(settled);
  };
  // Turned or resized (tablet split screen, rotation): stay on the same page, not between two. Only a new width moves
  // it — content that merely re-reports its size must not cut a slide short.
  const contentW = useRef(0);
  const onContent = (w: number) => {
    if (w === contentW.current) return;
    contentW.current = w;
    pager.current?.scrollTo({ x: (target.current ?? pageRef.current) * width, animated: false });
  };
  const onBox = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setBox((b) => (b.width === w && b.height === h ? b : { width: w, height: h }));
  };
  const onMore = (i: number) => (m: boolean) => setMore((prev) => (prev[i] === m ? prev : prev.map((v, j) => (j === i ? m : v))));

  return (
    <View
      style={[styles.root, { backgroundColor: colors.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}
      onLayout={firstContentShown}
      testID="onboarding"
    >
      <View style={styles.top}>
        {page > 0 ? (
          <Button variant="text" icon="left" label={t('onboarding:back')} maxScale={BAR_MAX_SCALE} onPress={() => goTo(-1)} testID="onboarding-back" />
        ) : (
          <View />
        )}
        {page < last ? <Button variant="text" tone="muted" label={t('onboarding:skip')} maxScale={BAR_MAX_SCALE} onPress={finish} testID="onboarding-skip" /> : null}
      </View>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={onDrag}
        onMomentumScrollEnd={onSwipe}
        onScroll={onScroll}
        scrollEventThrottle={32}
        // STARTER B-OB1: TalkBack must not scroll the pager itself — moving past a page's last line slid to the next page and
        // skipped the dots and Next. The pager is left out of the accessibility tree (its pages stay in it); pages turn with
        // Next / Back, which say where they went.
        importantForAccessibility="no"
        onLayout={onBox}
        onContentSizeChange={onContent}
        style={styles.flex}
        testID="onboarding-pager"
      >
        {pages.map((p, i) => (
          <Page key={p.key} page={p} width={width} height={box.height} art={art} active={i === page} onMore={onMore(i)} />
        ))}
      </ScrollView>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16, borderTopColor: more[page] ? colors.line : 'transparent' }]} testID={more[page] ? 'onboarding-bottom-more' : 'onboarding-bottom'}>
        {count > 1 ? (
          <View style={styles.dots} accessible accessibilityRole="text" accessibilityLabel={t('onboarding:page', { page: page + 1, total: count })} testID="onboarding-dots">
            <PageDots count={count} index={page} />
          </View>
        ) : null}
        {page < last ? (
          <Button block label={t('onboarding:next')} onPress={() => goTo(1)} testID="onboarding-next" />
        ) : (
          <Button block label={t('onboarding:start')} onPress={finish} testID="get-started" />
        )}
      </View>
    </View>
  );
}

function Page({ page, width, height, art, active, onMore }: { page: OnboardingPage; width: number; height: number; art: ArtSize; active: boolean; onMore: (more: boolean) => void }) {
  const { colors } = useTheme();
  const m = useRef({ y: 0, view: 0, content: 0 });
  const update = () => onMore(hasMoreBelow(m.current.y, m.current.view, m.current.content));
  const disc = art === 'full' ? 144 : 88;
  return (
    <ScrollView
      style={{ width, height: height || undefined }}
      contentContainerStyle={styles.page}
      // Only the page in front is read by TalkBack (the others are off screen, beside it).
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      onLayout={(e) => {
        m.current.view = e.nativeEvent.layout.height;
        update();
      }}
      onContentSizeChange={(_w, h) => {
        m.current.content = h;
        update();
      }}
      onScroll={(e) => {
        m.current.y = e.nativeEvent.contentOffset.y;
        update();
      }}
      scrollEventThrottle={64}
      testID={`onboarding-page-${page.key}`}
    >
      {art !== 'none' ? (
        <View style={[styles.disc, { width: disc, height: disc, backgroundColor: colors.primarySoft }]} testID={`onboarding-art-${art}`}>
          <Icon name={page.icon} size={art === 'full' ? 64 : 40} color={colors.primaryInk} />
        </View>
      ) : null}
      <Txt variant="display" accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
        {page.title()}
      </Txt>
      <Txt color="inkMuted">{page.body()}</Txt>
      {page.action ? <Button variant="text" label={page.action.label()} onPress={page.action.onPress} style={styles.action} testID={`onboarding-action-${page.key}`} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  top: { minHeight: 48, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, width: '100%', maxWidth: COLUMN_MAX + 48, alignSelf: 'center' },
  page: { flexGrow: 1, width: '100%', maxWidth: COLUMN_MAX + 48, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16, gap: 16 },
  disc: { borderRadius: 999, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 8 },
  action: { alignSelf: 'flex-start' },
  bottom: { width: '100%', maxWidth: COLUMN_MAX + 48, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 12, gap: 16, borderTopWidth: 1 },
  dots: { alignItems: 'center', minHeight: 12, justifyContent: 'center' },
});
