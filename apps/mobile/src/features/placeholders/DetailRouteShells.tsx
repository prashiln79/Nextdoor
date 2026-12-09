import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Bell } from 'lucide-react-native';
import { EmptyState, useTheme } from '../../design-system';

export function NotificationsInboxScreen(): React.JSX.Element {
  const { colors, spacing } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
      <EmptyState
        title="No notifications yet"
        body="Likes, comments, local news alerts, and citizen report status updates will appear here in Step 6."
        icon={<Bell size={24} color={colors.primary} />}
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
        body="Deep-link destination ready for Step 6 Firestore integration."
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
