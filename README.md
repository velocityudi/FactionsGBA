# FactionsGBA (POCKET·GBA — Native iPadOS / iOS App)

A strictly **Game Boy Advance–only** retro emulator styled after **SmarterPhone: Retro Launcher** on Android, packaged as a native **Capacitor iOS/iPadOS** app (`app.pocketgba.emulator`, Universal iPhone + iPad, iOS 15.0+).

## Features
- Real GBA emulation core via `@gba-kit/gba-emulator` (HLE BIOS — no external BIOS file needed)
- Built-in **Pixel Snake** demo cart on first launch
- Strictly `.gba` / `.zip` ROMs (Files app sharing enabled + `.gba` document type registered)
- Fast Forward (`0.5×`–`8×`), Hold-to-Turbo, Frame Skip, Auto-Mute, Live Rewind buffer (~30s)
- Save states with pixel thumbnails + `.sav` SRAM/Flash/EEPROM export/import (local IndexedDB)
- 8 SmarterPhone LCD colorways (`Classic`, `Dark`, `Pea`, `Paper`, `Amber`, `Watch`, `Term`, `Ice`), live Tint & Contrast sliders, LCD grid, Scanlines
- On-screen tactile keypad + Bluetooth/MFi controller support + remappable keyboard controls
- All 10 tactile micro-animations included

## Building the `.ipa` for iPad

Because Xcode only runs on macOS, this repo includes a GitHub Actions workflow (`.github/workflows/build-ipa.yml`) that runs on **`macos-latest`** and outputs a downloadable **`FactionsGBA-unsigned.ipa`**.

### Option 1: GitHub Actions (No Mac Needed)
1. Open the **Actions** tab on GitHub → **Build iPad IPA (Unsigned)**.
2. Download the **`FactionsGBA-unsigned-ipa`** artifact zip and extract `FactionsGBA-unsigned.ipa`.
3. Sideload onto your iPad using **AltStore**, **SideStore**, **Sideloadly**, or **TrollStore**.

### Option 2: Build Directly in Xcode (On a Mac)
```bash
git clone https://github.com/velocityudi/FactionsGBA.git
cd FactionsGBA
npm install
npm run cap:sync
open ios/App/App.xcodeproj
```
Select your iPad, pick your Apple ID signing team under **Signing & Capabilities**, and press **Run (`⌘R`)**.

## Loading ROMs on iPad
- Tap **LOAD .GBA / .ZIP** inside the app and select a ROM from the Files app, **or**
- Copy `.gba` / `.zip` files into **Files → On My iPad → POCKET·GBA**.
