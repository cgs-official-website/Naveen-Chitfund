import { query } from '../db.js';
import { ApiError } from '../middleware/errorHandler.js';

/**
 * Passbook data service.
 *
 * Every figure here is derived from real rows (payments, installments, ledger_entries,
 * chit_auctions, disbursals). Nothing is estimated or hard coded:
 *
 *  - Due dates: installments.due_date when it is set, otherwise the same rule the Chit Details
 *    screen uses - first scheduled auction date + (month - first auction month) months, keeping
 *    the day-of-month (clamped to month end). No auction scheduled yet => due date is null.
 *  - Dividend adjusted for month N = the DIVIDEND ledger entry this subscription received from
 *    the auction of month N.
 *  - Status: PAID / OVERDUE (unpaid and due date passed) / PENDING (earliest unpaid, not yet
 *    overdue) / UPCOMING (later unpaid installments).
 *  - Prize received = disbursals.net_payout_paise once the payout is DISBURSED, else null.
 */

const IST = 'Asia/Kolkata';

const istParts = (date) => {
    const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: IST,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
    const [y, m, d] = fmt.format(date).split('-').map(Number);
    return { y, m, d };
};

const pad = (n) => String(n).padStart(2, '0');
const toIso = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;

export const todayIso = () => toIso(istParts(new Date()));

// date (y/m/d, m is 1-12) + N months, same day-of-month, clamped (31 Jan + 1 => 28/29 Feb)
const addMonthsKeepDay = ({ y, m, d }, monthsToAdd) => {
    const idx = y * 12 + (m - 1) + monthsToAdd;
    const ty = Math.floor(idx / 12);
    const tm = (idx % 12) + 1;
    const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    return { y: ty, m: tm, d: Math.min(d, lastDay) };
};

const dateOnlyToIso = (value) => {
    if (!value) return null;
    if (value instanceof Date) return toIso({ y: value.getFullYear(), m: value.getMonth() + 1, d: value.getDate() });
    return String(value).slice(0, 10);
};

const paiseOf = (paise, rupees) =>
    paise !== null && paise !== undefined ? Number(paise) : Math.round(Number(rupees || 0) * 100);

const rupees = (paise) => Math.round(Number(paise || 0)) / 100;

/**
 * Earliest dated auction per chit group -> { groupId: {parts, month} }
 */
export async function loadFirstAuctionAnchors(groupIds) {
    const anchors = {};
    if (!groupIds.length) return anchors;
    const { rows } = await query(
        `SELECT DISTINCT ON (chit_group_id) chit_group_id, month_number,
            COALESCE(scheduled_at, started_at) AS anchor_at
     FROM chit_auctions
     WHERE chit_group_id = ANY($1::uuid[]) AND COALESCE(scheduled_at, started_at) IS NOT NULL
     ORDER BY chit_group_id, month_number ASC, COALESCE(scheduled_at, started_at) ASC`,
        [groupIds]
    );
    for (const r of rows) {
        anchors[r.chit_group_id] = { parts: istParts(new Date(r.anchor_at)), month: Number(r.month_number) };
    }
    return anchors;
}

export function dueDateFor(installmentRow, anchor) {
    const stored = dateOnlyToIso(installmentRow.due_date);
    if (stored) return stored;
    if (!anchor) return null;
    return toIso(addMonthsKeepDay(anchor.parts, Number(installmentRow.month_number) - anchor.month));
}

/**
 * Classify installments. `rows` must be ordered by month_number.
 * Returns the same rows with { due, uiStatus, canPay }.
 *
 * Payment window rule (what the subscriber is allowed to pay today):
 *  - OVERDUE  : unpaid and due date already passed             -> open
 *  - PENDING  : unpaid and due date falls in the CURRENT month -> open
 *  - UPCOMING : due date falls in a LATER month                -> locked until that month starts
 * Installments are always paid in order, so only the earliest unpaid one has canPay = true;
 * paying it opens the next one only if that one is also overdue / due this month.
 * An installment with no due date yet (no auction scheduled) is locked, except the very first
 * installment of the chit which is open from the day the subscriber joins.
 */
