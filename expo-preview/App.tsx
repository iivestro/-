import React, { useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { requireOptionalNativeModule } from 'expo-modules-core';
import { Alert, Button, Linking, Share } from 'react-native';
import * as navigation from './navigation';

function routeNavigation(request: { url: string; navigationType?: string }) {
  if (navigation.isPortalNavigation(request.url)) return true;
  if (request.navigationType === 'click' && /^https:\/\//i.test(request.url)) {
    Linking.openURL(request.url).catch(() => {});
  }
  return false;
}

const nativeShare = requireOptionalNativeModule<{ sharePortal(): Promise<unknown> }>('HaderShare');

async function sharePortal() {
  try {
    if (nativeShare) await nativeShare.sharePortal();
    else await Share.share({ message: navigation.portalUrl });
  } catch {
    Alert.alert('تعذرت مشاركة رابط حاضر');
  }
}

export default function App() {
  const [source, setSource] = useState(navigation.portalUrl);
  const [activePage, setActivePage] = useState('index.html');
  const [loading, setLoading] = useState(false);
  const directory = process.env.EXPO_PUBLIC_DIRECTORY_URL;
  const hasDirectory = directory && directory.startsWith('https://');

  async function showRelated() {
    setLoading(true);
    try {
      const endpoint = new URL('/related', directory);
      endpoint.searchParams.set('page', activePage);
      const response = await fetch(endpoint.href);
      if (response.status === 404) {
        Alert.alert('لا توجد بوابات مقترحة لهذه الصفحة');
        return;
      }
      if (!response.ok) throw new Error();
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) throw new Error();
      const choices = rows.slice(0, 2).flatMap((row: unknown) => {
        if (
          !row ||
          typeof row !== 'object' ||
          !('path' in row) ||
          typeof row.path !== 'string' ||
          !('title' in row)
        )
          return [];
        const link = new URL(row.path, navigation.portalUrl).href;
        return navigation.isPortalNavigation(link)
          ? [{ text: String(row.title), onPress: () => setSource(link) }]
          : [];
      });
      Alert.alert('بوابات ذات صلة', undefined, [...choices, { text: 'إغلاق' }]);
    } catch {
      Alert.alert('تعذّر تحميل البوابات المقترحة');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#06475d' }}>
        <Button title="مشاركة رابط حاضر" onPress={sharePortal} />
        {hasDirectory && <Button title="بوابات ذات صلة" disabled={loading} onPress={showRelated} />}
        <WebView
          style={{ flex: 1 }}
          source={{ uri: source }}
          onNavigationStateChange={({ url }) => {
            if (navigation.isPortalNavigation(url))
              setActivePage(new URL(url).pathname.split('/').pop() || 'index.html');
          }}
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
