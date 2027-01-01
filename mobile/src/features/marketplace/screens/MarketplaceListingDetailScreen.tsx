import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getFriendlyErrorMessage } from '../../../services/errorHandler';
import { Flag, Heart, MessageCircle, Trash2 } from 'lucide-react-native';
import {
  formatINR,
  formatIndianDate,
  formatRelativeTime,
  getMarketplaceDiscountPercent,
  isMarketplaceListingExpired,
} from '../../../shared';
import {
  AppButton,
  AppInput,
  CachedImage,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  MarketplaceListingPlaceholder,
  StatusPill,
  useTheme,
} from '../../../design-system';
import type { RootStackParamList } from '../../../navigation/types';
import { useAuth } from '../../auth/context/AuthContext';
import {
  deleteMarketplaceListingMobile,
  fetchInquiryMessagesMobile,
  fetchListingInquiriesForUserMobile,
  fetchMarketplaceListingById,
  fetchSavedListingIdsMobile,
  renewMarketplaceListingMobile,
  replyToMarketplaceInquiryMobile,
  reportMarketplaceListingMobile,
  sendMarketplaceInquiryMobile,
  toggleSavedListingMobile,
  updateMarketplaceListingStatusMobile,
} from '../services/marketplaceService';

export function MarketplaceListingDetailScreen(): React.JSX.Element {
  const route = useRoute<RouteProp<RootStackParamList, 'MarketplaceListingDetail'>>();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { colors, radii, spacing, typography } = useTheme();
  const { profile, isGuest, guardAction } = useAuth();
  const { listingId, inquiryId: requestedInquiryId } = route.params;

  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [inquiryOpen, setInquiryOpen] = useState(Boolean(requestedInquiryId));
  const [selectedSellerInquiryId, setSelectedSellerInquiryId] = useState<string>(
    requestedInquiryId ?? ''
  );
  const [inquiryText, setInquiryText] = useState('Hi! Is this item still available?');
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const listingQuery = useQuery({
    queryKey: ['marketplaceListing', listingId],
    queryFn: () => fetchMarketplaceListingById(listingId),
  });

  const savedIdsQuery = useQuery({
    queryKey: ['savedListings', profile?.id ?? 'guest'],
    enabled: Boolean(profile?.id && !isGuest),
    queryFn: () => fetchSavedListingIdsMobile(profile!.id),
  });

  const isSeller = Boolean(
    profile?.id && listingQuery.data && listingQuery.data.sellerId === profile.id
  );

  const sellerInquiriesQuery = useQuery({
    queryKey: ['marketplaceListingInquiries', listingId, profile?.id ?? 'guest'],
    enabled: Boolean(profile?.id && !isGuest && isSeller),
    queryFn: () => fetchListingInquiriesForUserMobile(profile!.id, listingId),
  });

  useEffect(() => {
    const threads = sellerInquiriesQuery.data ?? [];
    if (!threads.length) return;
    if (requestedInquiryId && threads.some((t) => t.id === requestedInquiryId)) {
      setSelectedSellerInquiryId(requestedInquiryId);
      return;
    }
    if (!selectedSellerInquiryId || !threads.some((t) => t.id === selectedSellerInquiryId)) {
      setSelectedSellerInquiryId(threads[0]!.id);
    }
  }, [requestedInquiryId, selectedSellerInquiryId, sellerInquiriesQuery.data]);

  const activeThreadId = isSeller
    ? selectedSellerInquiryId
    : profile?.id && listingQuery.data
      ? requestedInquiryId || `inq_${listingQuery.data.id}_${profile.id}`.slice(0, 128)
      : '';

  const messagesQuery = useQuery({
    queryKey: ['marketplaceInquiryMessages', activeThreadId],
    enabled: Boolean(activeThreadId && (isSeller || inquiryOpen)),
    queryFn: () => fetchInquiryMessagesMobile(activeThreadId),
  });

  if (listingQuery.isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <LoadingSkeleton count={2} />
      </View>
    );
  }

  if (listingQuery.isError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <ErrorState
          title="Could not open listing"
          body={
            listingQuery.error
              ? getFriendlyErrorMessage(listingQuery.error, 'Could not load this listing.')
              : 'Unable to load listing details right now.'
          }
          onRetry={() => void listingQuery.refetch()}
        />
      </View>
    );
  }

  const listing = listingQuery.data;
  if (!listing) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' }]}>
        <EmptyState
          title="Listing unavailable"
          body="This item may have been removed or sold."
        />
      </View>
    );
  }

  const isSaved = (savedIdsQuery.data ?? []).includes(listing.id);
  const discountPct = getMarketplaceDiscountPercent(listing);
  const expired = isMarketplaceListingExpired(listing);
  const mediaList = listing.media ?? [];
  const activePhoto = mediaList[selectedPhotoIdx]?.url ?? mediaList[0]?.url ?? null;

  const handleToggleSave = async () => {
    if (!guardAction('bookmark', 'MarketplaceListingDetail') || !profile?.id) return;
    const uid = profile.id;
    const wasSaved = isSaved;
    const prev = queryClient.getQueryData<string[]>(['savedListings', uid]) ?? [];
    const next = wasSaved
      ? prev.filter((id) => id !== listing.id)
      : Array.from(new Set([...prev, listing.id]));
    queryClient.setQueryData<string[]>(['savedListings', uid], next);
    try {
      await toggleSavedListingMobile(uid, listing.id, wasSaved);
    } catch {
      queryClient.setQueryData<string[]>(['savedListings', uid], prev);
    }
  };

  const handleSendInquiry = async () => {
    if (!guardAction('marketplace', 'MarketplaceListingDetail') || !profile) return;
    setSending(true);
    setStatusMessage('');
    try {
      const result = await sendMarketplaceInquiryMobile(listing, profile, inquiryText);
      setInquiryText('');
      setInquiryOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['marketplaceInquiries'] });
      navigation.navigate('MessagesCenter', { inquiryId: result.id });
    } catch (err) {
      setStatusMessage(getFriendlyErrorMessage(err, 'Unable to send message.'));
    } finally {
      setSending(false);
    }
  };

  const handleSendSellerReply = async () => {
    if (!guardAction('marketplace', 'MarketplaceListingDetail') || !profile || !activeThreadId) return;
    setSending(true);
    setStatusMessage('');
    try {
      await replyToMarketplaceInquiryMobile(activeThreadId, profile, replyText);
      setReplyText('');
      setStatusMessage('Reply sent.');
      await Promise.all([messagesQuery.refetch(), sellerInquiriesQuery.refetch()]);
      void queryClient.invalidateQueries({ queryKey: ['marketplaceInquiries'] });
    } catch (err) {
      setStatusMessage(getFriendlyErrorMessage(err, 'Unable to send reply.'));
    } finally {
      setSending(false);
    }
  };

  const handleSellerStatus = async (status: 'reserved' | 'sold') => {
    await updateMarketplaceListingStatusMobile(listing.id, status);
    await listingQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['marketplaceListings'] });
  };

  const handleRenew = async () => {
    await renewMarketplaceListingMobile(listing.id);
    setStatusMessage('Listing renewed for 30 days.');
    await listingQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['marketplaceListings'] });
  };

  const handleDelete = () => {
    Alert.alert('Delete listing?', 'This permanently removes your Marketplace listing.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteMarketplaceListingMobile(listing.id).then(() => {
            void queryClient.invalidateQueries({ queryKey: ['marketplaceListings'] });
            navigation.goBack();
          });
        },
      },
    ]);
  };

  const handleReport = async () => {
    const uid = profile?.id;
    if (!uid) {
      void guardAction('report_content', 'MarketplaceListingDetail');
      return;
    }
    await reportMarketplaceListingMobile({
      reporterId: uid,
      listingId: listing.id,
      reason: 'inappropriate_media',
      details: `Reported Marketplace listing: ${listing.title}`,
    });
    setStatusMessage('Listing reported for moderation.');
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl }}
    >
      <View
        style={[
          styles.heroMedia,
          { backgroundColor: colors.surfaceMuted, borderRadius: radii.lg },
        ]}
      >
        {activePhoto ? (
          <CachedImage uri={activePhoto} recyclingKey={listing.id} style={styles.heroImg} />
        ) : (
          <MarketplaceListingPlaceholder
            category={listing.category}
            isFree={listing.isFree}
            size="hero"
          />
        )}
      </View>

      {mediaList.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {mediaList.map((m, idx) => (
            <Pressable
              key={m.mediaId}
              onPress={() => setSelectedPhotoIdx(idx)}
              style={[
                styles.thumbBtn,
                {
                  borderColor: selectedPhotoIdx === idx ? colors.primary : colors.border,
                  borderRadius: radii.md,
                },
              ]}
            >
              <CachedImage uri={m.thumbUrl ?? m.url} style={styles.thumbImg} />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.badgeRow}>
        <StatusPill label={listing.category.replace(/_/g, ' ')} tone="brand" />
        {listing.condition ? <StatusPill label={listing.condition.replace(/_/g, ' ')} tone="neutral" /> : null}
        <StatusPill label={(expired ? 'expired' : listing.status).toUpperCase()} tone={expired ? 'warning' : 'neutral'} />
      </View>

      <View style={styles.priceRow}>
        <Text style={[typography.h1, { color: listing.isFree ? colors.success : colors.textPrimary }]}>
          {listing.isFree ? 'Free' : formatINR(listing.priceInr)}
        </Text>
        {discountPct > 0 && listing.originalPriceInr ? (
          <>
            <Text style={[typography.body, { color: colors.textSecondary, textDecorationLine: 'line-through' }]}>
              {formatINR(listing.originalPriceInr)}
            </Text>
            <StatusPill label={`Save ${discountPct}%`} tone="warning" />
          </>
        ) : null}
      </View>

      <Text style={[typography.h2, { color: colors.textPrimary }]}>{listing.title}</Text>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>
        Posted {formatRelativeTime(listing.createdAt)} in {listing.localitySnapshot?.name ?? 'Goa'}
        {listing.expiresAt ? ` · Expires ${formatIndianDate(listing.expiresAt)}` : ''}
      </Text>

      <Text style={[typography.body, { color: colors.textPrimary, lineHeight: 22 }]}>
        {listing.description}
      </Text>

      <Pressable
        onPress={() => navigation.navigate('UserProfile', { userId: listing.sellerId })}
        style={[
          styles.sellerCard,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md },
        ]}
      >
        <Text style={[typography.caption, { color: colors.textSecondary }]}>Seller</Text>
        <Text style={[typography.h3, { color: colors.primary }]}>
          {listing.sellerSnapshot?.displayName ?? 'Neighbour'}
        </Text>
      </Pressable>

      <View style={styles.actionsRow}>
        {!isSeller ? (
          <AppButton
            title="Contact Seller"
            leftIcon={<MessageCircle size={15} color={colors.onPrimary} />}
            onPress={() => {
              if (!guardAction('marketplace', 'MarketplaceListingDetail') || !profile?.id) return;
              const existingId = `inq_${listing.id}_${profile.id}`.slice(0, 128);
              navigation.navigate('MessagesCenter', {
                listingId: listing.id,
                inquiryId: existingId,
              });
            }}
          />
        ) : (
          <>
            {listing.status === 'active' ? (
              <>
                <AppButton title="Mark Reserved" variant="secondary" size="sm" onPress={() => void handleSellerStatus('reserved')} />
                <AppButton title="Mark Sold" variant="secondary" size="sm" onPress={() => void handleSellerStatus('sold')} />
              </>
            ) : (
              <AppButton title="Renew 30d" size="sm" onPress={() => void handleRenew()} />
            )}
            <AppButton
              title="Delete"
              variant="destructive"
              size="sm"
              leftIcon={<Trash2 size={14} color={colors.onPrimary} />}
              onPress={handleDelete}
            />
          </>
        )}

        <AppButton
          title={isSaved ? 'Saved' : 'Save'}
          variant="outline"
          size="sm"
          leftIcon={<Heart size={14} color={isSaved ? colors.error : colors.textPrimary} />}
          onPress={() => void handleToggleSave()}
        />

        <AppButton
          title="Report"
          variant="ghost"
          size="sm"
          leftIcon={<Flag size={14} color={colors.textSecondary} />}
          onPress={() => void handleReport()}
        />
      </View>

      {inquiryOpen && !isSeller ? (
        <View
          style={[
            styles.inquiryBox,
            { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
          ]}
        >
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            Message {listing.sellerSnapshot?.displayName ?? 'Seller'}
          </Text>
          {(messagesQuery.data ?? []).map((msg) => (
            <View key={msg.id} style={{ paddingVertical: 4 }}>
              <Text style={[typography.label, { color: colors.textPrimary }]}>
                {msg.senderName} · {formatRelativeTime(msg.createdAt)}
              </Text>
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>{msg.body}</Text>
            </View>
          ))}
          <AppInput
            value={inquiryText}
            onChangeText={setInquiryText}
            placeholder="Ask about availability, pickup, or condition..."
            multiline
          />
          <AppButton
            title={sending ? 'Sending...' : 'Send Message'}
            loading={sending}
            onPress={() => void handleSendInquiry()}
          />
        </View>
      ) : null}

      {isSeller ? (
        <View
          style={[
            styles.inquiryBox,
            { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
          ]}
        >
          <Text style={[typography.h3, { color: colors.textPrimary }]}>
            Buyer Messages ({(sellerInquiriesQuery.data ?? []).length})
          </Text>
          {(sellerInquiriesQuery.data ?? []).length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              No buyers have messaged about this listing yet.
            </Text>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {(sellerInquiriesQuery.data ?? []).map((inq) => {
                  const selected = activeThreadId === inq.id;
                  return (
                    <Pressable
                      key={inq.id}
                      onPress={() => setSelectedSellerInquiryId(inq.id)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? colors.primaryLight : colors.background,
                      }}
                    >
                      <Text style={[typography.label, { color: selected ? colors.primaryDark : colors.textPrimary }]}>
                        {inq.buyerSnapshot?.displayName ?? 'Buyer'}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              {(messagesQuery.data ?? []).map((msg) => (
                <View key={msg.id} style={{ paddingVertical: 4 }}>
                  <Text style={[typography.label, { color: colors.textPrimary }]}>
                    {msg.senderName} · {formatRelativeTime(msg.createdAt)}
                  </Text>
                  <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>{msg.body}</Text>
                </View>
              ))}
              <AppInput
                value={replyText}
                onChangeText={setReplyText}
                placeholder="Write a reply to buyer..."
                multiline
              />
              <AppButton
                title={sending ? 'Sending...' : 'Send Reply'}
                loading={sending}
                disabled={sending || !replyText.trim()}
                onPress={() => void handleSendSellerReply()}
              />
            </>
          )}
        </View>
      ) : null}

      {statusMessage ? (
        <Text style={[typography.bodySmall, { color: colors.primaryDark }]}>{statusMessage}</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroMedia: {
    width: '100%',
    aspectRatio: 4 / 3,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroImg: { width: '100%', height: '100%' },
  thumbBtn: { width: 58, height: 58, borderWidth: 2, overflow: 'hidden' },
  thumbImg: { width: '100%', height: '100%' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  sellerCard: { borderWidth: 1, gap: 2 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inquiryBox: { borderWidth: 1 },
});
