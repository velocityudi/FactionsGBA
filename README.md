# FactionsGBA (POCKET·GBA — Native iPadOS / iOS App)

A strictly **Game Boy Advance–only** retro emulator styled after **SmarterPhone: Retro Launcher** on Android, packaged as a **pure, zero-dependency native UIKit + WebKit (`WKWebView`) iPadOS/iOS app** (`app.pocketgba.emulator`, Universal iPhone + iPad, iOS 15.0+).

No CocoaPods, no Swift Packages, no `CapApp-SPM` — opens and builds cleanly in any modern Xcode.

## Features
- Real GBA emulation core via `@gba-kit/gba-emulator` (HLE BIOS — no external BIOS file needed)
- Built-in **Pixel Snake** demo cart on first launch
- Strictly `.gba` / `.zip` ROMs (Files app sharing + tapping a `.gba` file in **Files** opens it directly)
- Custom `pocketgba://app/` `WKURLSchemeHandler` for persistent offline `IndexedDB` saves
- Fast Forward (`0.5×`–`8×`), Hold-to-Turbo, Frame Skip, Auto-Mute, Live Rewind buffer (~30s)
- Save states with pixel thumbnails + `.sav` export/import via native iPad Share Sheet
- 8 SmarterPhone LCD colorways (`Classic`, `Dark`, `Pea`, `Paper`, `Amber`, `Watch`, `Term`, `Ice`), live Tint & Contrast sliders, LCD grid, Scanlines
- On-screen tactile keypad + Bluetooth/MFi controller support + remappable keyboard controls
- All 10 tactile micro-animations included

## Install on iPad (Xcode on Mac)
```bash
cd ~
git clone https://github.com/velocityudi/FactionsGBA.git
cd FactionsGBA
open ios/App/App.xcodeproj
```
1. Select your **iPad** at the top of Xcode.
2. Under **App → Signing & Capabilities**, choose your Apple ID **Team**.
3. Press **Run (`⌘R`)**.

*(After editing web code, run `npm install && npm run ios:sync` to refresh `ios/App/App/public/`.)*

## Install Without Xcode (GitHub Actions `.ipa`)
1. Open the **Actions** tab on GitHub → **Build iPad IPA (Unsigned)**.
2. Download the **`FactionsGBA-unsigned-ipa`** artifact and extract `FactionsGBA-unsigned.ipa`.
3. Sideload onto your iPad with **AltStore**, **SideStore**, **Sideloadly**, or **TrollStore**.
