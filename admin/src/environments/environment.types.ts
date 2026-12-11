export interface FirebaseWebEnvironment {
  production: boolean;
  useEmulators: boolean;
  appName: string;
  r2WorkerUrl: string;
  googleWebClientId?: string;
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    messagingSenderId: string;
    appId: string;
  };
}
