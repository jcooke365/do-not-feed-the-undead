# Russian Word a Day: Android home-screen widget

A new Russian word every day at 06:00, with phonetic spelling, definition, and an example sentence with its translation.

- **Learned ✓**: marks the word as learned. The next word will be a little harder, and the widget shows a live countdown to 06:00.
- **Skip**: swaps in a different word of similar difficulty right away. Skipped words come back later.
- **History**: opens the app on your last 7 words, with what you did with each.
- If you don't tap either button, a new word still arrives at 06:00 and the old one is logged as "Not confirmed".

120 words in 6 levels, from basics (привет, вода) to advanced (щепетильный, подноготная). The words are in `app/src/main/assets/words.json`; add more to that file and rebuild.

## Install on a Pixel

1. Copy `RussianWordADay.apk` to the phone and open it in Files.
2. Allow "Install unknown apps" for Files when asked, then tap Install.
3. Open the app and tap **Add widget to home screen**, or long-press the home screen → Widgets → Russian Word a Day.

## Build

Needs JDK 17+ and the Android SDK (platform 35).

```bash
./gradlew testDebugUnitTest   # logic tests
./gradlew assembleRelease     # app/build/outputs/apk/release/app-release.apk
```

The release build is signed with the debug key so it can be sideloaded straight away. Progress is saved on the phone only.
