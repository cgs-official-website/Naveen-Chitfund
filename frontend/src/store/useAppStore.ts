import { create } from 'zustand';
import { apiClient, onConnectivityChange, onUnauthorized } from '../core/networking/apiClient';
import { uploadAndRegisterDocument } from '../core/networking/cloudinaryClient';

export type SubscriberStatus = 'NPS' | 'SB' | 'PS';
export type UserRole = 'user' | 'admin';
export type DividendPolicy = 'ALL_SUBSCRIBERS' | 'NON_PRIZED_ONLY';

export type GuarantorDocumentType =
  | 'SALARY_SLIP'
  | 'FDR_CERTIFICATE'
  | 'PROPERTY_DEED'
  | 'PAN_CARD'
  | 'IDENTITY_PROOF'
  | 'OTHER';

export interface GuarantorDocument {
  id: string;
  surety_id: string;
  guarantor_id?: string | null;
  document_type: GuarantorDocumentType;
  title?: string;
  file_url: string;
  cloudinary_public_id: string;
  cloudinary_format?: string;
  file_size_bytes?: number;
  mime_type?: string;
  verification_status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  rejection_reason?: string;
  guarantor_name?: string;
  created_at: string;
}

export interface ChitGroup {
  id: string;
  name: string;
  chit_amount: number;
  chit_amount_paise?: number;
  duration_months: number;
  foreman_commission_pct: number;
  registrar_state_code: string;
  dividend_distribution_policy: DividendPolicy;
  status: 'OPEN' | 'ACTIVE' | 'CLOSED';
  subscriber_count: number;
  vacant_slots: number;
  current_month: number;
  installment_amount: number;
  installment_amount_paise?: number;
  security_instrument: 'Cash Deposit' | 'Bank Guarantee' | 'Govt Securities';
  fdr_number: string;
  pso_order_number: string;
  past_dividends: number[];
  foreman_id?: string;
  foreman_name?: string;
}

export interface Subscription {
  id: string;
  chit_group_id: string;
  chit_group_name: string;
  ticket_number: number;
  subscriber_status: SubscriberStatus;
  chit_amount: number;
  chit_amount_paise?: number;
  installment_amount: number;
  installment_amount_paise?: number;
  next_due_date: string | null; // ISO date (YYYY-MM-DD) of the next unpaid installment, null if not scheduled yet
  next_due_month: number | null;
  is_overdue: boolean;
  total_paid: number;
  installments_paid: number;
  total_installments: number;
  total_dividend_earned: number;
}

export interface Guarantor {
  id: string;
  surety_id: string;
  full_name: string;
  phone: string;
  pan_number?: string;
  relationship?: string;
  monthly_income_paise?: number;
  cibil_score?: number;
  signature_verified: boolean;
  verification_status: 'PENDING' | 'VERIFIED' | 'REJECTED';
}

export interface Surety {
  id: string;
  subscription_id: string;
  auction_id?: string;
  surety_type: 'CO_GUARANTORS' | 'FIXED_DEPOSIT' | 'PROPERTY' | 'GOVERNMENT_SECURITY';
  status: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  collateral_details?: Record<string, any>;
  rejection_reason?: string;
  guarantors?: Guarantor[];
  documents?: GuarantorDocument[];
}

export interface BidItem {
  id: string;
  bidder_name: string;
  ticket_number: number;
  bid_pct: number;
  discount_amount: number;
  timestamp: string;
  is_self?: boolean;
}

export interface AuctionTicket {
  id: string;
  auction_id: string;
  subscription_id: string;
  user_id: string;
  ticket_code: string;
  status: 'APPLIED' | 'PENDING' | 'ISSUED' | 'ACTIVE' | 'USED' | 'EXPIRED' | 'REVOKED' | 'REJECTED';
  issued_at: string;
  ticket_number?: number;
  group_name?: string;
  full_name?: string;
}

export interface UserAuctionHistoryItem {
  ticket_id: string;
  ticket_code: string;
  ticket_status: string;
  issued_at: string;
  auction_id: string;
  month_number: number;
  auction_status: string;
  winning_bid_pct: number | null;
  closed_at: string | null;
  group_name: string;
  chit_amount: number;
  ticket_number: number;
  is_winner: boolean;
  my_best_bid_pct?: number | null;
}

export interface AuctionBidsDetail {
  auction: any;
  bids: BidItem[];
}

export interface Auction {
  id: string;
  chit_group_id: string;
  chit_group_name: string;
  month_number: number;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'CLOSED' | 'CANCELLED';
  scheduled_at: string;
  started_at?: string | null;
  closed_at?: string | null;
  duration_seconds?: number;
  current_lowest_bid_pct: number;
  chit_amount: number;
  total_subscribers: number;
  present_subscribers: number;
  remaining_seconds: number;
  starts_in_seconds?: number | null;
  winner_name?: string | null;
  winner_ticket_number?: number | null;
  foreman_commission_pct?: number;
  /** Viewer's status in this group, from the server. SB / PS = already prized -> watch only. */
  my_subscriber_status?: SubscriberStatus | null;
  /** false for prized members: they can watch the live room but cannot bid or apply for a ticket. */
  can_bid?: boolean;
  bids: BidItem[];
}

export interface User {
  id: string;
  phone: string;
  full_name: string;
  email?: string;
  pan_number?: string;
  role: UserRole;
  kyc_status: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  is_nri: boolean;
  biometric_enabled: boolean;
}

export interface DPDPConsents {
  identity_verification: boolean;
  credit_bureau_check: boolean;
  auction_participation_records: boolean;
  regulatory_reporting_pmla: boolean;
  marketing_communications: boolean;
}

export interface PaymentRecord {
  id: string;
  user_id?: string;
  subscription_id: string;
  installment_id?: string;
  amount: number;
  amount_paise?: number;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  status: 'CREATED' | 'SUCCESS' | 'FAILED';
  chit_group_name?: string;
  month_number?: number;
  ticket_number?: number;
  created_at: string;
}

