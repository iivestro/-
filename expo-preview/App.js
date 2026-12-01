import React from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { Linking } from 'react-native';
import navigation from './navigation.cjs';

function routeNavigation(request) {
  if (navigation.isPortalNavigation(request.url)) return true;
  if (request.navigationType === 'click' && /^https:\/\//i.test(request.url)) {
    Linking.openURL(request.url).catch(() => {});
  }
  return false;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#06475d' }}>
        <WebView
          style={{ flex: 1 }}
          source={{ uri: navigation.portalUrl }}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={routeNavigation}
          allowFileAccess={false}
          mixedContentMode="never"
          startInLoadingState
          allowsBackForwardNavigationGestures
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

