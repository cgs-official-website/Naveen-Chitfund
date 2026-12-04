import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Dimensions,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../core/theme/ThemeProvider';
import { useBreakpoint } from '../../core/responsive/useBreakpoint';
import { Card } from '../../core/components/Card';
import { Button } from '../../core/components/Button';
import { Alert } from '../../core/components/CustomAlertModal';
import { BidDial } from '../../core/components/BidDial';
import { ReverseBidSlider } from '../../core/components/ReverseBidSlider';
import { useAppStore } from '../../store/useAppStore';
import {
  subscribeSocketStatus,
  getAuctionSocket,
  joinAuctionRoom,
  leaveAuctionRoom,
} from '../../core/networking/socketClient';
import {
  Wifi,
  WifiOff,
  Users,
  Clock,
  Send,
  TrendingDown,
  CheckCircle2,
  RefreshCw,
  Coins,
  Gavel,
  ShieldCheck,
  Award,
  History as HistoryIcon,
  Ticket as TicketIcon,
  X,
  Calendar,
} from 'lucide-react-native';

const { width } = Dimensions.get('window');

export const LiveAuctionScreen = () => {
  const { theme, typography, isDark } = useTheme();
  const { isTablet } = useBreakpoint();
  const {
    currentAuction,
    activeTicket,
    activeTicketLoading,
    applyForAuctionTicket,
    claimAuctionTicket,
    fetchMyAuctionTicket,
    submitBid,
    applyIncomingBid,
    closeCurrentAuction,
    fetchAuctionState,
    fetchCurrentAuction,
    activeChits,
    userAuctionHistory,
    userAuctionHistoryLoading,
    fetchUserAuctionHistory,
    fetchAuctionBidsDetail,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState('live'); // 'live' | 'history'
  const [socketStatus, setSocketStatus] = useState('connected');
  const [ticketError, setTicketError] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(
    currentAuction ? currentAuction.remaining_seconds : 300
  );
  const [selectedBidPct, setSelectedBidPct] = useState(
    currentAuction
      ? Math.max(
        Number(currentAuction.foreman_commission_pct || 5.0),
        (currentAuction.current_lowest_bid_pct || 0) > 0
          ? Number((currentAuction.current_lowest_bid_pct + 0.5).toFixed(1))
          : Number(currentAuction.foreman_commission_pct || 5.0)
      )
      : 5.0
  );
  const [bidSuccessMessage, setBidSuccessMessage] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [historyDetail, setHistoryDetail] = useState(null); // { item, loading, auction, bids, error }

  // Past-month winners (SB / PS) may WATCH the live auction but can never bid or apply for a ticket.
  const isSpectatorOnly = Boolean(
    currentAuction &&
    (currentAuction.can_bid === false ||
      currentAuction.my_subscriber_status === 'SB' ||
      currentAuction.my_subscriber_status === 'PS' ||
      activeChits?.some(
        (c) =>
          c.chit_group_id === currentAuction.chit_group_id &&
          (c.subscriber_status === 'SB' || c.subscriber_status === 'PS')
      ))
  );

  const openHistoryDetail = async (item) => {
    setHistoryDetail({ item, loading: true, auction: null, bids: [], error: null });
    const res = await fetchAuctionBidsDetail(item.auction_id);
    if (res.success) {
      setHistoryDetail({ item, loading: false, auction: res.data.auction, bids: res.data.bids, error: null });
    } else {
      setHistoryDetail({ item, loading: false, auction: null, bids: [], error: res.error });
    }
  };

  const formatTimeOnly = (isoString) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    } catch {
      return '';
    }
  };

  useEffect(() => {
    fetchCurrentAuction();
    fetchUserAuctionHistory();
  }, [fetchCurrentAuction, fetchUserAuctionHistory]);

  useEffect(() => {
    if (currentAuction?.id) {
      if (!isSpectatorOnly) fetchMyAuctionTicket(currentAuction.id);
      fetchUserAuctionHistory();
    }
  }, [currentAuction?.id, isSpectatorOnly, fetchMyAuctionTicket, fetchUserAuctionHistory]);

  // Sync state and compute dynamic remaining seconds from timing metadata
  useEffect(() => {
    if (currentAuction) {
      if (currentAuction.status === 'IN_PROGRESS') {
        // Server-calculated remaining time (from the DB start stamp). 0 = window over, never restart.
        setRemainingSeconds(Math.max(0, Number(currentAuction.remaining_seconds || 0)));
      } else if (currentAuction.status === 'SCHEDULED' && currentAuction.scheduled_at) {
        const schedMs = new Date(currentAuction.scheduled_at).getTime();
        const untilStart = Math.max(0, Math.floor((schedMs - Date.now()) / 1000));
        setRemainingSeconds(untilStart);
      } else if (currentAuction.status === 'CLOSED' || currentAuction.status === 'CANCELLED') {
        setRemainingSeconds(0);
      }

      if (currentAuction.current_lowest_bid_pct !== undefined) {
        const floorPct = Number(currentAuction.foreman_commission_pct || 5.0);
        const nextPct =
          currentAuction.current_lowest_bid_pct > 0
            ? Number((currentAuction.current_lowest_bid_pct + 0.5).toFixed(1))
            : floorPct;
        setSelectedBidPct(Math.min(40, Math.max(floorPct, nextPct)));
      }
    }
  }, [currentAuction?.id, currentAuction?.status, currentAuction?.started_at, currentAuction?.remaining_seconds]);

  useEffect(() => {
    const unsubscribe = subscribeSocketStatus((status) => {
      setSocketStatus(status);
    });

    const s = getAuctionSocket();
    const handleGlobalStart = () => {
      fetchCurrentAuction();
    };

    s.on('auction_started', handleGlobalStart);
    s.on('auction:started', handleGlobalStart);

    return () => {
      unsubscribe();
      s.off('auction_started', handleGlobalStart);
      s.off('auction:started', handleGlobalStart);
    };
  }, [fetchCurrentAuction]);

  useEffect(() => {
    if (!currentAuction?.id) return;
    joinAuctionRoom(currentAuction.id);
    fetchAuctionState(currentAuction.id);

    const s = getAuctionSocket();
    const handleBidEvent = (data) => {
      if (data && (data.auctionId === currentAuction.id || !data.auctionId)) {
        applyIncomingBid(data);
      }
    };
    const handleCloseEvent = (data) => {
      if (data && (data.auctionId === currentAuction.id || !data.auctionId)) {
        closeCurrentAuction(data); // also handles { cancelled: true } (no bids)
        setRemainingSeconds(0);
        fetchUserAuctionHistory();
      }
    };

    const handleStartEvent = (data) => {
      useAppStore.setState((state) => ({
        currentAuction: state.currentAuction ? { ...state.currentAuction, status: 'IN_PROGRESS' } : null,
      }));
      fetchCurrentAuction();
      if (currentAuction?.id) {
        fetchAuctionState(currentAuction.id);
      }
    };

    const handleTicketApproved = (data) => {
      const currentUserId = useAppStore.getState().user?.id;
      fetchMyAuctionTicket(currentAuction.id);
      if (data && (!data.userId || data.userId === currentUserId) && (data.auctionId === currentAuction?.id || !data.auctionId)) {
        useAppStore.setState((state) => ({
          activeTicket: {
            ...(state.activeTicket || {}),
            id: data.ticketId || state.activeTicket?.id,
            ticket_code: data.ticketCode || state.activeTicket?.ticket_code,
            status: 'ACTIVE',
          },
        }));
        Alert.alert(
          'Auction Token Approved! 🎉',
          `Your bidding token ${data.ticketCode || ''} has been approved by the Superadmin. You can now participate in live reverse auction bidding!`
        );
      }
    };
    const handleTicketRejected = (data) => {
      if (data && (data.auctionId === currentAuction?.id || !data.auctionId)) {
        useAppStore.setState((state) => ({
          activeTicket: {
            ...(state.activeTicket || {}),
            status: 'REJECTED',
          },
        }));
        if (currentAuction?.id) {
          fetchMyAuctionTicket(currentAuction.id);
        }
        fetchUserAuctionHistory();
        Alert.alert(
          'Token Application Denied',
          'Your ticket application was not approved by the Superadmin for this auction.'
        );
      }
    };

    s.on('bid_placed', handleBidEvent);
    s.on('auction:bid', handleBidEvent);
    s.on('auction_closed', handleCloseEvent);
    s.on('auction:closed', handleCloseEvent);
    s.on('auction_started', handleStartEvent);
    s.on('auction:started', handleStartEvent);
    s.on('auction:ticket_approved', handleTicketApproved);
    s.on('auction:ticket_rejected', handleTicketRejected);

    return () => {
      s.off('bid_placed', handleBidEvent);
      s.off('auction:bid', handleBidEvent);
      s.off('auction_closed', handleCloseEvent);
      s.off('auction:closed', handleCloseEvent);
      s.off('auction_started', handleStartEvent);
      s.off('auction:started', handleStartEvent);
      s.off('auction:ticket_approved', handleTicketApproved);
      s.off('auction:ticket_rejected', handleTicketRejected);
      leaveAuctionRoom(currentAuction.id);
    };
  }, [currentAuction?.id, fetchMyAuctionTicket, fetchUserAuctionHistory]);

  useEffect(() => {
    if (currentAuction) {
      const minFloor = Math.max(
        Number(currentAuction.foreman_commission_pct || 5.0),
        (currentAuction.current_lowest_bid_pct || 0) > 0
          ? Number((currentAuction.current_lowest_bid_pct + 0.5).toFixed(1))
          : Number(currentAuction.foreman_commission_pct || 5.0)
      );
      setSelectedBidPct((prev) => (prev < minFloor ? minFloor : prev));
    }
  }, [currentAuction?.current_lowest_bid_pct, currentAuction?.foreman_commission_pct]);

  // While the ticket is not yet ACTIVE, keep checking the server so an approval from the web
  // unlocks bidding immediately (does not depend on the socket event arriving).
  useEffect(() => {
    if (!currentAuction?.id) return;
    if (currentAuction.status === 'CLOSED' || currentAuction.status === 'CANCELLED') return;
    if (isSpectatorOnly || activeTicket?.status === 'ACTIVE') return;
    const poll = setInterval(() => {
      fetchMyAuctionTicket(currentAuction.id);
    }, 3000);
    return () => clearInterval(poll);
  }, [currentAuction?.id, currentAuction?.status, activeTicket?.status, isSpectatorOnly, fetchMyAuctionTicket]);

  // Dynamic 1-second interval countdown
  useEffect(() => {
    if (!currentAuction) return;

    const interval = setInterval(() => {
      if (currentAuction.status === 'IN_PROGRESS') {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            // Timer finished: ask the server for the final result (closed / cancelled). No restart.
            fetchAuctionState(currentAuction.id);
            return 0;
          }
          return prev - 1;
        });
      } else if (currentAuction.status === 'SCHEDULED' && currentAuction.scheduled_at) {
        const schedMs = new Date(currentAuction.scheduled_at).getTime();
        const untilStart = Math.max(0, Math.floor((schedMs - Date.now()) / 1000));
        setRemainingSeconds(untilStart);
        if (untilStart <= 0) {
          fetchCurrentAuction();
        }
      }
    }, 1000);

    // While the window is over but the server has not finalised yet, poll for the result
    const finalizer = setInterval(() => {
      const st = useAppStore.getState().currentAuction;
      if (st && st.id === currentAuction.id && st.status === 'IN_PROGRESS' && st.remaining_seconds <= 0) {
        fetchAuctionState(st.id);
      }
    }, 4000);

    return () => {
      clearInterval(interval);
      clearInterval(finalizer);
    };
  }, [currentAuction?.id, currentAuction?.status, currentAuction?.scheduled_at, fetchAuctionState, fetchCurrentAuction]);

  if (!currentAuction && activeTab !== 'history') {
    const enrolledGroup = activeChits?.[0];
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: theme.surface.base }]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.tabBarContainer, { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}>
          <TouchableOpacity
            onPress={() => setActiveTab('live')}
            style={[styles.tabButton, activeTab === 'live' && { backgroundColor: theme.maroon.primary }]}
          >
            <Gavel size={14} color={activeTab === 'live' ? '#FFFFFF' : theme.text.secondary} />
            <Text style={[typography.caption, { color: activeTab === 'live' ? '#FFFFFF' : theme.text.secondary, fontWeight: '700', marginLeft: 6 }]}>
              Live Auction
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setActiveTab('history');
              fetchUserAuctionHistory();
            }}
            style={[styles.tabButton, activeTab === 'history' && { backgroundColor: theme.maroon.primary }]}
          >
            <HistoryIcon size={14} color={activeTab === 'history' ? '#FFFFFF' : theme.text.secondary} />
            <Text style={[typography.caption, { color: activeTab === 'history' ? '#FFFFFF' : theme.text.secondary, fontWeight: '700', marginLeft: 6 }]}>
              My Ticket History
            </Text>
          </TouchableOpacity>
        </View>

        {enrolledGroup ? (
          <Card variant="goldAccent" style={[styles.closedCard, { marginTop: 10 }]}>
            <View style={[styles.emptyIconCircle, { backgroundColor: 'rgba(212, 175, 55, 0.15)' }]}>
              <Gavel size={32} color="#D4AF37" />
            </View>
            <Text style={[typography.h2, { color: theme.text.primary, marginTop: 12, fontSize: 18, textAlign: 'center' }]}>
              {enrolledGroup.chit_group_name}
            </Text>
            <Text style={[typography.bodyMedium, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, maxWidth: 320, lineHeight: 20 }]}>
              Monthly Reverse Auction session opens on the 15th at 05:30 PM.
            </Text>

            {/* Token Status / Apply card */}
            <View style={{ width: '100%', marginTop: 16 }}>
              {(enrolledGroup.subscriber_status === 'SB' || enrolledGroup.subscriber_status === 'PS') ? (
                <View style={{ padding: 12, borderRadius: 12, backgroundColor: 'rgba(99, 102, 241, 0.12)', borderWidth: 1, borderColor: 'rgba(99, 102, 241, 0.4)', flexDirection: 'row', alignItems: 'center' }}>
                  <Award size={18} color="#6366F1" />
                  <View style={{ marginLeft: 8, flex: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#6366F1' }}>
                      Spectator Mode · You already won an earlier month
                    </Text>
                    <Text style={{ fontSize: 10.5, color: theme.text.secondary, marginTop: 2, lineHeight: 16 }}>
                      You can join and watch every live auction in this group. Bidding is open to non-prized subscribers only.
                    </Text>
                  </View>
                </View>
              ) : activeTicket?.status === 'ACTIVE' ? (
                <View style={{ padding: 12, borderRadius: 12, backgroundColor: 'rgba(16, 185, 129, 0.12)', borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.4)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                    <ShieldCheck size={18} color="#10B981" />
                    <View style={{ marginLeft: 8, flex: 1 }}>
                      <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 12, fontWeight: '700', color: '#10B981' }}>
                        Token: {activeTicket.ticket_code}
                      </Text>
                      <Text style={{ fontSize: 10, color: theme.text.secondary, marginTop: 1 }}>
                        Ready for live bidding when auction starts.
                      </Text>
                    </View>
                  </View>
                  <View style={{ backgroundColor: 'rgba(16, 185, 129, 0.2)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#10B981', textTransform: 'uppercase' }}>
                      AUTHORIZED
                    </Text>
                  </View>
                </View>
              ) : activeTicket?.status === 'APPLIED' || activeTicket?.status === 'PENDING' ? (
                <View style={{ padding: 12, borderRadius: 12, backgroundColor: 'rgba(245, 158, 11, 0.12)', borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.4)' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Clock size={16} color="#F59E0B" />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#F59E0B', marginLeft: 6 }}>
                      Application Under Review by Superadmin
                    </Text>
                  </View>
                  <Text style={{ fontSize: 10.5, color: theme.text.secondary, marginTop: 4, lineHeight: 16 }}>
                    Your request has been dynamically sent to the Superadmin. Access and bidding dial will unlock immediately upon approval.
                  </Text>
                  <TouchableOpacity
                    onPress={() => fetchCurrentAuction()}
                    style={{ alignSelf: 'flex-start', marginTop: 8, flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingHorizontal: 8, backgroundColor: 'rgba(245, 158, 11, 0.2)', borderRadius: 6 }}
                  >
                    <RefreshCw size={12} color="#F59E0B" />
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#F59E0B', marginLeft: 4 }}>Check Approval Status</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ padding: 14, borderRadius: 12, backgroundColor: 'rgba(212, 175, 55, 0.08)', borderWidth: 1, borderColor: 'rgba(212, 175, 55, 0.35)' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <TicketIcon size={16} color="#D4AF37" />
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#D4AF37', marginLeft: 6 }}>
                      Apply for Auction Participation Token
                    </Text>
                  </View>
                  <Text style={{ fontSize: 10.5, color: theme.text.secondary, marginTop: 4, lineHeight: 16 }}>
                    In accordance with regulatory norms, an approved bidding token is required to bid in this month's reverse auction.
                  </Text>
                  <Button
                    title={activeTicketLoading ? 'Submitting Application...' : 'Apply for Auction Token'}
                    variant="primary"
                    loading={activeTicketLoading}
                    onPress={async () => {
                      setTicketError(null);
                      await fetchCurrentAuction();
                      const current = useAppStore.getState().currentAuction;
                      if (current?.id) {
                        const res = await applyForAuctionTicket(current.id);
                        if (!res.success) {
                          Alert.alert('Application Failed', res.error || 'Could not submit token application');
                        }
                      } else {
                        Alert.alert('Notice', 'Auction schedule is being synchronized with Foreman. Please retry in a moment.');
                      }
                    }}
                    style={{ marginTop: 12 }}
                  />
                </View>
              )}
            </View>

            <View style={[styles.statutoryNotice, { backgroundColor: theme.surface.cardSubtle, borderColor: theme.surface.border, marginTop: 16 }]}>
              <ShieldCheck size={16} color="#D4AF37" />
              <Text style={[typography.caption, { color: theme.text.secondary, marginLeft: 8, flex: 1 }]}>
                Section 14 of Chit Funds Act 1982: Maximum statutory discount is capped at 40%.
              </Text>
            </View>
          </Card>
        ) : (
          <View style={[styles.emptyContainer, { backgroundColor: theme.surface.base }]}>
            <View style={[styles.emptyIconCircle, { backgroundColor: 'rgba(212, 175, 55, 0.15)' }]}>
              <Gavel size={36} color="#D4AF37" />
            </View>
            <Text style={[typography.h2, { color: theme.text.primary, marginTop: 16, fontSize: 20 }]}>
              No Live Auction in Progress
            </Text>
            <Text style={[typography.bodyMedium, { color: theme.text.secondary, textAlign: 'center', marginTop: 6, maxWidth: 300, lineHeight: 20 }]}>
              Scheduled auctions open promptly on the 15th of every month at 05:30 PM for all registered group members.
            </Text>
            <View style={[styles.statutoryNotice, { backgroundColor: theme.surface.cardSubtle, borderColor: theme.surface.border }]}>
              <ShieldCheck size={16} color="#D4AF37" />
              <Text style={[typography.caption, { color: theme.text.secondary, marginLeft: 8, flex: 1 }]}>
                Section 14 of Chit Funds Act 1982: Maximum statutory discount is capped at 40%.
              </Text>
            </View>
          </View>
        )}
      </ScrollView>
    );
  }

  const handlePlaceBid = async () => {
    if (isSpectatorOnly) {
      Alert.alert('View Only', 'You already won an earlier month. You can watch the live auction, but you cannot bid.');
      return;
    }
    const minFloor = Math.max(
      Number(currentAuction?.foreman_commission_pct || 5.0),
      (currentAuction?.current_lowest_bid_pct || 0) > 0
        ? Number((currentAuction.current_lowest_bid_pct + 0.5).toFixed(1))
        : Number(currentAuction?.foreman_commission_pct || 5.0)
    );

    if (selectedBidPct < minFloor) {
      Alert.alert(
        'Bid Below Minimum',
        `Under Section 21 of the Chit Funds Act, discount bids cannot be less than the minimum foreman commission of ${minFloor}%.`
      );
      return;
    }

    if (currentAuction.current_lowest_bid_pct > 0 && selectedBidPct <= currentAuction.current_lowest_bid_pct) {
      Alert.alert(
        'Invalid Bid',
        `Your discount bid must strictly exceed the current highest discount of ${currentAuction.current_lowest_bid_pct}%.`
      );
      return;
    }
    if (selectedBidPct > 40) {
      Alert.alert(
        'Statutory Cap Exceeded',
        'Under § 14 of the Chit Funds Act 1982, discount bids cannot exceed 40% of the chit value.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitBid(selectedBidPct);
      if (res?.success) {
        setBidSuccessMessage(`Bid of ${selectedBidPct.toFixed(1)}% submitted successfully!`);
        setTimeout(() => setBidSuccessMessage(null), 3000);
        setSelectedBidPct(Math.min(40, Number((selectedBidPct + 0.5).toFixed(1))));
      } else {
        Alert.alert('Bid Rejected', res?.error || 'Could not place bid');
      }
    } catch (err) {
      Alert.alert('Bid Rejected', err?.message || 'An unexpected error occurred while placing bid.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isAuctionLive = currentAuction?.status === 'IN_PROGRESS';
  const isAuctionScheduled = currentAuction?.status === 'SCHEDULED';
  const isAuctionClosed = currentAuction?.status === 'CLOSED';
  const isAuctionCancelled = currentAuction?.status === 'CANCELLED';
  const isAuctionOver = isAuctionClosed || isAuctionCancelled;

  const renderAuctionControls = () => (
    <View style={styles.controlsCol}>
      {/* Reverse Bid Circular Dial Hero Card */}
      <View
        style={[
          styles.dialCard,
          {
            backgroundColor: theme.surface.card,
            borderColor: 'rgba(212, 175, 55, 0.35)',
            shadowColor: isDark ? '#000000' : '#38000C',
          },
        ]}
      >
        <View style={styles.dialHeader}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Coins size={15} color="#D4AF37" />
              <Text numberOfLines={1} style={[typography.caption, { color: '#D4AF37', fontWeight: '800', marginLeft: 6, letterSpacing: 0.8, fontSize: 13 }]}>
                {currentAuction.chit_group_name || 'REVERSE AUCTION'}
              </Text>
            </View>
            <Text style={{ fontSize: 10, color: theme.text.secondary, marginTop: 2, marginLeft: 21 }}>
              {isAuctionLive
                ? `● LIVE SESSION · Started at ${formatTimeOnly(currentAuction.started_at) || 'recently'}`
                : isAuctionScheduled
                  ? `📅 UPCOMING · Scheduled for ${formatTimeOnly(currentAuction.scheduled_at) || 'TBD'}`
                  : isAuctionCancelled
                    ? `⛔ CANCELLED · No bids placed · ${formatTimeOnly(currentAuction.closed_at) || 'earlier'}`
                    : `✓ CONCLUDED · Finalized at ${formatTimeOnly(currentAuction.closed_at) || 'earlier'}`}
            </Text>
          </View>

          {/* Dynamic Status / Timer Pill */}
          <View
            style={[
              styles.timerBadge,
              {
                backgroundColor: isAuctionCancelled
                  ? 'rgba(239, 68, 68, 0.16)'
                  : isAuctionClosed
                    ? 'rgba(16, 185, 129, 0.16)'
                    : isAuctionScheduled
                      ? 'rgba(245, 158, 11, 0.16)'
                      : remainingSeconds <= 30
                        ? 'rgba(239, 68, 68, 0.18)'
                        : 'rgba(212, 175, 55, 0.18)',
                borderColor: isAuctionClosed
                  ? 'rgba(16, 185, 129, 0.4)'
                  : isAuctionScheduled
                    ? 'rgba(245, 158, 11, 0.4)'
                    : remainingSeconds <= 30
                      ? 'rgba(239, 68, 68, 0.45)'
                      : 'rgba(212, 175, 55, 0.4)',
                borderWidth: 1,
              },
            ]}
          >
            <Clock
              size={12}
              color={
                isAuctionClosed
                  ? '#10B981'
                  : isAuctionScheduled
                    ? '#D97706'
                    : remainingSeconds <= 30
                      ? '#EF4444'
                      : '#D4AF37'
              }
            />
            <Text
              style={[
                styles.timerText,
                {
                  color: isAuctionClosed
                    ? '#10B981'
                    : isAuctionScheduled
                      ? '#D97706'
                      : remainingSeconds <= 30
                        ? '#EF4444'
                        : '#D4AF37',
                  fontWeight: '800',
                  marginLeft: 4,
                },
              ]}
            >
              {isAuctionCancelled
                ? 'CANCELLED'
                : isAuctionClosed
                  ? 'COMPLETED'
                  : isAuctionScheduled
                    ? (remainingSeconds > 0
                      ? `STARTS IN ${Math.floor(remainingSeconds / 60)}:${(remainingSeconds % 60).toString().padStart(2, '0')}`
                      : 'FROZEN · AWAITING ADMIN START')
                    : remainingSeconds > 0
                      ? `${Math.floor(remainingSeconds / 60)}:${(remainingSeconds % 60).toString().padStart(2, '0')}`
                      : 'ENDING…'}
            </Text>
          </View>

          <TouchableOpacity
            onPress={async () => {
              if (currentAuction?.id) {
                await Promise.all([
                  fetchAuctionState(currentAuction.id),
                  fetchMyAuctionTicket(currentAuction.id),
                  fetchCurrentAuction(),
                ]);
              }
            }}
            style={{
              padding: 6,
              borderRadius: 8,
              backgroundColor: 'rgba(212, 175, 55, 0.12)',
              borderWidth: 1,
              borderColor: 'rgba(212, 175, 55, 0.3)',
              marginLeft: 6,
            }}
            activeOpacity={0.7}
          >
            <RefreshCw size={13} color="#D4AF37" />
          </TouchableOpacity>
        </View>

        {/* Active Ticket Status Badge / Application Banner */}
        {isAuctionOver ? null : isSpectatorOnly ? (
          <View style={{ marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(99, 102, 241, 0.12)', borderWidth: 1, borderColor: 'rgba(99, 102, 241, 0.4)', flexDirection: 'row', alignItems: 'center' }}>
            <Award size={16} color="#6366F1" />
            <View style={{ marginLeft: 8, flex: 1 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6366F1' }}>
                Spectator Mode · You already won an earlier month
              </Text>
              <Text style={{ fontSize: 10, color: theme.text.secondary, marginTop: 2 }}>
                You can watch the live auction and all bids, but bidding is only open to non-prized subscribers.
              </Text>
            </View>
          </View>
        ) : activeTicket?.status === 'ACTIVE' ? (
          <View style={{ marginHorizontal: 16, marginTop: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: 'rgba(212, 175, 55, 0.12)', borderWidth: 1, borderColor: 'rgba(212, 175, 55, 0.35)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
              <ShieldCheck size={15} color="#D4AF37" />
              <View style={{ marginLeft: 6, flex: 1 }}>
                <Text style={{ fontSize: 9.5, color: theme.text.secondary, textTransform: 'uppercase', fontWeight: '600', letterSpacing: 0.5 }}>
                  Active Bidding Permit
                </Text>
                <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 11, fontWeight: '700', color: '#D4AF37', marginTop: 1 }}>
                  {activeTicket.ticket_code}
                </Text>
              </View>
            </View>
            <View style={{ backgroundColor: 'rgba(16, 185, 129, 0.18)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.4)' }}>
              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#10B981', letterSpacing: 0.5 }}>
                AUTHORIZED
              </Text>
            </View>
          </View>
        ) : activeTicket?.status === 'APPLIED' || activeTicket?.status === 'PENDING' ? (
          <View style={{ marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(245, 158, 11, 0.12)', borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.4)', flexDirection: 'row', alignItems: 'center' }}>
            <Clock size={16} color="#F59E0B" />
            <View style={{ marginLeft: 8, flex: 1 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#F59E0B' }}>
                Application Under Review by Superadmin
              </Text>
              <Text style={{ fontSize: 10, color: theme.text.secondary, marginTop: 2 }}>
                Your request is submitted. Ticket & bidding access will unlock automatically upon Foreman approval.
              </Text>
            </View>
          </View>
        ) : activeTicket?.status === 'REJECTED' ? (
          <View style={{ marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(239, 68, 68, 0.12)', borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.4)' }}>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#EF4444' }}>
              ⛔ Participation Access Denied
            </Text>
            <Text style={{ fontSize: 10, color: theme.text.secondary, marginTop: 2 }}>
              {activeTicket.revocation_reason || 'Application was not approved for this auction session.'}
            </Text>
          </View>
        ) : (
          <View style={{ marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(212, 175, 55, 0.08)', borderWidth: 1, borderColor: 'rgba(212, 175, 55, 0.3)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#D4AF37' }}>
                Auction Participation Permit Required
              </Text>
              <Text style={{ fontSize: 10, color: theme.text.secondary, marginTop: 1 }}>
                Submit an application to receive an authorized bidding ticket.
              </Text>
            </View>
            <TouchableOpacity
              onPress={async () => {
                setTicketError(null);
                const res = await applyForAuctionTicket(currentAuction.id);
                if (!res.success) {
                  Alert.alert('Application Failed', res.error || 'Could not apply');
                }
              }}
              disabled={activeTicketLoading}
              style={{ backgroundColor: '#D4AF37', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 }}
            >
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#1B0813' }}>
                {activeTicketLoading ? 'Applying...' : 'Apply Now'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {ticketError ? (
          <View style={{ marginHorizontal: 16, marginTop: 8, padding: 8, borderRadius: 10, backgroundColor: 'rgba(239, 68, 68, 0.12)', borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.35)' }}>
            <Text style={{ fontSize: 11, fontWeight: '600', color: '#EF4444' }}>
              ⚠️ {ticketError}
            </Text>
          </View>
        ) : null}

        <View style={styles.dialWrapper}>
          <BidDial
            size={isTablet ? 320 : 270}
            totalDurationSeconds={currentAuction.duration_seconds || 300}
            remainingSeconds={remainingSeconds}
            currentLowestBidPct={currentAuction.current_lowest_bid_pct}
            chitAmount={currentAuction.chit_amount}
            foremanCommissionPct={Number(currentAuction.foreman_commission_pct || 5.0)}
            auctionStatus={currentAuction.status}
            startedAtText={formatTimeOnly(currentAuction.started_at)}
            closedAtText={formatTimeOnly(currentAuction.closed_at)}
            scheduledAtText={formatTimeOnly(currentAuction.scheduled_at)}
            winnerInfo={
              currentAuction.winner_name
                ? {
                  winnerName: currentAuction.winner_name,
                  ticketNumber: currentAuction.winner_ticket_number,
                }
                : null
            }
          />
        </View>

        <View style={[styles.dialFooterGrid, { backgroundColor: theme.surface.cardSubtle, borderColor: theme.surface.border }]}>
          <View style={styles.dialFooterItem}>
            <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 10.5 }]}>Chit Value</Text>
            <Text style={[typography.numericMedium, { color: theme.text.primary, fontWeight: '700', marginTop: 2 }]}>
              ₹{currentAuction.chit_amount.toLocaleString('en-IN')}
            </Text>
          </View>
          <View style={styles.dialFooterDivider} />
          <View style={styles.dialFooterItem}>
            <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 10.5 }]}>Current Payout</Text>
            <Text style={[typography.numericMedium, { color: theme.maroon.primary, fontWeight: '700', marginTop: 2 }]}>
              ₹{(currentAuction.chit_amount * (1 - currentAuction.current_lowest_bid_pct / 100)).toLocaleString('en-IN')}
            </Text>
          </View>
          <View style={styles.dialFooterDivider} />
          <View style={styles.dialFooterItem}>
            <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 10.5 }]}>Per-Head Dividend</Text>
            <Text style={[typography.numericMedium, { color: theme.semantic.success, fontWeight: '700', marginTop: 2 }]}>
              ₹{(Math.floor((currentAuction.chit_amount * (currentAuction.current_lowest_bid_pct / 100) * 0.95) / (currentAuction.total_subscribers || 20))).toLocaleString('en-IN')}
            </Text>
          </View>
        </View>
      </View>

      {bidSuccessMessage && (
        <View style={[styles.bidSuccessBanner, { backgroundColor: theme.semantic.successBg, borderColor: theme.semantic.success }]}>
          <CheckCircle2 size={16} color={theme.semantic.success} />
          <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '700', marginLeft: 8 }]}>
            {bidSuccessMessage}
          </Text>
        </View>
      )}

      {isAuctionLive ? (
        isSpectatorOnly ? (
          <Card variant="goldAccent" style={[styles.closedCard, { marginTop: 16 }]}>
            <View style={[styles.closedIconCircle, { backgroundColor: 'rgba(99, 102, 241, 0.15)' }]}>
              <Users size={28} color="#6366F1" />
            </View>
            <Text style={[typography.h3, { color: theme.text.primary, marginTop: 8, fontWeight: '700' }]}>
              Watching Live · View Only
            </Text>
            <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, lineHeight: 18, maxWidth: 300 }]}>
              As a previous month's winner you can follow every bid in real time, but you cannot place bids.
            </Text>
          </Card>
        ) : activeTicket?.status === 'ACTIVE' ? (
          <View style={{ marginTop: 16 }}>
            <ReverseBidSlider
              currentLowestBidPct={currentAuction.current_lowest_bid_pct}
              selectedBidPct={selectedBidPct}
              onBidChange={setSelectedBidPct}
              minBidPct={Number(currentAuction.foreman_commission_pct || 5.0)}
              chitAmount={currentAuction.chit_amount}
              totalSubscribers={currentAuction.total_subscribers}
              leaderName={currentAuction.bids[0]?.is_self ? 'You' : currentAuction.bids[0]?.bidder_name}
            />

            <Button
              title={`Submit Bid of ${selectedBidPct.toFixed(1)}%`}
              variant="primary"
              icon={<Send size={18} color="#FFFFFF" />}
              onPress={handlePlaceBid}
              loading={isSubmitting}
              style={{ marginTop: 16 }}
            />
          </View>
        ) : (
          <Card variant="goldAccent" style={[styles.closedCard, { marginTop: 16 }]}>
            <View style={[styles.closedIconCircle, { backgroundColor: 'rgba(212, 175, 55, 0.15)' }]}>
              <ShieldCheck size={28} color="#D4AF37" />
            </View>
            <Text style={[typography.h3, { color: theme.text.primary, marginTop: 8, fontWeight: '700' }]}>
              {activeTicket?.status === 'APPLIED' || activeTicket?.status === 'PENDING'
                ? 'Awaiting Superadmin Authorization'
                : 'Ticket Required to Place Bids'}
            </Text>
            <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, lineHeight: 18, maxWidth: 300 }]}>
              {activeTicket?.status === 'APPLIED' || activeTicket?.status === 'PENDING'
                ? 'Your ticket application is pending Foreman verification. Bidding sliders will unlock as soon as your access is approved.'
                : 'Under platform security protocol, only subscribers approved by the Superadmin are granted bidding access.'}
            </Text>
            {(!activeTicket || (activeTicket.status !== 'ACTIVE' && activeTicket.status !== 'APPLIED' && activeTicket.status !== 'PENDING')) && (
              <Button
                title={activeTicketLoading ? 'Applying...' : 'Apply for Bidding Token'}
                variant="primary"
                size="sm"
                loading={activeTicketLoading}
                onPress={() => applyForAuctionTicket(currentAuction.id)}
                style={{ marginTop: 12 }}
              />
            )}
          </Card>
        )
      ) : isAuctionScheduled ? (
        <Card variant="goldAccent" style={[styles.closedCard, { marginTop: 16 }]}>
          <View style={[styles.closedIconCircle, { backgroundColor: 'rgba(212, 175, 55, 0.15)' }]}>
            <Clock size={28} color="#D4AF37" />
          </View>
          <Text style={[typography.h3, { color: theme.text.primary, marginTop: 8, fontWeight: '700' }]}>
            Auction Scheduled · Bidding Freezed
          </Text>
          <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, lineHeight: 18, maxWidth: 300 }]}>
            {isSpectatorOnly
              ? 'You won an earlier month, so you can join as a spectator when this auction goes LIVE, but bidding is not available to you.'
              : activeTicket?.status === 'ACTIVE'
                ? `Token Approved (${activeTicket.ticket_code}). Bidding will automatically unlock when the auction session goes LIVE!`
                : activeTicket?.status === 'APPLIED' || activeTicket?.status === 'PENDING'
                  ? 'Your ticket application is pending Superadmin authorization. Bidding controls are freezed until approval.'
                  : 'Please apply for an auction bidding token below to qualify for bidding.'}
          </Text>
          {!isSpectatorOnly && (!activeTicket || (activeTicket.status !== 'ACTIVE' && activeTicket.status !== 'APPLIED' && activeTicket.status !== 'PENDING')) && (
            <Button
              title={activeTicketLoading ? 'Applying...' : 'Apply for Bidding Token'}
              variant="primary"
              size="sm"
              loading={activeTicketLoading}
              onPress={() => applyForAuctionTicket(currentAuction.id)}
              style={{ marginTop: 12 }}
            />
          )}
        </Card>
      ) : isAuctionCancelled ? (
        <Card variant="goldAccent" style={[styles.closedCard, { marginTop: 16 }]}>
          <View style={[styles.closedIconCircle, { backgroundColor: 'rgba(239, 68, 68, 0.15)' }]}>
            <X size={30} color="#EF4444" />
          </View>
          <Text style={[typography.h2, { color: theme.text.primary, marginTop: 10 }]}>
            Auction Cancelled
          </Text>
          <Text style={[typography.bodyMedium, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, lineHeight: 19 }]}>
            No bids were placed before the timer ended, so no winner was declared and no money moved.
            The Foreman will schedule a fresh round for Month {currentAuction.month_number}.
          </Text>
        </Card>
      ) : (
        <Card variant="goldAccent" style={[styles.closedCard, { marginTop: 16 }]}>
          <View style={[styles.closedIconCircle, { backgroundColor: 'rgba(16, 185, 129, 0.18)' }]}>
            <Award size={32} color="#10B981" />
          </View>
          <Text style={[typography.h2, { color: theme.text.primary, marginTop: 10 }]}>
            Auction Concluded
          </Text>
          <Text style={[typography.bodyMedium, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, lineHeight: 19 }]}>
            Winning Bid: {currentAuction.current_lowest_bid_pct}% discount.
            {currentAuction.winner_name ? ` Winner: ${currentAuction.winner_name}` : ''}
            {currentAuction.winner_ticket_number ? ` (Ticket #${currentAuction.winner_ticket_number})` : ''}.
            Dividend distributions and double-entry ledger records generated.
          </Text>
        </Card>
      )}
    </View>
  );

  const renderBidFeed = () => (
    <Card style={[styles.feedCard, isTablet && { flex: 1, height: '100%' }]}>
      <View style={styles.feedHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TrendingDown size={18} color={theme.maroon.primary} />
          <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8, fontWeight: '700' }]}>
            Live Bids Activity
          </Text>
        </View>
        <View style={[styles.feedCountBadge, { backgroundColor: 'rgba(212, 175, 55, 0.15)' }]}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#D4AF37' }}>
            {currentAuction.bids.length} {currentAuction.bids.length === 1 ? 'Bid' : 'Bids'}
          </Text>
        </View>
      </View>

      <ScrollView style={styles.feedList} nestedScrollEnabled showsVerticalScrollIndicator={false}>
        {currentAuction.bids.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center' }}>
            <Clock size={24} color={theme.text.muted} />
            <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 8 }]}>
              Waiting for opening bids...
            </Text>
          </View>
        ) : (
          currentAuction.bids.map((bid) => (
            <View
              key={bid.id}
              style={[
                styles.bidRow,
                {
                  backgroundColor: bid.is_self ? 'rgba(56, 0, 12, 0.08)' : theme.surface.cardSubtle,
                  borderColor: bid.is_self ? theme.maroon.primary : theme.surface.border,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={[typography.bodyMedium, { color: theme.text.primary, fontWeight: '700' }]}>
                    {bid.bidder_name}
                  </Text>
                  <Text style={[typography.caption, { color: theme.text.muted, fontSize: 10, marginLeft: 6 }]}>
                    #{bid.ticket_number}
                  </Text>
                  {currentAuction.bids[0]?.id === bid.id && (
                    <View style={[styles.selfTag, { backgroundColor: '#D4AF37', marginRight: 4 }]}>
                      <Text style={[typography.caption, { color: '#1B0813', fontSize: 9, fontWeight: '800' }]}>
                        {isAuctionOver ? 'WINNER' : 'LEADING'}
                      </Text>
                    </View>
                  )}
                  {bid.is_self && (
                    <View style={[styles.selfTag, { backgroundColor: theme.maroon.primary }]}>
                      <Text style={[typography.caption, { color: '#FFF', fontSize: 9, fontWeight: '800' }]}>YOU</Text>
                    </View>
                  )}
                </View>
                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2, fontSize: 11 }]}>
                  {bid.timestamp} · Payout ₹{(currentAuction.chit_amount - bid.discount_amount).toLocaleString('en-IN')}
                </Text>
              </View>

              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[typography.numericMedium, { color: theme.maroon.primary, fontWeight: '800', fontSize: 16 }]}>
                  {bid.bid_pct.toFixed(1)}%
                </Text>
                <Text style={[typography.caption, { color: theme.text.muted, fontSize: 10.5, marginTop: 1 }]}>
                  -₹{bid.discount_amount.toLocaleString('en-IN')}
                </Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </Card>
  );

  const renderHistoryFeed = () => (
    <Card style={[styles.feedCard, { marginTop: 12 }]}>
      <View style={styles.feedHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <HistoryIcon size={18} color={theme.maroon.primary} />
          <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8, fontWeight: '700' }]}>
            My Auction & Ticket History
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => fetchUserAuctionHistory()}
          disabled={userAuctionHistoryLoading}
          style={{ padding: 4 }}
        >
          <RefreshCw size={15} color={theme.text.secondary} />
        </TouchableOpacity>
      </View>

      {userAuctionHistoryLoading ? (
        <View style={{ paddingVertical: 32, alignItems: 'center' }}>
          <Text style={[typography.caption, { color: theme.text.secondary }]}>Loading your auction history...</Text>
        </View>
      ) : userAuctionHistory.length === 0 ? (
        <View style={{ paddingVertical: 32, alignItems: 'center' }}>
          <TicketIcon size={32} color={theme.text.muted} />
          <Text style={[typography.bodyMedium, { color: theme.text.primary, marginTop: 10, fontWeight: '600' }]}>
            No Participation History Yet
          </Text>
          <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, maxWidth: 280 }]}>
            Tickets issued to you for auctions will appear here with participation and winning status.
          </Text>
        </View>
      ) : (
        <ScrollView style={styles.feedList} nestedScrollEnabled showsVerticalScrollIndicator={false}>
          {userAuctionHistory.map((item) => {
            const isWinner = item.is_winner;
            const statusColor =
              item.auction_status === 'CANCELLED'
                ? '#EF4444'
                : item.ticket_status === 'ACTIVE'
                  ? '#10B981'
                  : item.ticket_status === 'APPLIED' || item.ticket_status === 'PENDING'
                    ? '#F59E0B'
                    : item.ticket_status === 'USED'
                      ? '#D4AF37'
                      : item.ticket_status === 'EXPIRED'
                        ? '#64748B'
                        : '#EF4444';

            return (
              <TouchableOpacity
                key={item.ticket_id}
                activeOpacity={0.75}
                onPress={() => openHistoryDetail(item)}
                style={[
                  styles.historyRow,
                  {
                    backgroundColor: isWinner ? 'rgba(212, 175, 55, 0.08)' : theme.surface.cardSubtle,
                    borderColor: isWinner ? 'rgba(212, 175, 55, 0.4)' : theme.surface.border,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[typography.bodyMedium, { color: theme.text.primary, fontWeight: '700' }]}>
                      {item.group_name}
                    </Text>
                    {isWinner && (
                      <View style={[styles.winnerBadge, { backgroundColor: '#D4AF37' }]}>
                        <Award size={10} color="#000" />
                        <Text style={{ fontSize: 9, fontWeight: '800', color: '#000', marginLeft: 3 }}>
                          WINNER
                        </Text>
                      </View>
                    )}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                    <TicketIcon size={12} color={theme.text.muted} />
                    <Text style={[typography.caption, { color: theme.text.secondary, marginLeft: 4, fontSize: 11, fontFamily: 'monospace' }]}>
                      {item.ticket_code}
                    </Text>
                    <Text style={[typography.caption, { color: theme.text.muted, marginLeft: 8, fontSize: 11 }]}>
                      Month {item.month_number}
                    </Text>
                  </View>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <View style={[styles.ticketStatusTag, { borderColor: statusColor, backgroundColor: `${statusColor}15` }]}>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: statusColor }}>
                      {item.ticket_status}
                    </Text>
                  </View>
                  {item.winning_bid_pct !== null && item.winning_bid_pct !== undefined && (
                    <Text style={[typography.caption, { color: theme.text.muted, fontSize: 10.5, marginTop: 4 }]}>
                      Winning: {Number(item.winning_bid_pct).toFixed(1)}%
                    </Text>
                  )}
                  <Text style={[typography.caption, { color: theme.maroon.primary, fontSize: 10.5, marginTop: 4, fontWeight: '700' }]}>
                    View details ›
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </Card>
  );

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.surface.base }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* ── Segment Tab Switcher ── */}
      <View style={[styles.tabBarContainer, { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}>
        <TouchableOpacity
          onPress={() => setActiveTab('live')}
          style={[
            styles.tabButton,
            activeTab === 'live' && { backgroundColor: theme.maroon.primary },
          ]}
        >
          <Gavel size={14} color={activeTab === 'live' ? '#FFFFFF' : theme.text.secondary} />
          <Text
            style={[
              typography.caption,
              {
                color: activeTab === 'live' ? '#FFFFFF' : theme.text.secondary,
                fontWeight: '700',
                marginLeft: 6,
              },
            ]}
          >
            Live Auction
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => {
            setActiveTab('history');
            fetchUserAuctionHistory();
          }}
          style={[
            styles.tabButton,
            activeTab === 'history' && { backgroundColor: theme.maroon.primary },
          ]}
        >
          <HistoryIcon size={14} color={activeTab === 'history' ? '#FFFFFF' : theme.text.secondary} />
          <Text
            style={[
              typography.caption,
              {
                color: activeTab === 'history' ? '#FFFFFF' : theme.text.secondary,
                fontWeight: '700',
                marginLeft: 6,
              },
            ]}
          >
            My Ticket History
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'history' ? (
        renderHistoryFeed()
      ) : (
        <>
          {/* ── Top Status Bar ── */}
          <View style={[styles.topBar, { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}>
            <View style={styles.statusGroup}>
              {socketStatus === 'connected' ? (
                <View style={styles.statusBadgeLive}>
                  <View style={styles.livePulseDot} />
                  <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '700', marginLeft: 6 }]}>
                    WebSocket Live
                  </Text>
                </View>
              ) : socketStatus === 'reconnecting' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <RefreshCw size={14} color={theme.semantic.warning} />
                  <Text style={[typography.caption, { color: theme.semantic.warning, fontWeight: '700', marginLeft: 5 }]}>
                    Reconnecting…
                  </Text>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <WifiOff size={14} color={theme.semantic.error} />
                  <Text style={[typography.caption, { color: theme.semantic.error, fontWeight: '700', marginLeft: 5 }]}>
                    Disconnected
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.quorumBadge}>
              <Users size={14} color={theme.maroon.primary} />
              <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700', marginLeft: 5 }]}>
                {currentAuction.present_subscribers} in Room (Quorum Met)
              </Text>
            </View>
          </View>

          {isTablet ? (
            <View style={styles.tabletLayout}>
              <View style={styles.tabletLeftPane}>{renderAuctionControls()}</View>
              <View style={styles.tabletRightPane}>{renderBidFeed()}</View>
            </View>
          ) : (
            <View style={styles.phoneLayout}>
              {renderAuctionControls()}
              <View style={{ marginTop: 20 }}>{renderBidFeed()}</View>
            </View>
          )}
        </>
      )}

      {/* ── Ticket History Detail Modal ── */}
      <Modal
        visible={Boolean(historyDetail)}
        animationType="slide"
        transparent
        onRequestClose={() => setHistoryDetail(null)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <View
            style={{
              maxHeight: '88%',
              backgroundColor: theme.surface.base,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              padding: 18,
              borderWidth: 1,
              borderColor: theme.surface.border,
            }}
          >
            {historyDetail && (() => {
              const { item, loading, auction, bids, error } = historyDetail;
              const cancelled = (auction?.status || item.auction_status) === 'CANCELLED';
              const completed = (auction?.status || item.auction_status) === 'COMPLETED';
              const chitAmount = Number(auction?.chit_amount || item.chit_amount || 0);
              const winPct = auction?.winning_bid_pct ?? item.winning_bid_pct;
              const prize = winPct != null ? chitAmount - (chitAmount * Number(winPct)) / 100 : null;
              return (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={[typography.h2, { color: theme.text.primary, fontWeight: '800' }]} numberOfLines={1}>
                        {item.group_name}
                      </Text>
                      <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                        Month {item.month_number} · Ticket {item.ticket_code}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => setHistoryDetail(null)} style={{ padding: 6 }}>
                      <X size={20} color={theme.text.secondary} />
                    </TouchableOpacity>
                  </View>

                  {/* Result summary */}
                  <View
                    style={{
                      marginTop: 14,
                      padding: 12,
                      borderRadius: 12,
                      backgroundColor: theme.surface.cardSubtle,
                      borderWidth: 1,
                      borderColor: theme.surface.border,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={[typography.caption, { color: theme.text.secondary }]}>Ticket status</Text>
                      <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]}>
                        {item.ticket_status}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                      <Text style={[typography.caption, { color: theme.text.secondary }]}>Auction result</Text>
                      <Text style={[typography.caption, { color: cancelled ? '#EF4444' : theme.text.primary, fontWeight: '700' }]}>
                        {cancelled
                          ? 'Cancelled · no bids'
                          : completed
                            ? `${Number(winPct).toFixed(1)}% discount`
                            : (auction?.status || item.auction_status)}
                      </Text>
                    </View>
                    {completed && (
                      <>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                          <Text style={[typography.caption, { color: theme.text.secondary }]}>Winner</Text>
                          <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]}>
                            {item.is_winner ? 'You 🎉' : auction?.winner_name || '-'}
                            {auction?.winning_ticket_number ? ` (#${auction.winning_ticket_number})` : ''}
                          </Text>
                        </View>
                        {prize != null && (
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                            <Text style={[typography.caption, { color: theme.text.secondary }]}>Prize money</Text>
                            <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700' }]}>
                              ₹{prize.toLocaleString('en-IN')}
                            </Text>
                          </View>
                        )}
                      </>
                    )}
                    {item.my_best_bid_pct != null && (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                        <Text style={[typography.caption, { color: theme.text.secondary }]}>Your best bid</Text>
                        <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]}>
                          {Number(item.my_best_bid_pct).toFixed(1)}%
                        </Text>
                      </View>
                    )}
                    {(auction?.closed_at || item.closed_at) && (
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                        <Text style={[typography.caption, { color: theme.text.secondary }]}>Closed at</Text>
                        <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]}>
                          {new Date(auction?.closed_at || item.closed_at).toLocaleString('en-IN')}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Full bid history */}
                  <Text style={[typography.h3, { color: theme.text.primary, fontWeight: '700', marginTop: 16, marginBottom: 8 }]}>
                    All Bids ({bids.length})
                  </Text>
                  {loading ? (
                    <View style={{ paddingVertical: 30, alignItems: 'center' }}>
                      <ActivityIndicator color={theme.maroon.primary} />
                    </View>
                  ) : error ? (
                    <Text style={[typography.caption, { color: '#EF4444', paddingVertical: 16 }]}>{error}</Text>
                  ) : bids.length === 0 ? (
                    <Text style={[typography.caption, { color: theme.text.secondary, paddingVertical: 16 }]}>
                      No bids were placed in this auction.
                    </Text>
                  ) : (
                    <ScrollView style={{ maxHeight: 320 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                      {bids.map((b, idx) => (
                        <View
                          key={b.id}
                          style={[
                            styles.bidRow,
                            {
                              backgroundColor: b.is_self ? 'rgba(56, 0, 12, 0.08)' : theme.surface.cardSubtle,
                              borderColor: b.is_self ? theme.maroon.primary : theme.surface.border,
                            },
                          ]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.bodyMedium, { color: theme.text.primary, fontWeight: '700' }]}>
                              {idx + 1}. {b.bidder_name}{b.is_self ? ' (You)' : ''}
                            </Text>
                            <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 11, marginTop: 2 }]}>
                              Ticket #{b.ticket_number} · {b.timestamp}
                            </Text>
                          </View>
                          <Text style={[typography.numericMedium, { color: theme.maroon.primary, fontWeight: '800' }]}>
                            {b.bid_pct.toFixed(1)}%
                          </Text>
                        </View>
                      ))}
                    </ScrollView>
                  )}
                </>
              );
            })()}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 100, // Clearance for floating tab bar
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    minHeight: 400,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statutoryNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 24,
    maxWidth: 340,
  },

  // ── Top Status Bar ──
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  statusGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadgeLive: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  livePulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  quorumBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  // ── Dial Card ──
  dialCard: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  dialHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  timerText: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 4,
  },
  dialWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  dialFooterGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    padding: 12,
    marginTop: 14,
    borderWidth: 1,
  },
  dialFooterItem: {
    flex: 1,
    alignItems: 'center',
  },
  dialFooterDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },

  bidSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  controlsCol: {
    width: '100%',
  },
  closedCard: {
    alignItems: 'center',
    padding: 24,
    borderRadius: 16,
  },
  closedIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Bid Feed ──
  feedCard: {
    padding: 16,
    borderRadius: 16,
  },
  feedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  feedCountBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  feedList: {
    maxHeight: 340,
  },
  bidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  selfTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    marginLeft: 6,
  },
  tabletLayout: {
    flexDirection: 'row',
    gap: 20,
    alignItems: 'flex-start',
  },
  tabletLeftPane: {
    flex: 1.2,
  },
  tabletRightPane: {
    flex: 1,
  },
  phoneLayout: {
    width: '100%',
  },

  // ── Segment Tab Switcher ──
  tabBarContainer: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 8,
  },

  // ── Ticket History Feed ──
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  winnerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  ticketStatusTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
});

