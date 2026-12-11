import type { FirebaseWebEnvironment } from './environment.types';

export const environment: FirebaseWebEnvironment = {
  production: true,
  useEmulators: false,
  appName: 'Goa Connect Admin',
  r2WorkerUrl: 'https://goa-connect-media-worker.YOUR_SUBDOMAIN.workers.dev',
  firebase: {
    apiKey: 'REPLACE_AT_BUILD_OR_FIREBASE_CONFIG',
    authDomain: 'goa-connect-prod.firebaseapp.com',
    projectId: 'goa-connect-prod',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000',
  },
};
