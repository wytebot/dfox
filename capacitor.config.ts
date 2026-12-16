import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.dfox.studio',
  appName: 'Onion',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: { FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'], authDomain: 'dfox-61.firebaseapp.com' } }
};

export default config;
