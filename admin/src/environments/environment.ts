import type { FirebaseWebEnvironment } from './environment.types';

export const environment: FirebaseWebEnvironment = {
  production: false,
  useEmulators: true,
  appName: 'Goa Connect Admin (Dev)',
  r2WorkerUrl: 'http://127.0.0.1:8787',
  googleWebClientId: '',
  firebase: {
    apiKey: 'demo-local-emulator-key',
    authDomain: 'goa-connect-dev.firebaseapp.com',
    projectId: 'goa-connect-dev',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000',
  },
};
