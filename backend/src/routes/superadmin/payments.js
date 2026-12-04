import express from 'express';
import { query } from '../../db.js';
import { asyncHandler, ApiError } from '../../middleware/errorHandler.js';
import { requireSuperAdmin } from '../../middleware/superadminAuth.js';
import { getPagination } from '../../utils/validate.js';
import { loadFirstAuctionAnchors, dueDateFor, todayIso } from '../../services/passbookService.js';
import {
  toCsv,
  renderTablePdf,
  formatIstDateTime,
  formatIstDate,
  formatPhone,
  slug,
  inr,
} from '../../services/exportService.js';

const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLLECTION_STATUSES = ['ALL', 'PAID', 'UNPAID', 'OVERDUE'];
const STATUS_LABEL = { ALL: 'All', PAID: 'Paid', UNPAID: 'Unpaid', OVERDUE: 'Overdue' };

const sendFile = (res, body, contentType, filename) => {
  res.set({
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Expose-Headers': 'Content-Disposition',
  });
  res.send(body);
};

const stamp = () => todayIso();

// =====================================================================================
// GET /api/v1/superadmin/payments/groups  - chit groups for the selector
// =====================================================================================
router.get(
  '/groups',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT cg.id, cg.name, cg.chit_amount::float AS chit_amount, cg.duration_months, cg.status,
              COUNT(s.id)::int AS subscriber_count
       FROM chit_groups cg
       LEFT JOIN subscriptions s ON s.chit_group_id = cg.id
       GROUP BY cg.id
       ORDER BY cg.created_at DESC`
    );
    const anchors = await loadFirstAuctionAnchors(rows.map((r) => r.id));
    const today = todayIso();
    const data = rows.map((g) => ({
      ...g,
      current_month: currentMonthOf(g.duration_months, anchors[g.id], today),
    }));
    res.json({ success: true, data });
  })
);

// Number of months whose due date has arrived (0 = not started / no auction scheduled yet)
function currentMonthOf(totalMonths, anchor, today) {
  if (!anchor) return 0;
  let current = 0;
  for (let m = 1; m <= totalMonths; m += 1) {
    const due = dueDateFor({ month_number: m, due_date: null }, anchor);
    if (due && due <= today) current = m;
  }
  return current;
}

// =====================================================================================
// Group collection: one chit group, one month, every subscriber with Paid/Unpaid/Overdue
// =====================================================================================
async function loadCollection({ groupId, month, status, q }) {
  if (!groupId || !UUID_RE.test(groupId)) throw new ApiError(400, 'Please select a chit group');

  const groupRes = await query(
    `SELECT cg.id, cg.name, cg.chit_amount::float AS chit_amount, cg.duration_months, cg.status,
            cg.registrar_state_code,
            (SELECT f.full_name FROM users f WHERE f.id = cg.foreman_id) AS foreman_name
     FROM chit_groups cg WHERE cg.id = $1`,
    [groupId]
  );
  if (!groupRes.rows.length) throw new ApiError(404, 'Chit group not found');
  const group = groupRes.rows[0];
  const totalMonths = Number(group.duration_months);
  const groupInstallment = Math.round((group.chit_amount / totalMonths) * 100) / 100;

  const [anchors, subsRes, instRes, payRes] = await Promise.all([
    loadFirstAuctionAnchors([groupId]),
    query(
      `SELECT s.id, s.ticket_number, s.subscriber_status, u.full_name, u.phone
       FROM subscriptions s JOIN users u ON u.id = s.user_id
       WHERE s.chit_group_id = $1 ORDER BY s.ticket_number`,
      [groupId]
    ),
    query(
      `SELECT i.id, i.subscription_id, i.month_number, i.amount_due::float AS amount_due, i.status, i.due_date
       FROM installments i JOIN subscriptions s ON s.id = i.subscription_id
       WHERE s.chit_group_id = $1`,
      [groupId]
    ),
    query(
      `SELECT DISTINCT ON (p.installment_id) p.installment_id, p.amount::float AS amount,
              p.razorpay_payment_id, p.razorpay_order_id, p.created_at
       FROM payments p JOIN subscriptions s ON s.id = p.subscription_id
       WHERE s.chit_group_id = $1 AND p.status = 'SUCCESS' AND p.installment_id IS NOT NULL
       ORDER BY p.installment_id, p.created_at DESC`,
      [groupId]
    ),
  ]);

  const anchor = anchors[groupId];
  const today = todayIso();

  // due date per month: a stored installments.due_date wins, otherwise first auction date + N months
  const storedDue = {};
  for (const i of instRes.rows) {
    const d = i.due_date ? dueDateFor(i, null) : null;
    if (d && !storedDue[i.month_number]) storedDue[i.month_number] = d;
  }
  const monthDue = (m) => storedDue[m] || dueDateFor({ month_number: m, due_date: null }, anchor);

  const months = Array.from({ length: totalMonths }, (_, k) => ({ month: k + 1, due_date: monthDue(k + 1) }));
  const currentMonth = months.filter((m) => m.due_date && m.due_date <= today).length;
  const monthsRemaining = Math.max(totalMonths - currentMonth, 0);

  const wanted = Number.parseInt(month, 10);
  const selectedMonth = wanted >= 1 && wanted <= totalMonths ? wanted : Math.max(currentMonth, 1);
  const selectedDue = monthDue(selectedMonth);

  const instBySub = {};
  for (const i of instRes.rows) (instBySub[i.subscription_id] ||= {})[i.month_number] = i;
  const payByInst = Object.fromEntries(payRes.rows.map((p) => [p.installment_id, p]));

  const all = subsRes.rows.map((s) => {
    const mine = instBySub[s.id] || {};
    const inst = mine[selectedMonth];
    const paid = inst?.status === 'PAID';
    const pay = inst ? payByInst[inst.id] : null;
    const rowStatus = paid ? 'PAID' : selectedDue && selectedDue < today ? 'OVERDUE' : 'UNPAID';
    const paidMonths = Object.values(mine).filter((i) => i.status === 'PAID').length;
    const overdueMonths = months.filter(
      (m) => m.due_date && m.due_date < today && mine[m.month]?.status !== 'PAID'
    ).length;
    return {
      subscription_id: s.id,
      ticket_number: s.ticket_number,
      subscriber_name: s.full_name,
      phone: s.phone,
      subscriber_status: s.subscriber_status,
      month: selectedMonth,
      due_date: selectedDue,
      amount_due: inst ? inst.amount_due : groupInstallment,
      amount_paid: paid ? (pay ? pay.amount : inst.amount_due) : null,
      status: rowStatus,
      paid_on: pay ? pay.created_at : null,
      payment_ref: pay ? pay.razorpay_payment_id || pay.razorpay_order_id : null,
      months_paid: paidMonths,
      total_months: totalMonths,
      overdue_months: overdueMonths,
    };
  });

  const count = (st) => all.filter((r) => r.status === st).length;
  const sum = (arr, key) => Math.round(arr.reduce((a, r) => a + Number(r[key] || 0), 0) * 100) / 100;
  const summary = {
    total_subscribers: all.length,
    slots: totalMonths,
    vacant_slots: Math.max(totalMonths - all.length, 0),
    paid: count('PAID'),
    unpaid: count('UNPAID'),
    overdue: count('OVERDUE'),
    expected: sum(all, 'amount_due'),
    collected: sum(all, 'amount_paid'),
    outstanding: sum(all.filter((r) => r.status !== 'PAID'), 'amount_due'),
  };

  const term = (q || '').trim().toLowerCase();
  const rows = all.filter(
    (r) =>
      (status === 'ALL' || r.status === status) &&
      (!term ||
        String(r.subscriber_name || '').toLowerCase().includes(term) ||
        String(r.phone || '').toLowerCase().includes(term) ||
        `#${r.ticket_number}` === term ||
        String(r.ticket_number) === term)
  );

  return {
    group: {
      id: group.id,
      name: group.name,
      chit_amount: group.chit_amount,
      status: group.status,
      foreman_name: group.foreman_name,
      installment_amount: groupInstallment,
    },
    schedule: {
      total_months: totalMonths,
      current_month: currentMonth,
      months_remaining: monthsRemaining,
      selected_month: selectedMonth,
      selected_due_date: selectedDue,
      started: currentMonth > 0,
      first_due_date: months[0]?.due_date || null,
      last_due_date: months[months.length - 1]?.due_date || null,
    },
    months,
    summary,
    rows,
  };
}