export interface Disbursal {
  id: string;
  subscription_id: string;
  auction_id: string;
  surety_id?: string;
  gross_amount_paise: number;
  discount_amount_paise: number;
  foreman_commission_paise: number;
  net_payout_paise: number;
  payment_mode: 'RTGS' | 'NEFT' | 'IMPS' | 'CHEQUE';
  bank_account_number: string;
  bank_ifsc: string;
  bank_beneficiary_name: string;
  bank_reference_utr?: string;
  status: 'PENDING' | 'PROCESSING' | 'DISBURSED' | 'FAILED';
  disbursed_at?: string;
}

export interface PrizeClaim {
  subscription: {
    subscription_id: string;
    ticket_number: number;
    subscriber_status: SubscriberStatus;
    prized_month: number;
    chit_group_id: string;
    chit_group_name: string;
    chit_amount: number;
    foreman_commission_pct: number;
    auction_id?: string;
    winning_bid_pct?: number;
    auction_month?: number;
  };
  grossAmount: number;
  grossAmountPaise: number;
  winningBidPct: number;
  discountAmount: number;
  discountAmountPaise: number;
  foremanCommissionAmount: number;
  netPayoutAmount: number;
  netPayoutPaise: number;
  surety: Surety;
  disbursal: Disbursal | null;
}

export interface AdminStats {
  activeGroups: number;
  totalAUM: number;
  pendingKyc: number;
  todaysAuctions: number;
}

export interface PendingKycUser {
  id: string;
  phone: string;
  full_name: string;
  role: string;
  kyc_status: string;
  pan_number?: string;
  aadhaar_vault_ref?: string;
  created_at: string;
}

interface AppState {
  user: User | null;
  token: string | null;
  isOffline: boolean;
  lastSynced: string;
  activeChits: Subscription[];
  availableGroups: ChitGroup[];
  paymentHistory: PaymentRecord[];
  paymentHistoryLoading: boolean;
  currentAuction: Auction | null;
  activeTicket: AuctionTicket | null;
  activeTicketLoading: boolean;
  userAuctionHistory: UserAuctionHistoryItem[];
  userAuctionHistoryLoading: boolean;
  activePrizeClaim: PrizeClaim | null;
  prizeClaimLoading: boolean;
  suretyDocuments: GuarantorDocument[];
  suretyDocumentsLoading: boolean;
  dpdpConsents: DPDPConsents;

  adminStats: AdminStats | null;
  adminStatsLoading: boolean;
  pendingKycUsers: PendingKycUser[];
  pendingKycLoading: boolean;
  pendingDocuments: (GuarantorDocument & {
    subscriber_name?: string;
    subscriber_phone?: string;
    chit_group_name?: string;
  })[];
  pendingDocumentsLoading: boolean;
  selectedGroupDetails: (ChitGroup & { subscriptions?: any[] }) | null;
  selectedGroupDetailsLoading: boolean;
  adminLedger: any[];
  adminLedgerLoading: boolean;
  subscriptionInstallments: Record<string, any[]>;

  availableGroupsLoading: boolean;
  activeChitsLoading: boolean;
  pushToken: string | null;
  serverNotifications: Array<{
    id: string;
    title: string;
    body: string;
    category: string;
    data?: any;
    is_read: boolean;
    created_at: string;
  }>;
  serverNotificationsLoading: boolean;

