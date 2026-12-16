# Chestnut

Weekly spending tracker for iOS.

## Development

```bash
npm install
npx expo run:ios --device "iPhone 17 Pro"   # simulator
npx expo run:ios --device                    # physical device (select from list)
```

If you get native module mismatch errors after updating dependencies, rebuild the native project:

```bash
rm -rf ios && npx expo prebuild --platform ios --clean
```

## On the Mac

- `make install-ios` builds the Release app and installs it on the connected iPhone. The shared
  [phone-installer](https://github.com/sampocs/phone-installer) job does the same on its own after each merge that
  changes the app, as set in `phone-install.conf`.
- [MAC_FOOTPRINT.md](MAC_FOOTPRINT.md) lists everything this project puts on the Mac outside the repo and how to
  remove each. Anything new installed on the Mac gets a row there in the same change.

## App Store Release

1. Bump `version` in `app.json`
2. `npx expo prebuild --platform ios --clean`
3. Open `ios/Chestnut.xcworkspace` in Xcode
4. Set destination to **Any iOS Device (arm64)**
5. **Product → Archive**
6. In the Organizer, click **Distribute App** and upload to App Store Connect
7. In [App Store Connect](https://appstoreconnect.apple.com), select the new build, add release notes, and submit for review
