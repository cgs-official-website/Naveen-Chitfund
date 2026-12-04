import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    RefreshControl,
    ActivityIndicator,
    Linking,
} from 'react-native';
import { useTheme } from '../../core/theme/ThemeProvider';
import { Card } from '../../core/components/Card';
import { Button } from '../../core/components/Button';
import { TransparencyBadge } from '../../core/components/TransparencyBadge';
import { Alert } from '../../core/components/CustomAlertModal';
import { useAppStore } from '../../store/useAppStore';
import { apiClient } from '../../core/networking/apiClient';
import { formatINR, formatDate, DUE_DATE_PENDING_TEXT } from '../../core/utils/format';
import {
    ArrowLeft,
    ChevronDown,
    ChevronUp,
    Download,
    FileText,
    Trophy,
    Gavel,
    Receipt,
    AlertTriangle,
    Check,
} from 'lucide-react-native';

const TABS = [
    { key: 'transactions', label: 'Transactions' },
    { key: 'installments', label: 'Installments' },
    { key: 'auctions', label: 'Auction Results' },
    { key: 'receipts', label: 'Receipts' },
];

const prizeStageText = (prize, prizedMonth) => {
    switch (prize.stage) {
        case 'SURETY_PENDING':
            return `Won in Month ${prizedMonth || '-'}. Complete the surety to receive your prize.`;
        case 'PAYOUT_PENDING':
        case 'PENDING':
            return 'Surety approved. Payout is being arranged.';
        case 'PROCESSING':
            return 'Payout is being processed.';
        case 'FAILED':
            return 'Payout failed. Please contact your foreman.';
        case 'NOT_WON':
        default:
            return "You haven't won an auction in this chit yet.";
    }
};