  // Actions
  login: (user: User, token: string) => void;
  logout: () => void;
  registerPushToken: (token: string, platform?: string) => Promise<void>;
  fetchServerNotifications: () => Promise<void>;
  markNotificationAsRead: (notificationId: string) => Promise<void>;
  applyForAuctionTicket: (auctionId: string) => Promise<{ success: boolean; data?: AuctionTicket; error?: string }>;
  claimAuctionTicket: (auctionId: string) => Promise<{ success: boolean; data?: AuctionTicket; error?: string }>;
  fetchMyAuctionTicket: (auctionId: string) => Promise<{ success: boolean; data?: AuctionTicket; error?: string }>;
  fetchUserAuctionHistory: () => Promise<{ success: boolean; data?: UserAuctionHistoryItem[]; error?: string }>;
  switchRole: (role: UserRole) => void;
  updateKycStatus: (status: 'PENDING' | 'VERIFIED') => void;
  updateDPDPConsent: (key: keyof DPDPConsents, value: boolean) => void;
  toggleBiometric: () => void;
  fetchAvailableGroups: () => Promise<void>;
  fetchActiveChits: () => Promise<void>;
  fetchCurrentAuction: (passedChits?: Subscription[]) => Promise<void>;
  fetchPaymentHistory: () => Promise<void>;
  fetchActivePrizeClaim: () => Promise<void>;
  fetchSuretyDocuments: (suretyId: string) => Promise<void>;
  uploadSuretyDocument: (params: {
    suretyId: string;
    guarantorId?: string | null;
    documentType: GuarantorDocumentType;
    title?: string;
    file: any;
    fileSizeBytes?: number;
    mimeType?: string;
  }) => Promise<{ success: boolean; data?: GuarantorDocument; error?: string }>;
  deleteSuretyDocument: (documentId: string, suretyId: string) => Promise<{ success: boolean; error?: string }>;
  fetchAdminDashboard: () => Promise<void>;
  createChitGroup: (groupData: {
    name: string;
    chitAmount: number;
    durationMonths: number;
    foremanCommissionPct?: number;
    dividendDistributionPolicy?: 'ALL_SUBSCRIBERS' | 'NON_PRIZED_ONLY';
    registrarStateCode?: string;
  }) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchPendingKyc: () => Promise<void>;
  reviewKyc: (userId: string, status: 'VERIFIED' | 'REJECTED') => Promise<{ success: boolean; error?: string }>;
  fetchPendingDocuments: () => Promise<void>;
  reviewDocument: (
    documentId: string,
    status: 'VERIFIED' | 'REJECTED',
    rejectionReason?: string
  ) => Promise<{ success: boolean; error?: string }>;
  scheduleAuction: (chitGroupId: string, monthNumber: number, scheduledAt: string) => Promise<{ success: boolean; error?: string }>;
  addGuarantor: (
    suretyId: string,
    guarantor: {
      fullName: string;
      phone: string;
      panNumber?: string;
      relationship?: string;
      monthlyIncomePaise?: number;
      cibilScore?: number;
    }
  ) => Promise<{ success: boolean; error?: string }>;
  submitSuretyPackage: (
    suretyId: string,
    bankDetails: { bankAccountNumber: string; bankIfsc: string; bankBeneficiaryName: string }
  ) => Promise<{ success: boolean; error?: string }>;
  disbursePrizePayout: (
    suretyId: string,
    bankDetails: {
      bankAccountNumber: string;
      bankIfsc: string;
      bankBeneficiaryName: string;
      paymentMode?: 'RTGS' | 'NEFT' | 'IMPS' | 'CHEQUE';
    }
  ) => Promise<{ success: boolean; error?: string }>;
  joinChitGroup: (group: ChitGroup) => Promise<{ success: boolean; error?: string }>;
  submitBid: (bidPct: number) => Promise<{ success: boolean; error?: string }>;
  applyIncomingBid: (bidData: any) => void;
  closeCurrentAuction: (winnerData?: any) => void;
  fetchAuctionState: (auctionId: string) => Promise<void>;
  fetchAuctionBidsDetail: (auctionId: string) => Promise<{ success: boolean; data?: AuctionBidsDetail; error?: string }>;
  makePayment: (subscriptionId: string, amount?: number) => Promise<{ success: boolean; error?: string }>;
  exportUserData: () => Promise<{ success: boolean; data?: any; error?: string }>;
  withdrawDPDPConsent: (purpose: string) => Promise<{ success: boolean; error?: string }>;
  fetchFormXIV: (auctionId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchGstInvoice: (auctionId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchUserProfile: () => Promise<{ success: boolean; data?: any; error?: string }>;
  updateUserProfile: (data: { fullName?: string; email?: string; panNumber?: string }) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchChitGroupDetails: (groupId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchSubscriptionInstallments: (subscriptionId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  approveSuretyPackage: (suretyId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  closeAuctionAdmin: (auctionId: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  fetchAdminLedger: (filters?: { groupId?: string; subscriptionId?: string; from?: string; to?: string }) => Promise<{ success: boolean; data?: any; error?: string }>;
  setOffline: (offline: boolean) => void;
  reSyncAll: () => Promise<void>;
}

/** Fetch the full bid list (bidder names) for an auction, highest bid first. */
async function fetchAuctionBidList(auctionId: string, chitAmount: number): Promise<BidItem[]> {
  try {
    const res = await apiClient.get(`/auctions/${auctionId}/bids`);
    const rows: any[] = res.data?.data?.bids || [];
    return rows.map((b: any) => ({
      id: String(b.id),
      bidder_name: b.bidder_name || `Subscriber #${b.ticket_number}`,
      ticket_number: Number(b.ticket_number || 0),
      bid_pct: Number(b.bid_pct),
      discount_amount: Number(b.discount_amount ?? (chitAmount * Number(b.bid_pct)) / 100),
      timestamp: b.bid_at ? new Date(b.bid_at).toLocaleTimeString('en-IN', { hour12: false }) : '',
      is_self: Boolean(b.is_self),
    }));
  } catch {
    return [];
  }
}

/** Map the /auctions/:id payload into the app's Auction shape. The server clock is the only timer source. */
function buildAuctionFromDetail(
  detail: any,
  meta: { name?: string; chitAmount?: number; totalSubscribers?: number; commissionPct?: number; subscriberStatus?: SubscriberStatus },
  bids: BidItem[]
): Auction {
  const isLive = detail.status === 'LIVE';
  const isCompleted = detail.status === 'COMPLETED';
  const isCancelled = detail.status === 'CANCELLED';
  const timing = detail.timing || {};

  let remSeconds = 0;
  if (isLive) {
    remSeconds = Number(timing.remainingSeconds ?? 0); // 0 means the window is over, never "restart"
  } else if (detail.status === 'SCHEDULED') {
    if (detail.scheduled_at) {
      remSeconds = Math.max(0, Math.floor((new Date(detail.scheduled_at).getTime() - Date.now()) / 1000));
    } else if (timing.startsInSeconds !== undefined) {
      remSeconds = Number(timing.startsInSeconds);
    }
  }

  const topBid = bids.length ? Math.max(...bids.map((b) => b.bid_pct)) : 0;

  return {
    id: detail.id,
    chit_group_id: detail.chit_group_id,
    chit_group_name: meta.name || detail.chit_group_name || 'Chit Group',
    month_number: detail.month_number,
    status: isLive ? 'IN_PROGRESS' : isCompleted ? 'CLOSED' : isCancelled ? 'CANCELLED' : 'SCHEDULED',
    scheduled_at: detail.scheduled_at || new Date().toISOString(),
    started_at: detail.started_at || timing.startedAt || null,
    closed_at: detail.closed_at || null,
    duration_seconds: Number(detail.duration_seconds || timing.durationSeconds || 300),
    current_lowest_bid_pct: isCancelled
      ? 0
      : Number(detail.winning_bid_pct || detail.liveState?.highestBidPct || detail.liveState?.lowestBidPct || topBid || 0),
    chit_amount: Number(meta.chitAmount || detail.chit_amount || 0),
    total_subscribers: meta.totalSubscribers || detail.duration_months || 20,
    present_subscribers: Number(detail.liveState?.presentCount || 0),
    remaining_seconds: remSeconds,
    starts_in_seconds: timing.startsInSeconds ?? null,
    winner_name: detail.winner_name || null,
    winner_ticket_number: detail.winning_ticket_number || null,
    foreman_commission_pct: Number(detail.foreman_commission_pct || meta.commissionPct || 5.0),
    my_subscriber_status: detail.my_subscriber_status ?? meta.subscriberStatus ?? null,
    can_bid:
      detail.can_bid !== undefined
        ? Boolean(detail.can_bid)
        : !(meta.subscriberStatus === 'SB' || meta.subscriberStatus === 'PS'),
    bids,
  };
}

const INITIAL_GROUPS: ChitGroup[] = [];

const INITIAL_SUBSCRIPTIONS: Subscription[] = [];

export const useAppStore = create<AppState>((set, get) => ({
  user: null,
  token: null,
  isOffline: false,
  lastSynced: 'Not synced yet',
  activeChits: [],
  availableGroups: [],
  paymentHistory: [],
  paymentHistoryLoading: false,
  availableGroupsLoading: false,
  activeChitsLoading: false,
  currentAuction: null,
  activeTicket: null,
  activeTicketLoading: false,
  userAuctionHistory: [],
  userAuctionHistoryLoading: false,
  activePrizeClaim: null,
  prizeClaimLoading: false,
  suretyDocuments: [],
  suretyDocumentsLoading: false,
  adminStats: null,
  adminStatsLoading: false,
  pendingKycUsers: [],
  pendingKycLoading: false,
  pendingDocuments: [],
  pendingDocumentsLoading: false,
  selectedGroupDetails: null,
  selectedGroupDetailsLoading: false,
  adminLedger: [],
  adminLedgerLoading: false,
  subscriptionInstallments: {},
  pushToken: null,
  serverNotifications: [],
  serverNotificationsLoading: false,
  dpdpConsents: {
    identity_verification: false,
    credit_bureau_check: false,
    auction_participation_records: false,
    regulatory_reporting_pmla: false,
    marketing_communications: false,
  },

  login: (user, token) => set({ user, token }),
  logout: () => set({ user: null, token: null, activeChits: [], paymentHistory: [], activePrizeClaim: null, serverNotifications: [] }),
  registerPushToken: async (token: string, platform = 'expo') => {
    try {
      set({ pushToken: token });
      await apiClient.post('/users/push-token', { token, platform });
    } catch (err: any) {
      console.warn('Failed to register push token with backend:', err.message);
    }
  },
  fetchServerNotifications: async () => {
    try {
      set({ serverNotificationsLoading: true });
      const res = await apiClient.get('/users/notifications');
      if (res.data?.success) {
        set({ serverNotifications: res.data.data || [], serverNotificationsLoading: false });
      } else {
        set({ serverNotificationsLoading: false });
      }
    } catch (err: any) {
      console.warn('Failed to fetch notifications:', err.message);
      set({ serverNotificationsLoading: false });
    }
  },
  markNotificationAsRead: async (notificationId: string) => {
    try {
      set((state) => ({
        serverNotifications: state.serverNotifications.map((n) =>
          n.id === notificationId ? { ...n, is_read: true } : n
        ),
      }));
      await apiClient.patch(`/users/notifications/${notificationId}/read`);
    } catch (err: any) {
      console.warn('Failed to mark notification as read:', err.message);
    }
  },
  switchRole: (role) =>
    set((state) => ({
      user: state.user ? { ...state.user, role } : null,
    })),
  updateKycStatus: (status) =>
    set((state) => ({
      user: state.user ? { ...state.user, kyc_status: status } : null,
    })),
  updateDPDPConsent: (key, value) => {
    set((state) => ({
      dpdpConsents: { ...state.dpdpConsents, [key]: value },
    }));
    apiClient.post('/compliance/dpdp/consent', { purpose: key, consented: value }).catch(() => { });
  },
  toggleBiometric: () =>
    set((state) => ({
      user: state.user ? { ...state.user, biometric_enabled: !state.user.biometric_enabled } : null,
    })),

  fetchAvailableGroups: async () => {
    set({ availableGroupsLoading: true });
    try {
      const res = await apiClient.get('/chit-groups');
      const items = res.data?.data?.items || [];
      set({ availableGroups: items, availableGroupsLoading: false });
    } catch (err: any) {
      console.warn('Failed to fetch chit groups:', err.message);
      set({ availableGroupsLoading: false });
    }
  },

  fetchActiveChits: async () => {
    const state = get();
    if (!state.user?.id) return;
    set({ activeChitsLoading: true });
    try {
      const res = await apiClient.get('/subscriptions/mine');
      const subs = res.data?.data || [];
      const mapped = subs.map((s: any) => ({
        id: s.id,
        chit_group_id: s.chit_group_id,
        chit_group_name: s.chit_group_name || s.group_name,
        ticket_number: s.ticket_number,
        subscriber_status: s.subscriber_status,
        chit_amount: Number(s.chit_amount),
        installment_amount: Number(s.installment_amount),
        next_due_date: s.next_due_date || null,
        next_due_month: s.next_due_month ?? null,
        is_overdue: Boolean(s.is_overdue),
        total_paid: Number(s.total_paid || 0),
        installments_paid: Number(s.installments_paid || 0),
        total_installments: Number(s.duration_months || 20),
        total_dividend_earned: Number(s.total_dividend_earned || 0),
      }));
      set({
        activeChits: mapped,
        activeChitsLoading: false,
        lastSynced: new Date().toLocaleTimeString('en-IN'),
      });
      get().fetchCurrentAuction(mapped);
    } catch (err: any) {
      console.warn('Failed to fetch user subscriptions:', err.message);
      set({ activeChitsLoading: false });
    }
  },

  fetchCurrentAuction: async (passedChits?: Subscription[]) => {
    const state = get();
    if (!state.user?.id) return;
    try {
      const chitsToInspect = passedChits && passedChits.length > 0 ? passedChits : state.activeChits;

      // Rank: LIVE first, then SCHEDULED, then the most recent finished round.
      const rank = (status: string) =>
        status === 'LIVE' ? 3 : status === 'SCHEDULED' ? 2 : status === 'COMPLETED' || status === 'CANCELLED' ? 1 : 0;

      const pickAuction = (auctions: any[]) =>
        auctions.find((a: any) => a.status === 'LIVE') ||
        auctions.find((a: any) => a.status === 'SCHEDULED') ||
        // most recent finished round (completed OR cancelled for no bids)
        auctions.find((a: any) => a.status === 'COMPLETED' || a.status === 'CANCELLED');

      const loadAuction = async (
        auctionSummary: any,
        meta: { name?: string; chitAmount?: number; totalSubscribers?: number; commissionPct?: number; subscriberStatus?: SubscriberStatus }
      ) => {
        const detailRes = await apiClient.get(`/auctions/${auctionSummary.id}`);
        const detail = detailRes.data?.data;
        if (!detail) return false;
        const bids = await fetchAuctionBidList(detail.id, Number(meta.chitAmount || detail.chit_amount || 0));
        set({ currentAuction: buildAuctionFromDetail(detail, meta, bids) });
        // Prized members only watch - they have no bidding ticket to fetch
        const spectator = detail.can_bid === false || meta.subscriberStatus === 'SB' || meta.subscriberStatus === 'PS';
        if (!spectator) get().fetchMyAuctionTicket(detail.id);
        else set({ activeTicket: null });
        return true;
      };

      // 1. Look at EVERY group the user belongs to (prized or not) and show the most relevant auction.
      //    A LIVE auction in any group must win over a finished auction of an earlier group.
      let best: { auction: any; sub: Subscription; score: number } | null = null;
      for (const sub of chitsToInspect) {
        try {
          const res = await apiClient.get(`/chit-groups/${sub.chit_group_id}/auctions`);
          const auction = pickAuction(res.data?.data?.items || []);
          if (auction) {
            const score = rank(auction.status);
            if (!best || score > best.score) best = { auction, sub, score };
          }
        } catch {
          // Skip this group
        }
      }
      if (best) {
        try {
          const ok = await loadAuction(best.auction, {
            name: best.sub.chit_group_name,
            chitAmount: Number(best.sub.chit_amount || 0),
            totalSubscribers: best.sub.total_installments,
            subscriberStatus: best.sub.subscriber_status,
          });
          if (ok) return;
        } catch {
          // fall through
        }
      }

      // Live auctions are private: only the user's own chit groups are inspected (no platform-wide fallback)

      // No live or scheduled auction found
      set({ currentAuction: null, activeTicket: null });
    } catch (err: any) {
      console.warn('Failed to fetch current auction:', err.message);
    }
  },

  fetchPaymentHistory: async () => {
    const state = get();
    if (!state.user?.id) return;
    set({ paymentHistoryLoading: true });
    try {
      const res = await apiClient.get('/payments/mine');
      const items = res.data?.data || [];
      set({ paymentHistory: items, paymentHistoryLoading: false });
    } catch (err: any) {
      console.warn('Failed to fetch payment history:', err.message);
      set({ paymentHistoryLoading: false });
    }
  },

  joinChitGroup: async (group: ChitGroup) => {
    try {
      await apiClient.post(`/chit-groups/${group.id}/join`);
      await Promise.all([get().fetchActiveChits(), get().fetchAvailableGroups()]);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message || 'Failed to join chit group' };
    }
  },

  applyForAuctionTicket: async (auctionId: string) => {
    set({ activeTicketLoading: true });
    try {
      const res = await apiClient.post(`/auctions/${auctionId}/apply`);
      const ticket: AuctionTicket = res.data?.data;
      set({ activeTicket: ticket, activeTicketLoading: false });
      // Refresh user's enrolled chits and ticket state
      get().fetchActiveChits();
      return { success: true, data: ticket };
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.message || 'Failed to apply for auction ticket';
      set({ activeTicketLoading: false });
      return { success: false, error: errorMsg };
    }
  },

  claimAuctionTicket: async (auctionId: string) => {
    set({ activeTicketLoading: true });
    try {
      const res = await apiClient.post(`/auctions/${auctionId}/tickets/claim`);
      const ticket: AuctionTicket = res.data?.data;
      set({ activeTicket: ticket, activeTicketLoading: false });
      return { success: true, data: ticket };
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.message || 'Failed to claim auction ticket';
      set({ activeTicketLoading: false });
      return { success: false, error: errorMsg };
    }
  },

  fetchMyAuctionTicket: async (auctionId: string) => {
    try {
      const res = await apiClient.get(`/auctions/${auctionId}/my-ticket`);
      const ticket: AuctionTicket | null = res.data?.data || null;
      set({ activeTicket: ticket });
      return { success: true, data: ticket || undefined };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  fetchUserAuctionHistory: async () => {
    set({ userAuctionHistoryLoading: true });
    try {
      let res;
      try {
        res = await apiClient.get('/history/mine');
      } catch (err: any) {
        res = await apiClient.get('/auctions/history/mine');
      }
      const items: UserAuctionHistoryItem[] = res.data?.data?.items || res.data?.data || [];
      set({ userAuctionHistory: items, userAuctionHistoryLoading: false });
      return { success: true, data: items };
    } catch (err: any) {
      set({ userAuctionHistoryLoading: false });
      return { success: false, error: err.message || 'Failed to fetch auction history' };
    }
  },

  submitBid: async (bidPct: number) => {
    const state = get();
    if (!state.currentAuction) return { success: false, error: 'No live auction in progress' };
    if (state.currentAuction.can_bid === false) {
      return { success: false, error: 'You already won an earlier month. You can watch the live auction, but you cannot bid.' };
    }
    const auctionId = state.currentAuction.id;
    const mySub = state.activeChits.find((c) => c.chit_group_id === state.currentAuction?.chit_group_id) || state.activeChits[0];
    const ticketNum = state.activeTicket?.ticket_number || mySub?.ticket_number || 7;
    const ticketCode = state.activeTicket?.ticket_code;

    try {
      await apiClient.post(`/auctions/${auctionId}/bid`, {
        bidPct,
        ticketCode: ticketCode || undefined,
      });
    } catch (err: any) {
      const msg = err.response?.data?.error || err.message || 'Bid rejected';
      return { success: false, error: msg };
    }

    const discountAmount = (state.currentAuction.chit_amount * bidPct) / 100;
    const newBid: BidItem = {
      id: `b-${Date.now()}`,
      bidder_name: state.user?.full_name || 'You',
      ticket_number: ticketNum,
      bid_pct: bidPct,
      discount_amount: discountAmount,
      timestamp: new Date().toLocaleTimeString('en-IN', { hour12: false }),
      is_self: true,
    };
    set({
      currentAuction: {
        ...state.currentAuction,
        current_lowest_bid_pct: Math.max(state.currentAuction.current_lowest_bid_pct, bidPct),
        bids: [newBid, ...state.currentAuction.bids].sort((x, y) => y.bid_pct - x.bid_pct),
      },
    });
    return { success: true };
  },

  applyIncomingBid: (bidData: any) => {
    const state = get();
    if (!state.currentAuction || !bidData) return;
    const pct = Number(bidData.bidPct || 0);
    const ticket = Number(bidData.ticketNumber || 0);
    const isSelf = Boolean(
      (bidData.userId && bidData.userId === state.user?.id) ||
      (bidData.subscriptionId && state.activeChits.some((c) => c.id === bidData.subscriptionId))
    );

    // Skip if this exact bid is already in the feed (own optimistic entry or duplicate socket event)
    const alreadyListed = state.currentAuction.bids.some(
      (b) => Math.abs(b.bid_pct - pct) < 0.001 && b.ticket_number === ticket
    );
    if (alreadyListed) return;

    const discountAmount = (state.currentAuction.chit_amount * pct) / 100;
    const newBid: BidItem = {
      id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      bidder_name:
        bidData.bidderName ||
        (isSelf ? state.user?.full_name || 'You' : `Subscriber #${String(ticket).padStart(2, '0')}`),
      ticket_number: ticket,
      bid_pct: pct,
      discount_amount: discountAmount,
      timestamp: bidData.bidAt
        ? new Date(bidData.bidAt).toLocaleTimeString('en-IN', { hour12: false })
        : new Date().toLocaleTimeString('en-IN', { hour12: false }),
      is_self: isSelf,
    };

    set({
      currentAuction: {
        ...state.currentAuction,
        current_lowest_bid_pct: Math.max(state.currentAuction.current_lowest_bid_pct, pct),
        bids: [newBid, ...state.currentAuction.bids].sort((x, y) => y.bid_pct - x.bid_pct),
      },
    });
  },

  closeCurrentAuction: (winnerData?: any) => {
    const state = get();
    if (!state.currentAuction) return;
    const cancelled = Boolean(winnerData?.cancelled) || winnerData?.status === 'CANCELLED';
    set({
      currentAuction: {
        ...state.currentAuction,
        status: cancelled ? 'CANCELLED' : 'CLOSED',
        remaining_seconds: 0,
        closed_at: winnerData?.closedAt || new Date().toISOString(),
        winner_name: cancelled ? null : winnerData?.winnerName || winnerData?.fullName || state.currentAuction.winner_name,
        winner_ticket_number: cancelled
          ? null
          : winnerData?.winningTicketNumber || state.currentAuction.winner_ticket_number,
        current_lowest_bid_pct: cancelled
          ? 0
          : winnerData?.winningBidPct ?? state.currentAuction.current_lowest_bid_pct,
      },
    });
    // Pull the authoritative winner name / bid list from the server
    get().fetchAuctionState(state.currentAuction.id);
  },

  fetchAuctionState: async (auctionId: string) => {
    try {
      const res = await apiClient.get(`/auctions/${auctionId}`);
      const data = res.data?.data;
      if (data) {
        const state = get();
        const isLive = data.status === 'LIVE';
        const isCompleted = data.status === 'COMPLETED';
        const isCancelled = data.status === 'CANCELLED';
        const timing = data.timing || {};
        // Server clock only. 0 means the window is over — it must never be reset to a default.
        const remaining = isLive ? Number(timing.remainingSeconds ?? 0) : 0;

        if (state.currentAuction && state.currentAuction.id === auctionId) {
          const chitAmount = Number(state.currentAuction.chit_amount || data.chit_amount || 0);
          const bids = await fetchAuctionBidList(auctionId, chitAmount);
          const topBid = bids.length ? Math.max(...bids.map((b) => b.bid_pct)) : 0;
          const livePct = isCancelled
            ? 0
            : Number(data.winning_bid_pct || data.liveState?.highestBidPct || data.liveState?.lowestBidPct || topBid || 0);

          const latest = get().currentAuction;
          if (!latest || latest.id !== auctionId) return;
          set({
            currentAuction: {
              ...latest,
              current_lowest_bid_pct: livePct,
              status: isLive ? 'IN_PROGRESS' : isCompleted ? 'CLOSED' : isCancelled ? 'CANCELLED' : 'SCHEDULED',
              remaining_seconds: remaining,
              started_at: data.started_at || timing.startedAt || latest.started_at,
              closed_at: data.closed_at || latest.closed_at,
              duration_seconds: Number(data.duration_seconds || timing.durationSeconds || latest.duration_seconds || 300),
              winner_name: isCancelled ? null : data.winner_name || latest.winner_name,
              winner_ticket_number: isCancelled ? null : data.winning_ticket_number || latest.winner_ticket_number,
              foreman_commission_pct: Number(data.foreman_commission_pct || latest.foreman_commission_pct || 5.0),
              my_subscriber_status: data.my_subscriber_status ?? latest.my_subscriber_status ?? null,
              can_bid: data.can_bid !== undefined ? Boolean(data.can_bid) : latest.can_bid,
              bids: bids.length ? bids : latest.bids,
            },
          });
        }
      }
    } catch (err: any) {
      console.warn('Failed to fetch auction state:', err.message);
    }
  },
  fetchAuctionBidsDetail: async (auctionId: string) => {
    try {
      const res = await apiClient.get(`/auctions/${auctionId}/bids`);
      const data = res.data?.data;
      const chitAmount = Number(data?.auction?.chit_amount || 0);
      const bids = await fetchAuctionBidList(auctionId, chitAmount);
      return { success: true, data: { auction: data?.auction, bids } };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message || 'Failed to load auction details' };
    }
  },
  fetchActivePrizeClaim: async () => {
    const state = get();
    if (!state.user?.id) return;
    set({ prizeClaimLoading: true });
    try {
      const res = await apiClient.get('/sureties/mine');
      const claim = res.data?.data || null;
      set({ activePrizeClaim: claim, prizeClaimLoading: false });
      if (claim?.surety?.id) {
        get().fetchSuretyDocuments(claim.surety.id);
      }
    } catch (err: any) {
      console.warn('Failed to fetch prize claim:', err.message);
      set({ prizeClaimLoading: false });
    }
  },

  fetchSuretyDocuments: async (suretyId: string) => {
    set({ suretyDocumentsLoading: true });
    try {
      const res = await apiClient.get(`/media/documents/surety/${suretyId}`);
      set({ suretyDocuments: res.data?.data || [], suretyDocumentsLoading: false });
    } catch (err: any) {
      console.warn('Failed to fetch surety documents:', err.message);
      set({ suretyDocumentsLoading: false });
    }
  },

  uploadSuretyDocument: async (params) => {
    try {
      const doc = await uploadAndRegisterDocument({
        file: params.file,
        suretyId: params.suretyId,
        guarantorId: params.guarantorId,
        documentType: params.documentType,
        title: params.title,
        fileSizeBytes: params.fileSizeBytes,
        mimeType: params.mimeType,
      });
      await get().fetchSuretyDocuments(params.suretyId);
      return { success: true, data: doc };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  deleteSuretyDocument: async (documentId: string, suretyId: string) => {
    try {
      await apiClient.delete(`/media/documents/${documentId}`);
      await get().fetchSuretyDocuments(suretyId);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  addGuarantor: async (suretyId, guarantor) => {
    try {
      await apiClient.post(`/sureties/${suretyId}/guarantors`, guarantor);
      await get().fetchActivePrizeClaim();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  submitSuretyPackage: async (suretyId, bankDetails) => {
    try {
      await apiClient.post(`/sureties/${suretyId}/submit`, bankDetails);
      await get().fetchActivePrizeClaim();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  disbursePrizePayout: async (suretyId, bankDetails) => {
    try {
      await apiClient.post(`/sureties/${suretyId}/disburse`, bankDetails);
      await Promise.all([get().fetchActivePrizeClaim(), get().fetchActiveChits()]);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchAdminDashboard: async () => {
    set({ adminStatsLoading: true });
    try {
      const res = await apiClient.get('/admin/dashboard');
      if (res.data?.success) {
        set({ adminStats: res.data.data, adminStatsLoading: false });
      } else {
        set({ adminStatsLoading: false });
      }
    } catch (err: any) {
      console.warn('Failed to fetch admin dashboard:', err.message);
      set({ adminStatsLoading: false });
    }
  },

  createChitGroup: async (groupData) => {
    try {
      const res = await apiClient.post('/chit-groups', groupData);
      await Promise.all([get().fetchAvailableGroups(), get().fetchAdminDashboard()]);
      return { success: true, data: res.data?.data };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchPendingKyc: async () => {
    set({ pendingKycLoading: true });
    try {
      const res = await apiClient.get('/admin/kyc/pending');
      if (res.data?.success) {
        set({ pendingKycUsers: res.data.data || [], pendingKycLoading: false });
      } else {
        set({ pendingKycLoading: false });
      }
    } catch (err: any) {
      console.warn('Failed to fetch pending KYC users:', err.message);
      set({ pendingKycLoading: false });
    }
  },

  reviewKyc: async (userId, status) => {
    try {
      await apiClient.post(`/admin/kyc/${userId}/review`, { status });
      await Promise.all([get().fetchPendingKyc(), get().fetchAdminDashboard()]);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchPendingDocuments: async () => {
    set({ pendingDocumentsLoading: true });
    try {
      const res = await apiClient.get('/media/documents/pending');
      if (res.data?.success) {
        set({ pendingDocuments: res.data.data || [], pendingDocumentsLoading: false });
      } else {
        set({ pendingDocumentsLoading: false });
      }
    } catch (err: any) {
      console.warn('Failed to fetch pending documents:', err.message);
      set({ pendingDocumentsLoading: false });
    }
  },

  reviewDocument: async (documentId, status, rejectionReason) => {
    try {
      await apiClient.patch(`/media/documents/${documentId}/review`, {
        verificationStatus: status,
        rejectionReason,
      });
      await Promise.all([get().fetchPendingDocuments(), get().fetchAdminDashboard()]);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  scheduleAuction: async (chitGroupId, monthNumber, scheduledAt) => {
    try {
      await apiClient.post('/admin/auctions/schedule', { chitGroupId, monthNumber, scheduledAt });
      await get().fetchAdminDashboard();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  makePayment: async (subscriptionId: string, amount?: number) => {
    try {
      await apiClient.post('/payments/simulate', { subscriptionId });
      await Promise.all([get().fetchActiveChits(), get().fetchPaymentHistory()]);
      return { success: true };
    } catch (err: any) {
      console.warn('Payment failed:', err.message);
      return { success: false, error: err.message || 'Payment processing failed' };
    }
  },
  exportUserData: async () => {
    try {
      const res = await apiClient.get('/compliance/dpdp/export');
      return { success: true, data: res.data?.data };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  withdrawDPDPConsent: async (purpose: string) => {
    try {
      await apiClient.post('/compliance/dpdp/withdraw', { purpose });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchFormXIV: async (auctionId: string) => {
    try {
      const res = await apiClient.get(`/compliance/form-xiv/${auctionId}`);
      return { success: true, data: res.data?.data };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchGstInvoice: async (auctionId: string) => {
    try {
      const res = await apiClient.get(`/compliance/gst-invoice/${auctionId}`);
      return { success: true, data: res.data?.data };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchUserProfile: async () => {
    try {
      const res = await apiClient.get('/users/me');
      if (res.data?.success && res.data?.data) {
        const u = res.data.data;
        const mappedUser: User = {
          id: u.id,
          phone: u.phone,
          full_name: u.fullName || 'Subscriber',
          email: u.email,
          pan_number: u.panNumber,
          role: u.role,
          kyc_status:
            u.kycStatus === 'APPROVED' || u.kycStatus === 'VERIFIED'
              ? 'VERIFIED'
              : u.kycStatus === 'PENDING'
                ? 'PENDING'
                : u.kycStatus === 'REJECTED' ? 'REJECTED' : 'NOT_STARTED',
          is_nri: false,
          biometric_enabled: get().user?.biometric_enabled ?? false,
        };
        set({ user: mappedUser });
        return { success: true, data: u };
      }
      return { success: false, error: 'User data not found' };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  updateUserProfile: async (data) => {
    try {
      const res = await apiClient.patch('/users/me', data);
      if (res.data?.success) {
        await get().fetchUserProfile();
        return { success: true, data: res.data.data };
      }
      return { success: false, error: 'Update failed' };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchChitGroupDetails: async (groupId: string) => {
    set({ selectedGroupDetailsLoading: true });
    try {
      const res = await apiClient.get(`/chit-groups/${groupId}`);
      if (res.data?.success && res.data?.data) {
        set({ selectedGroupDetails: res.data.data, selectedGroupDetailsLoading: false });
        return { success: true, data: res.data.data };
      }
      set({ selectedGroupDetailsLoading: false });
      return { success: false, error: 'Group not found' };
    } catch (err: any) {
      set({ selectedGroupDetailsLoading: false });
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchSubscriptionInstallments: async (subscriptionId: string) => {
    try {
      const res = await apiClient.get(`/subscriptions/${subscriptionId}/installments`);
      if (res.data?.success && res.data?.data) {
        set((state) => ({
          subscriptionInstallments: {
            ...state.subscriptionInstallments,
            [subscriptionId]: res.data.data,
          },
        }));
        return { success: true, data: res.data.data };
      }
      return { success: false, error: 'Failed to fetch installments' };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  approveSuretyPackage: async (suretyId: string) => {
    try {
      const res = await apiClient.post(`/sureties/${suretyId}/approve`);
      await Promise.all([get().fetchActivePrizeClaim(), get().fetchAdminDashboard()]);
      return { success: true, data: res.data?.data };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  closeAuctionAdmin: async (auctionId: string) => {
    try {
      const res = await apiClient.post(`/auctions/${auctionId}/close`);
      get().closeCurrentAuction(res.data?.data);
      await get().fetchAdminDashboard();
      return { success: true, data: res.data?.data };
    } catch (err: any) {
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  fetchAdminLedger: async (filters) => {
    set({ adminLedgerLoading: true });
    try {
      const params = new URLSearchParams();
      if (filters?.groupId) params.append('groupId', filters.groupId);
      if (filters?.subscriptionId) params.append('subscriptionId', filters.subscriptionId);
      if (filters?.from) params.append('from', filters.from);
      if (filters?.to) params.append('to', filters.to);

      const queryStr = params.toString();
      const res = await apiClient.get(`/admin/ledger${queryStr ? `?${queryStr}` : ''}`);
      if (res.data?.success) {
        const items = res.data.data?.items || res.data.data || [];
        set({ adminLedger: items, adminLedgerLoading: false });
        return { success: true, data: items };
      }
      set({ adminLedgerLoading: false });
      return { success: false, error: 'Could not fetch ledger' };
    } catch (err: any) {
      set({ adminLedgerLoading: false });
      return { success: false, error: err.response?.data?.error || err.message };
    }
  },

  setOffline: (offline) => {
    const wasOffline = get().isOffline;
    set({
      isOffline: offline,
      lastSynced: new Date().toLocaleTimeString('en-IN'),
    });
    if (wasOffline && !offline) {
      get().reSyncAll();
    }
  },

  reSyncAll: async () => {
    const state = get();
    const tasks: Promise<any>[] = [state.fetchAvailableGroups()];
    if (state.user?.id) {
      tasks.push(state.fetchActiveChits());
      tasks.push(state.fetchPaymentHistory());
      tasks.push(state.fetchUserProfile());
      tasks.push(state.fetchCurrentAuction());
      tasks.push(state.fetchServerNotifications());
      if (state.user.role === 'admin') {
        tasks.push(state.fetchAdminDashboard());
        tasks.push(state.fetchPendingKyc());
        tasks.push(state.fetchPendingDocuments());
      }
    }
    await Promise.allSettled(tasks);
    set({ lastSynced: new Date().toLocaleTimeString('en-IN') });
  },
}));

// Global hooks for reactive connectivity and session expiration
onConnectivityChange((isOnline) => {
  useAppStore.getState().setOffline(!isOnline);
});

onUnauthorized(() => {
  useAppStore.getState().logout();
});