const collectionColumns = (totalMonths) => [
  { header: 'Ticket', type: 'text', width: 0.6, align: 'center', value: (r) => `#${r.ticket_number}` },
  { header: 'Subscriber', type: 'text', width: 1.8, value: (r) => r.subscriber_name },
  { header: 'Phone', type: 'text', width: 1.4, value: (r) => formatPhone(r.phone) },
  { header: 'Type', type: 'text', width: 0.6, align: 'center', value: (r) => r.subscriber_status },
  { header: 'Month', type: 'text', width: 0.6, align: 'center', value: (r) => `M${r.month}` },
  { header: 'Due Date', type: 'text', width: 1.1, value: (r) => formatIstDate(r.due_date) },
  { header: 'Amount Due (INR)', type: 'amount', width: 1.2, align: 'right', value: (r) => r.amount_due },
  { header: 'Amount Paid (INR)', type: 'amount', width: 1.2, align: 'right', value: (r) => r.amount_paid },
  { header: 'Status', type: 'status', width: 0.9, align: 'center', value: (r) => STATUS_LABEL[r.status].toUpperCase() },
  { header: 'Paid On', type: 'date', width: 1.3, value: (r) => formatIstDateTime(r.paid_on) },
  { header: 'Payment Ref', type: 'text', width: 2, value: (r) => r.payment_ref },
  { header: `Months Paid (of ${totalMonths})`, type: 'text', width: 1.4, align: 'center', value: (r) => r.months_paid },
  { header: 'Overdue Months', type: 'text', width: 1.15, align: 'center', value: (r) => r.overdue_months },
];