export const PassbookScreen = ({ onBack, onNavigateToDiscovery }) => {
    const { theme, typography } = useTheme();
    const { activeChits, activeChitsLoading, fetchActiveChits, makePayment, fetchPaymentHistory } = useAppStore();

    const [selectedId, setSelectedId] = useState(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [activeTab, setActiveTab] = useState('transactions');
    const [passbook, setPassbook] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [refreshing, setRefreshing] = useState(false);
    const [paying, setPaying] = useState(false);
    const [downloadingKey, setDownloadingKey] = useState(null);
    const requestRef = useRef(0);

    // Make sure the list of joined chits is current
    useEffect(() => {
        fetchActiveChits();
    }, [fetchActiveChits]);

    // Default (or repair) the selection once chits are known
    useEffect(() => {
        if (!activeChits.length) {
            setSelectedId(null);
            return;
        }
        if (!selectedId || !activeChits.some((c) => c.id === selectedId)) {
            setSelectedId(activeChits[0].id);
        }
    }, [activeChits, selectedId]);

    const loadPassbook = useCallback(
        async (subscriptionId, { silent = false } = {}) => {
            if (!subscriptionId) return;
            const reqId = ++requestRef.current;
            if (!silent) setLoading(true);
            setError(null);
            try {
                const res = await apiClient.get(`/passbook/${subscriptionId}`);
                if (reqId !== requestRef.current) return; // a newer selection superseded this one
                setPassbook(res.data?.data || null);
            } catch (e) {
                if (reqId !== requestRef.current) return;
                setError(e.message || 'Could not load passbook');
            } finally {
                if (reqId === requestRef.current) setLoading(false);
            }
        },
        []
    );

    useEffect(() => {
        setPassbook(null);
        loadPassbook(selectedId);
    }, [selectedId, loadPassbook]);

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await Promise.all([fetchActiveChits(), loadPassbook(selectedId, { silent: true })]);
        setRefreshing(false);
    }, [fetchActiveChits, loadPassbook, selectedId]);

    const selectedChit = activeChits.find((c) => c.id === selectedId) || null;

    const handlePay = (inst) => {
        Alert.alert(
            'Pay Installment',
            `Pay ${formatINR(inst.amount)} for Month ${inst.month} of ${passbook.group.name}?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Pay Now',
                    onPress: async () => {
                        setPaying(true);
                        const res = await makePayment(selectedId, inst.amount);
                        setPaying(false);
                        if (res?.success) {
                            await loadPassbook(selectedId, { silent: true });
                            Alert.alert('Payment Successful', `${formatINR(inst.amount)} received. Your receipt is in the Receipts tab.`);
                        } else {
                            Alert.alert('Payment Failed', res?.error || 'Could not process the payment.');
                        }
                    },
                },
            ]
        );
    };

    const downloadPdf = async (key, body) => {
        if (downloadingKey) return;
        setDownloadingKey(key);
        try {
            const res = await apiClient.post(`/passbook/${selectedId}/download-link`, body);
            const path = res.data?.data?.path;
            if (!path) throw new Error('No download link received');
            await Linking.openURL(`${apiClient.defaults.baseURL}${path}`);
        } catch (e) {
            Alert.alert('Download Failed', e.message || 'Could not download the PDF. Please try again.');
        } finally {
            setDownloadingKey(null);
        }
    };

    // ── status chip colours ──
    const statusStyle = (status) => {
        switch (status) {
            case 'PAID':
                return { bg: theme.semantic.successBg, fg: theme.semantic.success };
            case 'PENDING':
                return { bg: theme.semantic.warningBg, fg: theme.semantic.warning };
            case 'OVERDUE':
                return { bg: theme.semantic.errorBg, fg: theme.semantic.error };
            default:
                return { bg: theme.surface.cardSubtle, fg: theme.text.muted };
        }
    };

    // ── Empty state: not enrolled anywhere ──
    if (!activeChitsLoading && activeChits.length === 0) {
        return (
            <View style={[styles.container, { backgroundColor: theme.surface.base, padding: 24 }]}>
                <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.7}>
                    <ArrowLeft size={20} color={theme.text.primary} />
                    <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8 }]}>Back</Text>
                </TouchableOpacity>
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <FileText size={44} color={theme.gold.accent} />
                    <Text style={[typography.h2, { color: theme.text.primary, marginTop: 12 }]}>No Passbook Yet</Text>
                    <Text style={[typography.bodyMedium, { color: theme.text.secondary, textAlign: 'center', marginTop: 6, marginBottom: 18 }]}>
                        Join a chit group and your payments, dividends and auction results will appear here.
                    </Text>
                    <Button title="Explore Chits" variant="primary" onPress={onNavigateToDiscovery} />
                </View>
            </View>
        );
    }

    const summary = passbook?.summary;
    const progressPct = summary && summary.installments_total
        ? Math.min(100, Math.round((summary.installments_paid / summary.installments_total) * 100))
        : 0;

    // ── tab bodies ─────────────────────────────────────────────────────────────
    const renderTransactions = () => {
        const prize = summary.prize;
        const tiles = [
            { label: 'Total Paid', value: formatINR(summary.total_paid), color: theme.text.primary },
            { label: 'Total Dividend Earned', value: formatINR(summary.total_dividend_earned), color: theme.semantic.success },
            { label: 'Net Cost', value: formatINR(summary.net_cost), color: theme.maroon.primary },
            {
                label: 'Prize Received',
                value: prize.received ? formatINR(prize.amount) : 'Not Yet',
                color: prize.received ? theme.semantic.success : theme.text.muted,
            },
        ];
        return (
            <View style={{ marginTop: 14 }}>
                <View style={styles.tileGrid}>
                    {tiles.map((t) => (
                        <Card key={t.label} style={styles.tile} padding={14}>
                            <Text style={[typography.caption, { color: theme.text.secondary }]}>{t.label}</Text>
                            <Text style={[typography.numericLarge, { color: t.color, fontSize: 19, marginTop: 6 }]} numberOfLines={1} adjustsFontSizeToFit>
                                {t.value}
                            </Text>
                        </Card>
                    ))}
                </View>

                <Card variant="goldAccent" style={{ marginTop: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Trophy size={18} color={prize.received ? theme.semantic.success : theme.gold.accent} />
                        <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8 }]}>
                            {prize.received ? 'Prize Disbursed' : 'Prize Status'}
                        </Text>
                    </View>
                    {prize.received ? (
                        <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 6, lineHeight: 18 }]}>
                            {formatINR(prize.amount)} paid out{prize.disbursed_at ? ` on ${formatDate(prize.disbursed_at)}` : ''}
                            {prize.utr ? ` · UTR ${prize.utr}` : ''}.
                        </Text>
                    ) : (
                        <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 6, lineHeight: 18 }]}>
                            {prizeStageText(prize, passbook.subscription.prized_month)}
                            {prize.expected_amount ? ` Prize amount: ${formatINR(prize.expected_amount)}.` : ''}
                        </Text>
                    )}
                </Card>

                <Text style={[typography.caption, { color: theme.text.muted, marginTop: 10, lineHeight: 16 }]}>
                    Net cost = total paid minus total dividend earned.
                </Text>
            </View>
        );
    };

    const renderInstallments = () => (
        <View style={{ marginTop: 14 }}>
            {passbook.installments.map((inst) => {
                const st = statusStyle(inst.status);
                const needsAction = inst.can_pay && (inst.status === 'PENDING' || inst.status === 'OVERDUE');
                return (
                    <View
                        key={inst.installment_id}
                        style={[
                            styles.instRow,
                            {
                                backgroundColor: inst.status === 'OVERDUE' ? theme.semantic.errorBg : needsAction ? theme.maroon.primary + '10' : theme.surface.card,
                                borderColor: inst.status === 'OVERDUE' ? theme.semantic.error + '55' : needsAction ? theme.maroon.primary + '40' : theme.surface.border,
                            },
                        ]}
                    >
                        <View style={styles.rowTop}>
                            <View style={[styles.monthBadge, { backgroundColor: theme.maroon.primary + '15' }]}>
                                <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700' }]}>M{inst.month}</Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: 10 }}>
                                <Text style={[typography.h3, { color: theme.text.primary }]}>{formatINR(inst.amount)}</Text>
                                <Text style={[typography.caption, { color: theme.text.secondary }]}>
                                    Due: {formatDate(inst.due_date) || DUE_DATE_PENDING_TEXT}
                                </Text>
                            </View>
                            <View style={[styles.statusChip, { backgroundColor: st.bg }]}>
                                <Text style={[typography.caption, { color: st.fg, fontWeight: '700' }]}>{inst.status}</Text>
                            </View>
                        </View>

                        {(inst.dividend_adjusted > 0 || inst.paid_on) && (
                            <View style={[styles.rowMeta, { borderTopColor: theme.surface.border }]}>
                                {inst.dividend_adjusted > 0 ? (
                                    <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '600' }]}>
                                        Dividend adjusted: {formatINR(inst.dividend_adjusted)}
                                    </Text>
                                ) : (
                                    <View />
                                )}
                                {inst.paid_on ? (
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>Paid {formatDate(inst.paid_on)}</Text>
                                ) : null}
                            </View>
                        )}

                        {needsAction && (
                            <Button
                                title={paying ? 'Processing...' : `Pay Now · ${formatINR(inst.amount)}`}
                                size="sm"
                                variant="primary"
                                loading={paying}
                                onPress={() => handlePay(inst)}
                                style={{ marginTop: 10 }}
                            />
                        )}
                    </View>
                );
            })}
        </View>
    );

    const renderAuctions = () => {
        if (!passbook.auctions.length) {
            return (
                <Card style={styles.emptyCard}>
                    <Gavel size={30} color={theme.gold.accent} />
                    <Text style={[typography.h3, { color: theme.text.primary, marginTop: 10 }]}>No auctions completed yet</Text>
                    <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4 }]}>
                        Results appear here after each monthly auction closes.
                    </Text>
                </Card>
            );
        }
        return (
            <View style={{ marginTop: 14 }}>
                {[...passbook.auctions].reverse().map((a) => {
                    if (a.status === 'NO_BIDS') {
                        return (
                            <Card key={a.auction_id} style={styles.auctionCard} padding={14}>
                                <View style={styles.rowTop}>
                                    <View style={[styles.monthBadge, { backgroundColor: theme.surface.cardSubtle }]}>
                                        <Text style={[typography.caption, { color: theme.text.muted, fontWeight: '700' }]}>M{a.month}</Text>
                                    </View>
                                    <View style={{ flex: 1, marginLeft: 10 }}>
                                        <Text style={[typography.h3, { color: theme.text.secondary }]}>No bids placed</Text>
                                        <Text style={[typography.caption, { color: theme.text.muted }]}>
                                            Closed {formatDate(a.closed_at)} · to be rescheduled
                                        </Text>
                                    </View>
                                </View>
                            </Card>
                        );
                    }
                    return (
                        <View
                            key={a.auction_id}
                            style={[
                                styles.auctionCard,
                                styles.auctionWon,
                                a.is_mine
                                    ? { backgroundColor: theme.gold.accent + '22', borderColor: theme.gold.accent, borderWidth: 1.5 }
                                    : { backgroundColor: theme.surface.card, borderColor: theme.surface.border },
                            ]}
                        >
                            <View style={styles.rowTop}>
                                <View style={[styles.monthBadge, { backgroundColor: a.is_mine ? theme.gold.accent + '44' : theme.maroon.primary + '15' }]}>
                                    <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700' }]}>M{a.month}</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={[typography.h3, { color: theme.text.primary }]} numberOfLines={1}>
                                        {a.winner_name || `Ticket #${a.winner_ticket}`}
                                        {a.is_mine ? ' (You)' : ''}
                                    </Text>
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>
                                        Winner · Ticket #{a.winner_ticket} · {formatDate(a.closed_at)}
                                    </Text>
                                </View>
                                {a.is_mine && (
                                    <View style={[styles.statusChip, { backgroundColor: theme.gold.accent }]}>
                                        <Trophy size={12} color={theme.maroon.deep} />
                                        <Text style={[typography.caption, { color: theme.maroon.deep, fontWeight: '800', marginLeft: 4 }]}>YOU WON</Text>
                                    </View>
                                )}
                            </View>

                            <View style={[styles.rowMeta, { borderTopColor: theme.surface.border, marginTop: 10 }]}>
                                <View>
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>Winning Discount</Text>
                                    <Text style={[typography.numericMedium, { color: theme.maroon.primary, fontWeight: '700' }]}>
                                        {a.winning_discount_pct}% · {formatINR(a.winning_discount_amount)}
                                    </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>Dividend / Head</Text>
                                    <Text style={[typography.numericMedium, { color: theme.semantic.success, fontWeight: '700' }]}>
                                        {formatINR(a.dividend_per_head)}
                                    </Text>
                                </View>
                            </View>

                            {a.is_mine ? (
                                <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700', marginTop: 8 }]}>
                                    Prize amount: {formatINR(a.prize_amount)}
                                </Text>
                            ) : a.my_dividend > 0 ? (
                                <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '600', marginTop: 8 }]}>
                                    Your dividend: {formatINR(a.my_dividend)}
                                </Text>
                            ) : null}
                        </View>
                    );
                })}
            </View>
        );
    };

    const renderReceipts = () => (
        <View style={{ marginTop: 14 }}>
            <Card variant="goldAccent">
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <FileText size={20} color={theme.gold.accent} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={[typography.h3, { color: theme.text.primary }]}>Full Passbook Statement</Text>
                        <Text style={[typography.caption, { color: theme.text.secondary }]}>
                            Transactions, installments, auction results and receipts in one PDF.
                        </Text>
                    </View>
                </View>
                <Button
                    title={downloadingKey === 'statement' ? 'Preparing...' : 'Download Statement PDF'}
                    variant="primary"
                    size="sm"
                    loading={downloadingKey === 'statement'}
                    icon={<Download size={16} color="#FFFFFF" />}
                    onPress={() => downloadPdf('statement', { type: 'statement' })}
                    style={{ marginTop: 12 }}
                />
            </Card>

            <Text style={[typography.caption, { color: theme.text.secondary, fontWeight: '700', marginTop: 16, marginBottom: 8, letterSpacing: 0.5 }]}>
                PAYMENT RECEIPTS ({passbook.receipts.length})
            </Text>

            {passbook.receipts.length === 0 ? (
                <Card style={styles.emptyCard}>
                    <Receipt size={30} color={theme.gold.accent} />
                    <Text style={[typography.h3, { color: theme.text.primary, marginTop: 10 }]}>No receipts yet</Text>
                    <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4 }]}>
                        A receipt is issued for every installment you pay.
                    </Text>
                </Card>
            ) : (
                passbook.receipts.map((r) => (
                    <Card key={r.payment_id} style={{ marginBottom: 8 }} padding={12}>
                        <View style={styles.rowTop}>
                            <View style={[styles.monthBadge, { backgroundColor: theme.semantic.successBg }]}>
                                <Check size={16} color={theme.semantic.success} />
                            </View>
                            <View style={{ flex: 1, marginLeft: 10 }}>
                                <Text style={[typography.h3, { color: theme.text.primary }]}>
                                    {formatINR(r.amount)}{r.month ? ` · Month ${r.month}` : ''}
                                </Text>
                                <Text style={[typography.caption, { color: theme.text.secondary }]} numberOfLines={1}>
                                    {r.receipt_no} · {formatDate(r.paid_at)}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => downloadPdf(r.payment_id, { type: 'receipt', paymentId: r.payment_id })}
                                disabled={Boolean(downloadingKey)}
                                activeOpacity={0.7}
                                style={[styles.dlBtn, { borderColor: theme.maroon.primary }]}
                            >
                                {downloadingKey === r.payment_id ? (
                                    <ActivityIndicator size="small" color={theme.maroon.primary} />
                                ) : (
                                    <>
                                        <Download size={14} color={theme.maroon.primary} />
                                        <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700', marginLeft: 4 }]}>PDF</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                    </Card>
                ))
            )}
        </View>
    );

    return (
        <ScrollView
            style={[styles.container, { backgroundColor: theme.surface.base }]}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[theme.maroon.primary]} tintColor={theme.maroon.primary} />
            }
        >
            <View style={styles.topNav}>
                <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.7}>
                    <ArrowLeft size={20} color={theme.text.primary} />
                    <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8 }]}>Back</Text>
                </TouchableOpacity>
                <Text style={[typography.h2, { color: theme.maroon.primary }]}>Passbook</Text>
            </View>

            {/* ── Chit selector (dropdown of every chit joined) ── */}
            <Text style={[typography.caption, { color: theme.text.secondary, fontWeight: '700', marginBottom: 6, letterSpacing: 0.5 }]}>
                SELECT CHIT
            </Text>
            {selectedChit && (
                <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={activeChits.length < 2}
                    onPress={() => setPickerOpen((o) => !o)}
                >
                    <Card variant="goldAccent" padding={14}>
                        <View style={styles.rowTop}>
                            <View style={{ flex: 1 }}>
                                <Text style={[typography.h2, { color: theme.text.primary }]} numberOfLines={1}>
                                    {selectedChit.chit_group_name}
                                </Text>
                                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                                    {formatINR(selectedChit.chit_amount)} · {selectedChit.installments_paid}/{selectedChit.total_installments} paid
                                </Text>
                                <TransparencyBadge status={selectedChit.subscriber_status} ticketNumber={selectedChit.ticket_number} style={{ marginTop: 8 }} />
                            </View>
                            {activeChits.length > 1 &&
                                (pickerOpen ? (
                                    <ChevronUp size={22} color={theme.maroon.primary} />
                                ) : (
                                    <ChevronDown size={22} color={theme.maroon.primary} />
                                ))}
                        </View>
                    </Card>
                </TouchableOpacity>
            )}

            {pickerOpen &&
                activeChits
                    .filter((c) => c.id !== selectedId)
                    .map((c) => (
                        <TouchableOpacity
                            key={c.id}
                            activeOpacity={0.8}
                            onPress={() => {
                                setSelectedId(c.id);
                                setPickerOpen(false);
                                setActiveTab('transactions');
                            }}
                            style={{ marginTop: 8 }}
                        >
                            <Card padding={12}>
                                <Text style={[typography.h3, { color: theme.text.primary }]} numberOfLines={1}>{c.chit_group_name}</Text>
                                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                                    {formatINR(c.chit_amount)} · Ticket #{c.ticket_number} · {c.subscriber_status} · {c.installments_paid}/{c.total_installments} paid
                                </Text>
                            </Card>
                        </TouchableOpacity>
                    ))}

            {/* ── Progress ── */}
            {summary && (
                <View style={{ marginTop: 14 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                        <Text style={[typography.caption, { color: theme.text.secondary, fontWeight: '600' }]}>
                            {summary.installments_paid}/{summary.installments_total} paid
                        </Text>
                        {summary.overdue_count > 0 ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <AlertTriangle size={13} color={theme.semantic.error} />
                                <Text style={[typography.caption, { color: theme.semantic.error, fontWeight: '700', marginLeft: 4 }]}>
                                    {summary.overdue_count} overdue
                                </Text>
                            </View>
                        ) : null}
                    </View>
                    <View style={[styles.progressTrack, { backgroundColor: theme.surface.border }]}>
                        <View style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: theme.semantic.success }]} />
                    </View>
                </View>
            )}

            {/* ── Tabs ── */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.tabsRow, { borderBottomColor: theme.surface.border }]}>
                {TABS.map((t) => (
                    <TouchableOpacity
                        key={t.key}
                        onPress={() => setActiveTab(t.key)}
                        style={[styles.tab, activeTab === t.key && { borderBottomColor: theme.maroon.primary }]}
                    >
                        <Text
                            style={[
                                typography.caption,
                                {
                                    color: activeTab === t.key ? theme.maroon.primary : theme.text.secondary,
                                    fontWeight: activeTab === t.key ? '700' : '500',
                                },
                            ]}
                        >
                            {t.label}
                        </Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>

            {loading && !passbook ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                    <ActivityIndicator color={theme.maroon.primary} />
                </View>
            ) : error ? (
                <Card style={styles.emptyCard}>
                    <Text style={[typography.h3, { color: theme.semantic.error }]}>Couldn't load passbook</Text>
                    <Text style={[typography.caption, { color: theme.text.secondary, textAlign: 'center', marginTop: 4, marginBottom: 12 }]}>{error}</Text>
                    <Button title="Try Again" variant="outline" size="sm" onPress={() => loadPassbook(selectedId)} />
                </Card>
            ) : passbook ? (
                <>
                    {activeTab === 'transactions' && renderTransactions()}
                    {activeTab === 'installments' && renderInstallments()}
                    {activeTab === 'auctions' && renderAuctions()}
                    {activeTab === 'receipts' && renderReceipts()}
                </>
            ) : null}
        </ScrollView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { padding: 18, paddingBottom: 140 }, // clearance for floating tab bar
    topNav: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
    backBtn: { flexDirection: 'row', alignItems: 'center' },
    rowTop: { flexDirection: 'row', alignItems: 'center' },
    rowMeta: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: 1,
    },
    progressTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
    progressFill: { height: 6, borderRadius: 3 },
    tabsRow: { marginTop: 14, borderBottomWidth: 1.5, flexGrow: 0 },
    tab: { paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: { width: '48%', flexGrow: 1 },
    instRow: { padding: 12, borderRadius: 10, borderWidth: 1, marginBottom: 8 },
    monthBadge: { width: 38, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    statusChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    auctionCard: { marginBottom: 8 },
    auctionWon: { padding: 12, borderRadius: 12, borderWidth: 1 },
    emptyCard: { marginTop: 14, alignItems: 'center', paddingVertical: 28 },
    dlBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 60,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 8,
        borderWidth: 1.2,
    },
});
