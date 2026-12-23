import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.pocketgba.emulator',
  appName: 'POCKET·GBA',
  webDir: 'dist',
  backgroundColor: '#c5cbbd',
  ios: {
    contentInset: 'never',
    allowsLinkPreview: false,
    scrollEnabled: true,
    preferredContentMode: 'mobile',
    backgroundColor: '#c5cbbd',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
