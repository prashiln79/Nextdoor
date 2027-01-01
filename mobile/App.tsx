import React from 'react';
import { AppErrorBoundary } from './src/bootstrap/AppErrorBoundary';
import { AppProviders } from './src/bootstrap/Providers';
import { RootNavigator } from './src/navigation/RootNavigator';

export default function App(): React.JSX.Element {
  return (
    <AppErrorBoundary>
      <AppProviders>
        <RootNavigator />
      </AppProviders>
    </AppErrorBoundary>
  );
}