export function classifyInstallments(rows, anchor, today = todayIso()) {
    const currentMonth = today.slice(0, 7); // YYYY-MM
    let firstUnpaidSeen = false;
    return rows.map((r) => {
        const due = dueDateFor(r, anchor);
        if (r.status === 'PAID') return { ...r, due, uiStatus: 'PAID', canPay: false };
        const isEarliestUnpaid = !firstUnpaidSeen;
        firstUnpaidSeen = true;

        let uiStatus;
        let open;
        if (due === null) {
            open = isEarliestUnpaid && Number(r.month_number) === 1;
            uiStatus = open ? 'PENDING' : 'UPCOMING';
        } else if (due < today) {
            uiStatus = 'OVERDUE';
            open = true;
        } else if (due.slice(0, 7) <= currentMonth) {
            uiStatus = 'PENDING';
            open = true;
        } else {
            uiStatus = 'UPCOMING';
            open = false;
        }
        return { ...r, due, uiStatus, canPay: open && isEarliestUnpaid };
    });
}

const fmtMonthStart = (due) =>
    new Date(`${due.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
    });

/**
 * Server-side guard used by the payment routes: throws 400 unless this installment is currently
 * payable (overdue or due this month, and no earlier installment is still unpaid).
 */
export async function assertInstallmentPayable({ installmentId, subscriptionId, chitGroupId }) {
    let groupId = chitGroupId;
    if (!groupId) {
        const sub = await query('SELECT chit_group_id FROM subscriptions WHERE id = $1', [subscriptionId]);
        groupId = sub.rows[0]?.chit_group_id;
    }
    const anchors = groupId ? await loadFirstAuctionAnchors([groupId]) : {};
    const { rows } = await query(
        `SELECT id, month_number, status, due_date FROM installments
     WHERE subscription_id = $1 ORDER BY month_number`,
        [subscriptionId]
    );
    const target = classifyInstallments(rows, anchors[groupId]).find((i) => String(i.id) === String(installmentId));
    if (!target || target.uiStatus === 'PAID' || target.canPay) return target || null;

    if (target.uiStatus === 'UPCOMING') {
        throw new ApiError(
            400,
            target.due
                ? `Month ${target.month_number} is not open yet. You can pay it from ${fmtMonthStart(target.due)}.`
                : `Month ${target.month_number} is not open yet.`
        );
    }
    throw new ApiError(400, 'Please pay the earlier pending installment first.');
}

/**
 * Real due information for every subscription of a user. Used to enrich /subscriptions/mine so
 * Home and Payments show the actual next due date instead of a placeholder.
 * Returns { [subscriptionId]: { total_paid, next_due_date, next_due_month, next_installment_id,
 *                               is_overdue, overdue_count } }
 */
export async function getDueSummaryForUser(userId) {
    const subsRes = await query(`SELECT id, chit_group_id FROM subscriptions WHERE user_id = $1`, [userId]);
    if (!subsRes.rows.length) return {};
    const subIds = subsRes.rows.map((s) => s.id);
    const groupIds = [...new Set(subsRes.rows.map((s) => s.chit_group_id))];

    const [anchors, instRes, paidRes] = await Promise.all([
        loadFirstAuctionAnchors(groupIds),
        query(
            `SELECT id, subscription_id, month_number, amount_due::float AS amount_due, status, due_date
       FROM installments WHERE subscription_id = ANY($1::uuid[])
       ORDER BY subscription_id, month_number`,
            [subIds]
        ),
        query(
            `SELECT subscription_id, COALESCE(SUM(COALESCE(amount_paise, ROUND(amount * 100))), 0)::bigint AS paid_paise
       FROM payments WHERE subscription_id = ANY($1::uuid[]) AND status = 'SUCCESS'
       GROUP BY subscription_id`,
            [subIds]
        ),
    ]);

    const paidBySub = Object.fromEntries(paidRes.rows.map((r) => [r.subscription_id, Number(r.paid_paise)]));
    const instBySub = {};
    for (const r of instRes.rows) (instBySub[r.subscription_id] ||= []).push(r);

    const today = todayIso();
    const out = {};
    for (const s of subsRes.rows) {
        const classified = classifyInstallments(instBySub[s.id] || [], anchors[s.chit_group_id], today);
        const next = classified.find((i) => i.uiStatus !== 'PAID');
        out[s.id] = {
            total_paid: rupees(paidBySub[s.id] || 0),
            next_due_date: next ? next.due : null,
            next_due_month: next ? Number(next.month_number) : null,
            next_installment_id: next ? next.id : null,
            is_overdue: classified.some((i) => i.uiStatus === 'OVERDUE'),
            overdue_count: classified.filter((i) => i.uiStatus === 'OVERDUE').length,
        };
    }
    return out;
}

export const receiptNumberFor = (payment) => {
    const d = istParts(new Date(payment.created_at));
    return `NCF-R-${d.y}${pad(d.m)}${pad(d.d)}-${String(payment.id).replace(/-/g, '').slice(0, 6).toUpperCase()}`;
};

/**
 * Full passbook for ONE subscription owned by `userId`.
 */
export async function buildPassbook(userId, subscriptionId) {
    const subRes = await query(
        `SELECT s.id, s.user_id, s.chit_group_id, s.ticket_number, s.subscriber_status, s.prized_month, s.joined_at,
            cg.name AS group_name, cg.chit_amount::float AS chit_amount, cg.duration_months,
            cg.foreman_commission_pct::float AS commission_pct, cg.status AS group_status,
            cg.registrar_state_code, cg.dividend_distribution_policy, cg.pso_number, cg.fdr_number,
            u.full_name AS subscriber_name, u.phone AS subscriber_phone,
            (SELECT f.full_name FROM users f WHERE f.id = cg.foreman_id) AS foreman_name
     FROM subscriptions s
     JOIN chit_groups cg ON cg.id = s.chit_group_id
     JOIN users u ON u.id = s.user_id
     WHERE s.id = $1`,
        [subscriptionId]
    );
    if (!subRes.rows.length) throw new ApiError(404, 'Subscription not found');
    const sub = subRes.rows[0];

    if (sub.user_id !== userId) throw new ApiError(403, 'Not authorized to view this passbook');

    const [anchors, instRes, payRes, divRes, prizeRes, auctionRes, perHeadRes, disbRes] = await Promise.all([
        loadFirstAuctionAnchors([sub.chit_group_id]),
        query(
            `SELECT id, month_number, amount_due::float AS amount_due, amount_due_paise, status, due_date
       FROM installments WHERE subscription_id = $1 ORDER BY month_number`,
            [subscriptionId]
        ),
        query(
            `SELECT id, installment_id, amount::float AS amount, amount_paise, razorpay_order_id,
              razorpay_payment_id, created_at
       FROM payments WHERE subscription_id = $1 AND status = 'SUCCESS' ORDER BY created_at ASC`,
            [subscriptionId]
        ),
        query(
            `SELECT ca.month_number, COALESCE(le.amount_paise, ROUND(le.amount * 100))::bigint AS paise, le.auction_id
       FROM ledger_entries le JOIN chit_auctions ca ON ca.id = le.auction_id
       WHERE le.subscription_id = $1 AND le.entry_type = 'DIVIDEND'`,
            [subscriptionId]
        ),
        query(
            `SELECT COALESCE(amount_paise, ROUND(amount * 100))::bigint AS paise
       FROM ledger_entries WHERE subscription_id = $1 AND entry_type = 'PRIZE_PAYOUT'
       ORDER BY created_at DESC LIMIT 1`,
            [subscriptionId]
        ),
        query(
            `SELECT ca.id, ca.month_number, ca.status, ca.winning_bid_pct::float AS winning_bid_pct,
              ca.winning_subscription_id, ca.closed_at, ca.scheduled_at,
              ws.ticket_number AS winner_ticket, wu.full_name AS winner_name
       FROM chit_auctions ca
       LEFT JOIN subscriptions ws ON ws.id = ca.winning_subscription_id
       LEFT JOIN users wu ON wu.id = ws.user_id
       WHERE ca.chit_group_id = $1 AND ca.status IN ('COMPLETED', 'NO_BIDS')
       ORDER BY ca.month_number ASC, ca.closed_at ASC`,
            [sub.chit_group_id]
        ),
        query(
            `SELECT auction_id, MIN(COALESCE(amount_paise, ROUND(amount * 100)))::bigint AS per_head_paise,
              COUNT(*)::int AS recipients
       FROM ledger_entries
       WHERE chit_group_id = $1 AND entry_type = 'DIVIDEND' AND auction_id IS NOT NULL
       GROUP BY auction_id`,
            [sub.chit_group_id]
        ),
        query(
            `SELECT status, net_payout_paise, gross_amount_paise, discount_amount_paise, disbursed_at,
              bank_reference_utr, payment_mode
       FROM disbursals WHERE subscription_id = $1 ORDER BY created_at DESC LIMIT 1`,
            [subscriptionId]
        ),
    ]);

    // ---- lookups -------------------------------------------------------------------------
    const payByInstallment = {};
    for (const p of payRes.rows) if (p.installment_id) payByInstallment[p.installment_id] = p;
    const dividendByMonth = {};
    const dividendByAuction = {};
    for (const d of divRes.rows) {
        dividendByMonth[d.month_number] = (dividendByMonth[d.month_number] || 0) + Number(d.paise);
        dividendByAuction[d.auction_id] = Number(d.paise);
    }
    const perHeadByAuction = Object.fromEntries(
        perHeadRes.rows.map((r) => [r.auction_id, { paise: Number(r.per_head_paise), recipients: r.recipients }])
    );

    // ---- installments --------------------------------------------------------------------
    const classified = classifyInstallments(instRes.rows, anchors[sub.chit_group_id]);
    const installments = classified.map((i) => {
        const amountPaise = paiseOf(i.amount_due_paise, i.amount_due);
        const dividendPaise = dividendByMonth[i.month_number] || 0;
        const pay = payByInstallment[i.id];
        return {
            installment_id: i.id,
            month: Number(i.month_number),
            due_date: i.due,
            amount: rupees(amountPaise),
            dividend_adjusted: rupees(dividendPaise),
            status: i.uiStatus,
            can_pay: i.canPay,
            paid_on: pay ? pay.created_at : null,
            paid_amount: pay ? rupees(paiseOf(pay.amount_paise, pay.amount)) : null,
            payment_id: pay ? pay.id : null,
            receipt_no: pay ? receiptNumberFor(pay) : null,
        };
    });

    // ---- transactions summary ------------------------------------------------------------
    const totalPaidPaise = payRes.rows.reduce((sum, p) => sum + paiseOf(p.amount_paise, p.amount), 0);
    const totalDividendPaise = Object.values(dividendByMonth).reduce((a, b) => a + b, 0);
    const disb = disbRes.rows[0] || null;
    const prizeReceived = disb && disb.status === 'DISBURSED';
    const totalInstallments = installments.length || Number(sub.duration_months);
    const paidCount = installments.filter((i) => i.status === 'PAID').length;
    const next = installments.find((i) => i.status !== 'PAID') || null;

    const summary = {
        total_paid: rupees(totalPaidPaise),
        total_dividend_earned: rupees(totalDividendPaise),
        net_cost: rupees(totalPaidPaise - totalDividendPaise),
        prize: {
            received: Boolean(prizeReceived),
            amount: prizeReceived ? rupees(Number(disb.net_payout_paise)) : null,
            disbursed_at: prizeReceived ? disb.disbursed_at : null,
            utr: prizeReceived ? disb.bank_reference_utr : null,
            // 'Not Yet' unless disbursed; stage tells the user where the prize is
            stage: prizeReceived
                ? 'DISBURSED'
                : disb
                    ? disb.status
                    : sub.subscriber_status === 'SB'
                        ? 'SURETY_PENDING'
                        : sub.subscriber_status === 'PS'
                            ? 'PAYOUT_PENDING'
                            : 'NOT_WON',
            expected_amount: prizeRes.rows[0] ? rupees(Number(prizeRes.rows[0].paise)) : null,
        },
        installments_paid: paidCount,
        installments_total: totalInstallments,
        overdue_count: installments.filter((i) => i.status === 'OVERDUE').length,
        next_installment: next
            ? { month: next.month, due_date: next.due_date, amount: next.amount, status: next.status }
            : null,
    };

    // ---- auction results -----------------------------------------------------------------
    const chitAmount = Number(sub.chit_amount);
    const auctions = auctionRes.rows.map((a) => {
        const won = a.status === 'COMPLETED' && a.winning_subscription_id === sub.id;
        const perHead = perHeadByAuction[a.id];
        const discountPaise =
            a.status === 'COMPLETED' ? Math.round((chitAmount * 100 * Number(a.winning_bid_pct || 0)) / 100) : null;
        return {
            auction_id: a.id,
            month: Number(a.month_number),
            status: a.status,
            winner_name: a.status === 'COMPLETED' ? a.winner_name : null,
            winner_ticket: a.status === 'COMPLETED' ? a.winner_ticket : null,
            winning_discount_pct: a.status === 'COMPLETED' ? a.winning_bid_pct : null,
            winning_discount_amount: discountPaise !== null ? rupees(discountPaise) : null,
            dividend_per_head: perHead ? rupees(perHead.paise) : a.status === 'COMPLETED' ? 0 : null,
            my_dividend: a.status === 'COMPLETED' ? rupees(dividendByAuction[a.id] || 0) : null,
            is_mine: won,
            prize_amount: won ? rupees(Math.round(chitAmount * 100) - discountPaise) : null,
            closed_at: a.closed_at,
        };
    });

    // ---- receipts ------------------------------------------------------------------------
    const monthByInstallment = Object.fromEntries(instRes.rows.map((i) => [i.id, Number(i.month_number)]));
    const receipts = payRes.rows
        .map((p) => ({
            payment_id: p.id,
            receipt_no: receiptNumberFor(p),
            month: p.installment_id ? monthByInstallment[p.installment_id] || null : null,
            amount: rupees(paiseOf(p.amount_paise, p.amount)),
            paid_at: p.created_at,
            reference: p.razorpay_payment_id || p.razorpay_order_id || null,
        }))
        .reverse(); // newest first

    return {
        subscription: {
            id: sub.id,
            ticket_number: sub.ticket_number,
            subscriber_status: sub.subscriber_status,
            prized_month: sub.prized_month,
            joined_at: sub.joined_at,
            subscriber_name: sub.subscriber_name,
            subscriber_phone: sub.subscriber_phone,
        },
        group: {
            id: sub.chit_group_id,
            name: sub.group_name,
            chit_amount: chitAmount,
            duration_months: Number(sub.duration_months),
            commission_pct: sub.commission_pct,
            status: sub.group_status,
            state_code: sub.registrar_state_code,
            dividend_policy: sub.dividend_distribution_policy,
            pso_number: sub.pso_number,
            fdr_number: sub.fdr_number,
            foreman_name: sub.foreman_name,
        },
        summary,
        installments,
        auctions,
        receipts,
        generated_at: new Date().toISOString(),
    };
}

/** One receipt (owner only) with everything the PDF needs. */
export async function buildReceipt(userId, subscriptionId, paymentId) {
    const passbook = await buildPassbook(userId, subscriptionId);
    const receipt = passbook.receipts.find((r) => r.payment_id === paymentId);
    if (!receipt) throw new ApiError(404, 'Receipt not found');
    const inst = passbook.installments.find((i) => i.payment_id === paymentId) || null;
    return { passbook, receipt, installment: inst };
}
