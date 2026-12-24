/**
 * Settings › Notifications (the block's own group; SettingsScreen renders `<NotificationsSettings />` — nothing when the block is
 * off). Shows the permission as it is now (read again when the app comes back from the phone's Settings) and one tap does the
 * right thing: not on yet → the system prompt (or the phone's Settings when Android shows none any more); blocked or on → the
 * app's page in the phone's Settings, where the user turns them off / on.
 */
import { t } from '@/i18n';
import { GroupLabel, ListGroup, ListRow } from '@/ui';

import type { PermissionState } from './types';

const VALUE: Record<PermissionState, () => string> = {
  granted: () => t('notifications:settings.on'),
  undetermined: () => t('notifications:settings.off'),
  denied: () => t('notifications:settings.blocked'),
};

const SUBTITLE: Record<PermissionState, () => string> = {
  granted: () => t('notifications:settings.subtitleOn'),
  undetermined: () => t('notifications:settings.subtitleOff'),
  denied: () => t('notifications:settings.subtitleBlocked'),
};

export function NotificationsSettingsView({
  permission,
  onTurnOn,
  onOpenSettings,
  onTime,
}: {
  /** null until read. */
  permission: PermissionState | null;
  onTurnOn: () => void;
  onOpenSettings: () => void;
  /** The switch's exactAlarms, notifications on: "Reminders on time" (null = not read yet). */
  onTime?: { allowed: boolean | null; onPress: () => void };
}) {
  return (
    <>
      <GroupLabel>{t('notifications:settings.group')}</GroupLabel>
      <ListGroup>
        <ListRow
          title={t('notifications:settings.row')}
          subtitle={permission ? SUBTITLE[permission]() : undefined}
          value={permission ? VALUE[permission]() : '…'}
          chevron
          disabled={!permission}
          onPress={permission === 'undetermined' ? onTurnOn : onOpenSettings}
          testID="row-notifications"
        />
        {onTime ? (
          <ListRow
            title={t('notifications:settings.onTime')}
            subtitle={onTime.allowed === null ? undefined : t(onTime.allowed ? 'notifications:settings.onTimeSubtitleOn' : 'notifications:settings.onTimeSubtitleOff')}
            value={onTime.allowed === null ? '…' : t(onTime.allowed ? 'notifications:settings.onTimeOn' : 'notifications:settings.onTimeOff')}
            chevron
            disabled={onTime.allowed === null}
            onPress={onTime.onPress}
            testID="row-on-time"
          />
        ) : null}
      </ListGroup>
    </>
  );
}
