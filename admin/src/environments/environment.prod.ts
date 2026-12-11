import type { FirebaseWebEnvironment } from './environment.types';

export const environment: FirebaseWebEnvironment = {
  production: true,
  useEmulators: false,
  appName: 'Goa Connect Admin',
  firebase: {
    apiKey: 'REPLACE_AT_BUILD_OR_FIREBASE_CONFIG',
    authDomain: 'goa-connect-prod.firebaseapp.com',
    projectId: 'goa-connect-prod',
    storageBucket: 'goa-connect-prod.firebasestorage.app',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000',
  },
};
