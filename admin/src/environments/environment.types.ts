export interface FirebaseWebEnvironment {
  production: boolean;
  useEmulators: boolean;
  appName: string;
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
  };
}
