import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.storeledger.billing',
  appName: 'StoreLedger',
  webDir: 'out',
  android: {
    allowMixedContent: true,
    backgroundColor: '#f8fafc',
  },
  server: {
    androidScheme: 'https', // Ensures secure context for Web Crypto API & camera QR scanning!
  },
};

export default config;
