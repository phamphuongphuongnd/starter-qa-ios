import { IS_IOS } from '@/ui/platform';

/**
 * iOS drops a picker, share sheet or dialog that is presented while another one is still going away ("Attempt to present
 * … while a presentation is in progress"): wait for it. Android needs no wait.
 */
export const modalGone = () => new Promise<void>((r) => setTimeout(r, IS_IOS ? 450 : 0));

/** From a `Menu` item that opens a dialog, a sheet or a system screen: the menu's own window goes first. */
export function afterMenu(open: () => void): void {
  if (IS_IOS) void modalGone().then(open);
  else open();
}
