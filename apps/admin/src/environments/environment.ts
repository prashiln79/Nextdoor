import type { FirebaseWebEnvironment } from './environment.types';

export const environment: FirebaseWebEnvironment = {
  production: false,
  useEmulators: true,
  appName: 'Goa Connect Admin (Dev)',
  firebase: {
    apiKey: 'demo-local-emulator-key',
    authDomain: 'goa-connect-dev.firebaseapp.com',
    projectId: 'goa-connect-dev',
    storageBucket: 'goa-connect-dev.firebasestorage.app',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000',
  },
};