// GET /api/v1/superadmin/payments/collection?groupId&month&status=ALL|PAID|UNPAID|OVERDUE&q&page&limit&format=csv|pdf
router.get(
  '/collection',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const status = String(req.query.status || 'ALL').toUpperCase();
    if (!COLLECTION_STATUSES.includes(status)) throw new ApiError(400, 'status must be ALL, PAID, UNPAID or OVERDUE');
    const c = await loadCollection({
      groupId: req.query.groupId,
      month: req.query.month,
      status,
      q: req.query.q,
    });

    const format = req.query.format;
    if (format === 'csv' || format === 'pdf') {
      const base = `Collection_${slug(c.group.name)}_Month-${c.schedule.selected_month}_${STATUS_LABEL[status]}_${stamp()}`;
      if (format === 'csv') {
        return sendFile(res, toCsv(collectionColumns(c.schedule.total_months), c.rows), 'text/csv; charset=utf-8', `${base}.csv`);
      }
      const s = c.summary;
      const pdf = await renderTablePdf({
        title: 'Chit Collection Report',
        filters: [
          { label: 'Chit group', value: c.group.name },
          { label: 'Month', value: `${c.schedule.selected_month} of ${c.schedule.total_months}${c.schedule.selected_due_date ? ` (due ${formatIstDate(c.schedule.selected_due_date)})` : ''}` },
          { label: 'Status', value: STATUS_LABEL[status] },
          ...(req.query.q ? [{ label: 'Search', value: req.query.q }] : []),
          { label: 'Current month', value: c.schedule.started ? `${c.schedule.current_month} (${c.schedule.months_remaining} remaining)` : 'Not started' },
        ],
        summary: [
          { label: 'Subscribers', value: `${s.total_subscribers} / ${s.slots}` },
          { label: 'Paid', value: s.paid, color: '#0E7A4F' },
          { label: 'Unpaid', value: s.unpaid, color: '#B7791F' },
          { label: 'Overdue', value: s.overdue, color: '#B42318' },
          { label: 'Collected', value: inr(s.collected), color: '#0E7A4F' },
          { label: 'Outstanding', value: inr(s.outstanding), color: '#B42318' },
        ],
        columns: collectionColumns(c.schedule.total_months).filter((col) => !['Payment Ref'].includes(col.header)),
        rows: c.rows,
        totalsLabel: `Showing ${c.rows.length} of ${s.total_subscribers} subscribers`,
      });
      return sendFile(res, pdf, 'application/pdf', `${base}.pdf`);
    }

    const { page, limit, offset } = getPagination(req);
    res.json({
      success: true,
      group: c.group,
      schedule: c.schedule,
      months: c.months,
      summary: c.summary,
      data: c.rows.slice(offset, offset + limit),
      meta: { page, limit, total: c.rows.length, totalPages: Math.ceil(c.rows.length / limit) || 1 },
    });
  })
);

// =====================================================================================
// GET /api/v1/superadmin/payments  - gateway audit list (+ csv / pdf export of the SAME filters)
// =====================================================================================
const auditColumns = [
  { header: 'Date & Time (IST)', type: 'date', width: 1.5, value: (r) => formatIstDateTime(r.created_at) },
  { header: 'Subscriber', type: 'text', width: 1.6, value: (r) => r.full_name },
  { header: 'Phone', type: 'text', width: 1.3, value: (r) => formatPhone(r.phone) },
  { header: 'Chit Group', type: 'text', width: 1.6, value: (r) => r.group_name },
  { header: 'Ticket', type: 'text', width: 0.6, align: 'center', value: (r) => (r.ticket_number ? `#${r.ticket_number}` : '') },
  { header: 'Month', type: 'text', width: 0.6, align: 'center', value: (r) => (r.month_number ? `M${r.month_number}` : '') },
  { header: 'Amount (INR)', type: 'amount', width: 1.2, align: 'right', value: (r) => r.amount },
  { header: 'Status', type: 'status', width: 0.9, align: 'center', value: (r) => String(r.status || '').toUpperCase() },
  { header: 'Razorpay Order ID', type: 'text', width: 2.2, value: (r) => r.razorpay_order_id },
  { header: 'Razorpay Payment ID', type: 'text', width: 2.2, value: (r) => r.razorpay_payment_id },
  { header: 'Payment ID', type: 'text', width: 2.4, value: (r) => r.id },
];

