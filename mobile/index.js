import { registerRootComponent } from 'expo';
import App from './App';
import { registerFcmBackgroundHandler } from './src/config/messagingClient';

registerFcmBackgroundHandler();
registerRootComponent(App);
