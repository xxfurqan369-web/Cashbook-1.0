# Cashbook — Android APK Build Guide (Capacitor)

Cashbook uses the **same React + Firebase backend** for both the Chrome Progressive Web App (PWA) and the downloadable Android APK.

## 1. Prerequisites (local machine with Node.js + Android Studio)
- Node.js 20+
- Android Studio (with Android SDK 34+ and Java 17)

## 2. Build Web Bundle & Initialize Android Project
Run these commands in the project root:

```bash
npm install
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/splash-screen @capacitor/status-bar
npm run build
npx cap add android
npx cap sync android
```

## 3. Open in Android Studio & Export APK
```bash
npx cap open android
```

Inside Android Studio:
1. Wait for Gradle sync to finish.
2. Replace launcher icons inside `android/app/src/main/res/mipmap-*` using `public/pwa-512x512.png` (or Android Studio **Image Asset** wizard).
3. To build a test APK: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. To publish on Google Play / signed release APK: **Build → Generate Signed Bundle / APK...** using your private keystore (never commit keystore passwords to Git).

## 4. Direct Chrome Install (PWA — works immediately)
Users on Android or desktop Chrome can also tap **Install App** in the Cashbook navigation bar to install Cashbook directly to their home screen without needing an APK file.