router.get(
  '/',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const format = req.query.format;
    const isExport = format === 'csv' || format === 'pdf';
    const status = req.query.status || null;
    const groupId = req.query.groupId || null;
    if (groupId && !UUID_RE.test(groupId)) throw new ApiError(400, 'Invalid chit group');
    const q = req.query.q ? `%${req.query.q.trim()}%` : null;

    const whereConditions = [];
    const params = [];

    if (status) {
      params.push(status);
      whereConditions.push(`p.status = $${params.length}`);
    }
    if (groupId) {
      params.push(groupId);
      whereConditions.push(`cg.id = $${params.length}`);
    }
    if (q) {
      params.push(q);
      whereConditions.push(
        `(u.full_name ILIKE $${params.length} OR u.phone ILIKE $${params.length} OR p.razorpay_order_id ILIKE $${params.length} OR p.razorpay_payment_id ILIKE $${params.length})`
      );
    }
    const whereClause = whereConditions.length ? `WHERE ${whereConditions.join(' AND ')}` : '';

    if (isExport) {
      const { rows } = await query(
        `SELECT p.id, u.full_name, u.phone, cg.name AS group_name, s.ticket_number, i.month_number,
                p.amount::float AS amount, p.status, p.razorpay_order_id, p.razorpay_payment_id, p.created_at
         FROM payments p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN subscriptions s ON s.id = p.subscription_id
         LEFT JOIN chit_groups cg ON cg.id = s.chit_group_id
         LEFT JOIN installments i ON i.id = p.installment_id
         ${whereClause}
         ORDER BY p.created_at DESC LIMIT 10000`,
        params
      );

      let groupName = 'All groups';
      if (groupId) {
        const g = await query('SELECT name FROM chit_groups WHERE id = $1', [groupId]);
        groupName = g.rows[0]?.name || groupName;
      }
      const base = `Payments_${slug(groupName)}_${status ? slug(status) : 'All-statuses'}_${stamp()}`;

      if (format === 'csv') {
        return sendFile(res, toCsv(auditColumns, rows), 'text/csv; charset=utf-8', `${base}.csv`);
      }

      const ok = rows.filter((r) => r.status === 'SUCCESS');
      const total = (arr) => arr.reduce((a, r) => a + Number(r.amount || 0), 0);
      const pdf = await renderTablePdf({
        title: 'Payments Report',
        filters: [
          { label: 'Chit group', value: groupName },
          { label: 'Status', value: status || 'All statuses' },
          ...(req.query.q ? [{ label: 'Search', value: req.query.q }] : []),
        ],
        summary: [
          { label: 'Payments', value: rows.length },
          { label: 'Successful', value: ok.length, color: '#0E7A4F' },
          { label: 'Failed', value: rows.filter((r) => r.status === 'FAILED').length, color: '#B42318' },
          { label: 'Collected (success)', value: inr(total(ok)), color: '#0E7A4F' },
        ],
        columns: auditColumns.filter((c) => !['Phone', 'Payment ID', 'Razorpay Order ID'].includes(c.header)),
        rows,
        totalsLabel: `Total collected (successful): ${inr(total(ok))}`,
      });
      return sendFile(res, pdf, 'application/pdf', `${base}.pdf`);
    }

    const { page, limit, offset } = getPagination(req);
    const countRes = await query(
      `SELECT COUNT(*)::int AS total
       FROM payments p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN subscriptions s ON s.id = p.subscription_id
       LEFT JOIN chit_groups cg ON cg.id = s.chit_group_id
       ${whereClause}`,
      params
    );
    const total = countRes.rows[0]?.total || 0;

    const dataParams = [...params, limit, offset];
    const { rows } = await query(
      `SELECT p.*,
              u.full_name AS subscriber_name,
              u.phone AS subscriber_phone,
              s.ticket_number,
              cg.name AS group_name
       FROM payments p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN subscriptions s ON s.id = p.subscription_id
       LEFT JOIN chit_groups cg ON cg.id = s.chit_group_id
       ${whereClause}
       ORDER BY p.created_at DESC
       LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams
    );

    res.json({
      success: true,
      data: rows,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    });
  })
);

export default router;
