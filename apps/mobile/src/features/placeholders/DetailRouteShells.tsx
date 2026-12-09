import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Bell, Search } from 'lucide-react-native';
import { EmptyState, useTheme } from '../../design-system';
import type { RootStackParamList } from '../../navigation/types';

export function SearchScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
      <EmptyState
        title="Search Goa Connect"
        body="Search across local posts, news, citizen reports, and Goa localities (wired in Step 5/6)."
        icon={<Search size={24} color={colors.primary} />}
      />
    </View>
  );
}

export function NotificationsInboxScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
      <EmptyState
        title="No notifications yet"
        body="Likes, comments, local news alerts, and citizen report status updates will appear here."
        icon={<Bell size={24} color={colors.primary} />}
      />
    </View>
  );
}

export function CreatePostShellScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  const route = useRoute<RouteProp<RootStackParamList, 'CreatePost'>>();
  const initialType = route.params?.initialType ?? 'text';
  return (
    <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
      <EmptyState
        title={`New ${initialType} post`}
        body="Post composer with photo compression, locality selection, and Firestore upload arrives in Step 5."
      />
    </View>
  );
}

export function CreateCitizenReportShellScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
      <EmptyState
        title="Report a local issue"
        body="Civic issue composer with 9 categories, photo evidence, disclaimer, and 7-stage status tracking arrives in Step 6."
      />
    </View>
  );
}

export function GenericDetailShellScreen({ title }: { title: string }): React.JSX.Element {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
      <EmptyState
        title={title}
        body="Deep-link destination ready for Steps 5 & 6 Firestore integration."
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
  },
});
