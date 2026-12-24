/* global describe, it, expect */
/* iOS store Info.plist: no ATS arbitrary loads, no dev-launcher local-network keys, no empty background modes;
   permission strings untouched. */
const { cleanInfoPlist, REMOVED_KEYS } = require('../withIosStorePlist');

describe('withIosStorePlist', () => {
  it('drops the dev leftovers and turns arbitrary loads off', () => {
    const plist = {
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSExceptionDomains: { localhost: {} } },
      NSBonjourServices: ['_expo._tcp'],
      NSLocalNetworkUsageDescription: 'Expo Dev Launcher uses the local network',
      NSCameraUsageDescription: 'camera text',
      NSPhotoLibraryAddUsageDescription: 'photo add text',
      UIBackgroundModes: [],
    };
    const out = cleanInfoPlist(plist);
    expect(out.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoads: false });
    for (const k of REMOVED_KEYS) expect(out).not.toHaveProperty(k);
    expect(out).not.toHaveProperty('UIBackgroundModes');
    expect(out.NSCameraUsageDescription).toBe('camera text');
    expect(out.NSPhotoLibraryAddUsageDescription).toBe('photo add text');
  });

  it('keeps a non-empty UIBackgroundModes (it would be a deliberate choice)', () => {
    expect(cleanInfoPlist({ UIBackgroundModes: ['audio'] }).UIBackgroundModes).toEqual(['audio']);
  });

  it('sets the purposeStrings option (and nothing else from props)', () => {
    const out = cleanInfoPlist({ NSMicrophoneUsageDescription: 'old' }, { purposeStrings: { NSMicrophoneUsageDescription: 'new', NSPhotoLibraryUsageDescription: 'photo' } });
    expect(out.NSMicrophoneUsageDescription).toBe('new');
    expect(out.NSPhotoLibraryUsageDescription).toBe('photo');
  });

  it('keeps the Face ID purpose string App lock sets (plugins/withAppLock.js)', () => {
    expect(cleanInfoPlist({ NSFaceIDUsageDescription: 'face' }, { purposeStrings: { NSCameraUsageDescription: 'camera' } }).NSFaceIDUsageDescription).toBe('face');
  });

  it('is a no-op when the keys are absent', () => {
    expect(cleanInfoPlist({})).toEqual({ NSAppTransportSecurity: { NSAllowsArbitraryLoads: false } });
  });
});
