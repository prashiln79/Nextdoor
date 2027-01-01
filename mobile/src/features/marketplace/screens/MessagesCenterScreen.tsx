import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MessageSquare, Send } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  formatRelativeTime,
  type MarketplaceInquiry,
  type MarketplaceInquiryMessage,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  CategoryChip,
  EmptyState,
  LoadingSkeleton,
  StatusPill,
  useSafeComposerLayout,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { useMessagesReadStore } from '../../../store/messagesReadStore';
import { useAuth } from '../../auth/context/AuthContext';
import {
  fetchInquiryMessagesMobile,
  fetchMarketplaceInquiriesMobile,
  fetchMarketplaceListingById,
  replyToMarketplaceInquiryMobile,
  sendMarketplaceInquiryMobile,
} from '../services/marketplaceService';

export function MessagesCenterScreen(): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { composerPaddingBottom, keyboardBehavior, keyboardVerticalOffset } =
    useSafeComposerLayout(spacing.md);
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'MessagesCenter'>>();
  const requestedInquiryId = route.params?.inquiryId;
  const requestedListingId = route.params?.listingId;
  const queryClient = useQueryClient();
  const { profile, isGuest, guardAction } = useAuth();

  const [roleFilter, setRoleFilter] = useState<'all' | 'selling' | 'buying'>('all');
  const [selectedInquiry, setSelectedInquiry] = useState<MarketplaceInquiry | null>(null);
  const [replyText, setReplyText] = useState('');
  const [newInquiryText, setNewInquiryText] = useState('Hi! Is this item still available?');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');

  const inquiriesQuery = useQuery({
    queryKey: ['marketplaceInquiries', profile?.id ?? 'guest'],
    enabled: Boolean(profile?.id) && !isGuest,
    queryFn: () => fetchMarketplaceInquiriesMobile(profile!.id),
  });

  const messagesQuery = useQuery({
    queryKey: ['inquiryMessages', selectedInquiry?.id ?? 'none'],
    enabled: Boolean(selectedInquiry?.id),
    queryFn: () => fetchInquiryMessagesMobile(selectedInquiry!.id),
  });

  const pendingListingQuery = useQuery({
    queryKey: ['pendingInquiryListing', requestedListingId ?? 'none'],
    enabled: Boolean(requestedListingId) && !selectedInquiry && Boolean(profile?.id) && !isGuest,
    queryFn: () => fetchMarketplaceListingById(requestedListingId!),
  });

  const allInquiries = inquiriesQuery.data ?? [];
  useEffect(() => {
    if (allInquiries.length === 0) return;
    const match =
      (requestedInquiryId && allInquiries.find((i) => i.id === requestedInquiryId)) ||
      (requestedListingId && allInquiries.find((i) => i.listingId === requestedListingId));
    if (match && selectedInquiry?.id !== match.id) {
      setSelectedInquiry(match);
    }
  }, [requestedInquiryId, requestedListingId, allInquiries, selectedInquiry?.id]);

  // Mark the open chat thread as seen so the header badge clears immediately
  useEffect(() => {
    if (!profile?.id || !selectedInquiry?.id) return;
    useMessagesReadStore
      .getState()
      .markSeen(profile.id, selectedInquiry.id, Math.max(Date.now(), selectedInquiry.updatedAt ?? 0));
  }, [profile?.id, selectedInquiry?.id, selectedInquiry?.updatedAt]);
  const sellingCount = useMemo(
    () => allInquiries.filter((i) => i.sellerId === profile?.id).length,
    [allInquiries, profile?.id]
  );
  const buyingCount = useMemo(
    () => allInquiries.filter((i) => i.buyerId === profile?.id).length,
    [allInquiries, profile?.id]
  );

  const filteredInquiries = useMemo(() => {
    if (roleFilter === 'selling') return allInquiries.filter((i) => i.sellerId === profile?.id);
    if (roleFilter === 'buying') return allInquiries.filter((i) => i.buyerId === profile?.id);
    return allInquiries;
  }, [allInquiries, roleFilter, profile?.id]);

  if (isGuest || !profile) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Sign in for Messages Center"
          body="Buyer and seller Marketplace chats are private to registered neighbours."
          icon={<MessageSquare size={24} color={colors.primary} />}
          actionLabel="Sign in"
          onAction={() => void guardAction('marketplace', 'MessagesCenter')}
        />
      </View>
    );
  }

  const handleSendReply = async () => {
    const trimmed = replyText.trim();
    if (!selectedInquiry || !trimmed || sending) return;

    const inquiryId = selectedInquiry.id;
    const msgKey = ['inquiryMessages', inquiryId] as const;
    const inqKey = ['marketplaceInquiries', profile.id] as const;
    const now = Date.now();
    const optimisticId = `optimistic_${now}`;
    const optimisticMsg: MarketplaceInquiryMessage = {
      id: optimisticId,
      inquiryId,
      senderId: profile.id,
      senderName: profile.displayName || 'You',
      body: trimmed,
      createdAt: now,
    };

    const previousMessages = queryClient.getQueryData<MarketplaceInquiryMessage[]>(msgKey);
    const previousInquiries = queryClient.getQueryData<MarketplaceInquiry[]>(inqKey);

    setFeedback('');
    setReplyText('');
    queryClient.setQueryData<MarketplaceInquiryMessage[]>(msgKey, (prev) => [
      ...(prev ?? []),
      optimisticMsg,
    ]);
    queryClient.setQueryData<MarketplaceInquiry[]>(inqKey, (prev) =>
      prev
        ? prev.map((inq) =>
            inq.id === inquiryId
              ? { ...inq, lastMessage: trimmed, lastMessageAt: now }
              : inq
          )
        : prev
    );

    setSending(true);
    try {
      const saved = await replyToMarketplaceInquiryMobile(inquiryId, profile, trimmed);
      queryClient.setQueryData<MarketplaceInquiryMessage[]>(msgKey, (prev) =>
        (prev ?? []).map((m) => (m.id === optimisticId ? saved : m))
      );
    } catch (err) {
      queryClient.setQueryData(msgKey, previousMessages);
      queryClient.setQueryData(inqKey, previousInquiries);
      setReplyText(trimmed);
      setFeedback(getFriendlyErrorMessage(err, 'Unable to send reply.'));
    } finally {
      setSending(false);
    }
  };

  if (!selectedInquiry && requestedListingId && pendingListingQuery.data && pendingListingQuery.data.sellerId !== profile.id) {
    const pendingListing = pendingListingQuery.data;
    const handleStartConversation = async () => {
      if (!newInquiryText.trim() || sending) return;
      setSending(true);
      setFeedback('');
      try {
        const created = await sendMarketplaceInquiryMobile(pendingListing, profile, newInquiryText);
        setSelectedInquiry(created);
        void queryClient.invalidateQueries({ queryKey: ['marketplaceInquiries', profile.id] });
      } catch (err) {
        setFeedback(getFriendlyErrorMessage(err, 'Unable to send message.'));
      } finally {
        setSending(false);
      }
    };

    return (
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior={keyboardBehavior}
        keyboardVerticalOffset={keyboardVerticalOffset}
      >
        <View
          style={[
            styles.chatHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.md,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
              {pendingListing.title}
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
              New inquiry · {pendingListing.sellerSnapshot.displayName || 'Seller'}
            </Text>
          </View>
          <AppButton
            title="Listing"
            variant="outline"
            size="sm"
            onPress={() =>
              navigation.navigate('MarketplaceListingDetail', {
                listingId: pendingListing.id,
              })
            }
          />
        </View>
        <View style={[styles.container, { padding: spacing.lg, justifyContent: 'center' }]}>
          <EmptyState
            title={`Message ${pendingListing.sellerSnapshot.displayName || 'Seller'}`}
            body={`Ask about "${pendingListing.title}" below to start this conversation.`}
            icon={<MessageSquare size={24} color={colors.primary} />}
          />
        </View>
        {feedback ? (
          <Text style={[typography.caption, { color: colors.error, paddingHorizontal: spacing.lg, paddingBottom: 4 }]}>
            {feedback}
          </Text>
        ) : null}
        <View
          style={[
            styles.composerRow,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingHorizontal: spacing.md,
              paddingTop: spacing.sm,
              paddingBottom: composerPaddingBottom,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <AppInput
              value={newInquiryText}
              onChangeText={setNewInquiryText}
              placeholder="Hi! Is this item still available?"
              maxLength={1000}
            />
          </View>
          <AppButton
            title={sending ? '...' : 'Send'}
            size="sm"
            loading={sending}
            leftIcon={<Send size={14} color={colors.onPrimary} />}
            onPress={() => void handleStartConversation()}
          />
        </View>
      </KeyboardAvoidingView>
    );
  }

  if (selectedInquiry) {
    const isSeller = selectedInquiry.sellerId === profile.id;
    const peerLabel = isSeller
      ? selectedInquiry.buyerSnapshot.displayName
      : selectedInquiry.sellerSnapshot.displayName || 'Seller';
    const messages = messagesQuery.data ?? [];

    return (
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior={keyboardBehavior}
        keyboardVerticalOffset={keyboardVerticalOffset}
      >
        <View
          style={[
            styles.chatHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.md,
            },
          ]}
        >
          <Pressable
            onPress={() => setSelectedInquiry(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Back to conversations"
            style={{ marginRight: spacing.sm }}
          >
            <ArrowLeft size={20} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[typography.h3, { color: colors.textPrimary }]} numberOfLines={1}>
              {selectedInquiry.listingTitle}
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
              {isSeller ? 'Buyer inquiry' : 'Your inquiry'} · {peerLabel}
            </Text>
          </View>
          <AppButton
            title="Listing"
            variant="outline"
            size="sm"
            onPress={() =>
              navigation.navigate('MarketplaceListingDetail', {
                listingId: selectedInquiry.listingId,
                inquiryId: selectedInquiry.id,
              })
            }
          />
        </View>

        <ScrollView
          style={styles.container}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.sm }}
          refreshControl={
            <RefreshControl
              refreshing={messagesQuery.isRefetching}
              onRefresh={() => void messagesQuery.refetch()}
              tintColor={colors.primary}
            />
          }
        >
          {messagesQuery.isLoading ? (
            <LoadingSkeleton count={3} />
          ) : messages.length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xl }]}>
              No messages yet. Say hello below!
            </Text>
          ) : (
            messages.map((msg) => {
              const mine = msg.senderId === profile.id;
              return (
                <View
                  key={msg.id}
                  style={[
                    styles.bubble,
                    {
                      alignSelf: mine ? 'flex-end' : 'flex-start',
                      backgroundColor: mine ? colors.primaryLight : colors.surface,
                      borderColor: mine ? colors.primary : colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                >
                  <Text style={[typography.caption, { color: colors.textSecondary, fontWeight: '700' }]}>
                    {msg.senderName}
                  </Text>
                  <Text style={[typography.body, { color: colors.textPrimary, marginTop: 2 }]}>
                    {msg.body}
                  </Text>
                  <Text style={[typography.caption, { color: colors.textSecondary, alignSelf: 'flex-end', marginTop: 4 }]}>
                    {formatRelativeTime(msg.createdAt)}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        {feedback ? (
          <Text style={[typography.caption, { color: colors.error, paddingHorizontal: spacing.lg, paddingBottom: 4 }]}>
            {feedback}
          </Text>
        ) : null}

        <View
          style={[
            styles.composerRow,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingHorizontal: spacing.md,
              paddingTop: spacing.sm,
              paddingBottom: composerPaddingBottom,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <AppInput
              value={replyText}
              onChangeText={setReplyText}
              placeholder="Write a reply..."
              maxLength={1000}
            />
          </View>
          <AppButton
            title={sending ? '...' : 'Send'}
            size="sm"
            loading={sending}
            leftIcon={<Send size={14} color={colors.onPrimary} />}
            onPress={() => void handleSendReply()}
          />
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing.lg,
        gap: spacing.md,
        paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.lg,
      }}
      refreshControl={
        <RefreshControl
          refreshing={inquiriesQuery.isRefetching}
          onRefresh={() => void inquiriesQuery.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <CategoryChip
          label={`All (${allInquiries.length})`}
          selected={roleFilter === 'all'}
          onPress={() => setRoleFilter('all')}
        />
        <CategoryChip
          label={`Selling (${sellingCount})`}
          selected={roleFilter === 'selling'}
          onPress={() => setRoleFilter('selling')}
        />
        <CategoryChip
          label={`Buying (${buyingCount})`}
          selected={roleFilter === 'buying'}
          onPress={() => setRoleFilter('buying')}
        />
      </ScrollView>

      {inquiriesQuery.isLoading ? (
        <LoadingSkeleton count={4} />
      ) : filteredInquiries.length === 0 ? (
        <EmptyState
          title="No messages yet"
          body="Start a conversation from any Marketplace listing and it will show up here."
          icon={<MessageSquare size={24} color={colors.primary} />}
          actionLabel="Browse Marketplace"
          onAction={() => navigation.navigate('MainTabs', { screen: 'MarketplaceTab' })}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {filteredInquiries.map((inq) => {
            const isSeller = inq.sellerId === profile.id;
            const isOpen = inq.status === 'open';
            return (
              <Pressable
                key={inq.id}
                onPress={() => setSelectedInquiry(inq)}
                style={[
                  styles.threadCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: isOpen ? colors.primary : colors.border,
                    borderRadius: radii.card,
                    padding: spacing.md,
                  },
                ]}
              >
                <View style={styles.threadHeader}>
                  <Text style={[typography.h3, { color: colors.textPrimary, flex: 1 }]} numberOfLines={1}>
                    {inq.listingTitle}
                  </Text>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {inq.lastMessageAt ? formatRelativeTime(inq.lastMessageAt) : ''}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <StatusPill
                    label={isSeller ? 'Selling' : 'Buying'}
                    tone={isSeller ? 'warning' : 'brand'}
                  />
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {isSeller ? inq.buyerSnapshot.displayName : inq.sellerSnapshot.displayName || 'Seller'}
                  </Text>
                  {isOpen ? (
                    <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
                  ) : null}
                </View>
                <Text
                  style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}
                  numberOfLines={2}
                >
                  {inq.lastMessage || 'No messages yet'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  threadCard: { borderWidth: 1, gap: 4 },
  threadHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 'auto' },
  chatHeader: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  bubble: { maxWidth: '82%', borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1 },
});
