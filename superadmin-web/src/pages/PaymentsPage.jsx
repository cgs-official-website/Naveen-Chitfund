import React, { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ChevronDown, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { DataTable } from '../components/common/DataTable';
import { FilterBar } from '../components/common/FilterBar';
import { useSearchTerm } from '../hooks/useSearchTerm';
import { Pagination } from '../components/common/Pagination';
import { StatusBadge } from '../components/common/StatusBadge';
import { CurrencyText, formatIndianRupees } from '../components/common/CurrencyText';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 'YYYY-MM-DD' -> '30 Nov 2026'
const fmtDate = (iso) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '—';
};

const fmtDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
};

const selectClass =
  'text-xs py-2.5 px-3 bg-stone-50 dark:bg-[#1C0D18] border border-stone-200 dark:border-maroon-800/60 rounded-xl text-stone-800 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 max-w-[260px] disabled:opacity-50';

// ---------------------------------------------------------------------------------------------
// Export: downloads the file for exactly the filters currently on screen
// ---------------------------------------------------------------------------------------------
const filenameFrom = (res, fallback) => {
  const cd = res.headers?.['content-disposition'] || '';
  const m = /filename="?([^";]+)"?/i.exec(cd);
  return m ? m[1] : fallback;
};

const blobErrorMessage = async (err) => {
  try {
    const data = err.response?.data;
    if (data instanceof Blob) {
      const json = JSON.parse(await data.text());
      return json.error || json.message;
    }
  } catch {
    /* fall through */
  }
  return err.message;
};

const ExportMenu = ({ path, params, disabled }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null); // 'csv' | 'pdf' | null

  const run = async (format) => {
    setOpen(false);
    setBusy(format);
    try {
      const res = await api.get(path, { params: { ...params, format }, responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: res.headers?.['content-type'] }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filenameFrom(res, `payments-export.${format}`));
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert(`Export failed: ${await blobErrorMessage(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={disabled || Boolean(busy)}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/90 dark:bg-[#1A0C16] border border-stone-200/90 dark:border-maroon-800/60 text-stone-800 dark:text-stone-200 hover:border-gold-500/50 hover:text-gold-500 text-xs font-bold shadow-xs transition cursor-pointer backdrop-blur-sm disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {busy ? <Loader2 className="w-4 h-4 text-gold-500 animate-spin" /> : <Download className="w-4 h-4 text-gold-500" />}
        {busy ? `Preparing ${busy.toUpperCase()}...` : 'Export'}
        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-60 z-40 rounded-2xl overflow-hidden border border-gold-500/30 bg-white dark:bg-[#1A0C16] shadow-xl">
            <button
              onClick={() => run('csv')}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gold-500/10 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>
                <span className="block text-xs font-bold text-stone-900 dark:text-stone-100">CSV (Excel)</span>
                <span className="block text-[11px] text-stone-500">Columns aligned, opens in Excel</span>
              </span>
            </button>
            <button
              onClick={() => run('pdf')}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gold-500/10 transition cursor-pointer border-t border-stone-100 dark:border-maroon-900/50"
            >
              <FileText className="w-4 h-4 text-maroon-600 dark:text-maroon-400" />
              <span>
                <span className="block text-xs font-bold text-stone-900 dark:text-stone-100">PDF report</span>
                <span className="block text-[11px] text-stone-500">Maroon &amp; gold printable report</span>
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// small UI pieces
// ---------------------------------------------------------------------------------------------
const MiniStat = ({ label, value, sub, tone }) => (
  <div className="rounded-2xl border border-stone-200/90 dark:border-maroon-900/50 bg-white/95 dark:bg-[#160A13]/95 px-4 py-3.5 shadow-xs">
    <div className="text-[10px] font-black uppercase tracking-wider text-stone-500 dark:text-stone-400">{label}</div>
    <div className={`mt-1 text-xl font-black tracking-tight ${tone || 'text-stone-900 dark:text-white'}`}>{value}</div>
    {sub ? <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">{sub}</div> : null}
  </div>
);

const STATUS_PILLS = [
  { key: 'ALL', label: 'All', count: (s) => s.total_subscribers, active: 'bg-maroon-600 text-white border-maroon-600' },
  { key: 'PAID', label: 'Paid', count: (s) => s.paid, active: 'bg-emerald-600 text-white border-emerald-600' },
  { key: 'UNPAID', label: 'Unpaid', count: (s) => s.unpaid, active: 'bg-amber-500 text-white border-amber-500' },
  { key: 'OVERDUE', label: 'Overdue', count: (s) => s.overdue, active: 'bg-rose-600 text-white border-rose-600' },
];

const TABS = [
  { key: 'collection', label: 'Group Collection' },
  { key: 'audit', label: 'Gateway Audit' },
];

// ---------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------
export const PaymentsPage = () => {
  const [tab, setTab] = useState('collection');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useSearchTerm();

  const [groupId, setGroupId] = useState('');
  const [month, setMonth] = useState(''); // '' = server picks the current month
  const [collectionStatus, setCollectionStatus] = useState('ALL');
  const [auditStatus, setAuditStatus] = useState('');
  const [auditGroupId, setAuditGroupId] = useState('');

  useEffect(() => {
    setPage(1);
  }, [search, tab]);

  // chit groups for both selectors
  const { data: groupsData } = useQuery({
    queryKey: ['superadmin-payment-groups'],
    queryFn: async () => (await api.get('/api/v1/superadmin/payments/groups')).data,
  });
  const groups = groupsData?.data || [];

  // pick the first group that has subscribers once the list arrives
  useEffect(() => {
    if (!groupId && groups.length) {
      setGroupId((groups.find((g) => g.subscriber_count > 0) || groups[0]).id);
    }
  }, [groups, groupId]);

  // ---- group collection ----
  const { data: collection, isLoading: collectionLoading, error: collectionError } = useQuery({
    queryKey: ['superadmin-payments-collection', groupId, month, collectionStatus, search, page, pageSize],
    enabled: tab === 'collection' && Boolean(groupId),
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const res = await api.get('/api/v1/superadmin/payments/collection', {
        params: {
          groupId,
          month: month || undefined,
          status: collectionStatus,
          q: search || undefined,
          page,
          limit: pageSize,
        },
      });
      return res.data;
    },
  });

  const schedule = collection?.schedule;
  const summary = collection?.summary;
  const selectedMonth = schedule?.selected_month;

  // ---- gateway audit ----
  const { data: audit, isLoading: auditLoading } = useQuery({
    queryKey: ['superadmin-payments', page, pageSize, search, auditStatus, auditGroupId],
    enabled: tab === 'audit',
    queryFn: async () => {
      const res = await api.get('/api/v1/superadmin/payments', {
        params: {
          page,
          limit: pageSize,
          q: search || undefined,
          status: auditStatus || undefined,
          groupId: auditGroupId || undefined,
        },
      });
      return res.data;
    },
  });

  const collectionColumns = useMemo(
    () => [
      {
        header: 'Subscriber',
        accessorKey: 'subscriber_name',
        cell: (r) => (
          <div>
            <span className="font-bold text-slate-900 dark:text-slate-100 block">{r.subscriber_name || 'Subscriber'}</span>
            <span className="text-xs text-slate-500">
              Ticket #{r.ticket_number} · {r.phone || '—'}
            </span>
          </div>
        ),
      },
      { header: 'Type', accessorKey: 'subscriber_status', cell: (r) => <StatusBadge status={r.subscriber_status} /> },
      {
        header: `Month ${selectedMonth || ''} Due`,
        accessorKey: 'due_date',
        cell: (r) => <span className="text-xs text-slate-600 dark:text-slate-300">{fmtDate(r.due_date)}</span>,
      },
      { header: 'Amount Due', accessorKey: 'amount_due', cell: (r) => <CurrencyText amount={r.amount_due} showDecimals /> },
      {
        header: 'Amount Paid',
        accessorKey: 'amount_paid',
        cell: (r) =>
          r.amount_paid === null || r.amount_paid === undefined ? (
            <span className="text-slate-400">—</span>
          ) : (
            <CurrencyText amount={r.amount_paid} showDecimals className="font-bold text-emerald-600 dark:text-emerald-400" />
          ),
      },
      { header: 'Status', accessorKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
      {
        header: 'Paid On',
        accessorKey: 'paid_on',
        cell: (r) => <span className="text-xs text-slate-500">{fmtDateTime(r.paid_on)}</span>,
      },
      {
        header: 'Progress',
        accessorKey: 'months_paid',
        cell: (r) => (
          <div className="text-xs">
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {r.months_paid}/{r.total_months}
            </span>{' '}
            <span className="text-slate-500">paid</span>
            {r.overdue_months > 0 ? (
              <span className="block text-rose-600 dark:text-rose-400 font-semibold">{r.overdue_months} overdue</span>
            ) : null}
          </div>
        ),
      },
    ],
    [selectedMonth]
  );

  const auditColumns = [
    {
      header: 'Subscriber & Group',
      accessorKey: 'subscriber_name',
      cell: (item) => (
        <div>
          <span className="font-bold text-slate-900 dark:text-slate-100 block">{item.subscriber_name || 'Subscriber'}</span>
          <span className="text-xs text-slate-500">
            {item.group_name || 'Chit Pool'} {item.ticket_number ? `(Ticket #${item.ticket_number})` : ''}
          </span>
        </div>
      ),
    },
    {
      header: 'Amount Paid',
      accessorKey: 'amount',
      cell: (item) => <CurrencyText amount={item.amount} className="font-bold text-emerald-600 dark:text-emerald-400" />,
    },
    { header: 'Status', accessorKey: 'status', cell: (item) => <StatusBadge status={item.status} /> },
    {
      header: 'Razorpay Order ID',
      accessorKey: 'razorpay_order_id',
      cell: (item) => <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{item.razorpay_order_id || 'N/A'}</span>,
    },
    {
      header: 'Razorpay Payment ID',
      accessorKey: 'razorpay_payment_id',
      cell: (item) => <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{item.razorpay_payment_id || 'N/A'}</span>,
    },
    {
      header: 'Date & Time',
      accessorKey: 'created_at',
      cell: (item) => <span className="text-xs text-slate-500">{fmtDateTime(item.created_at)}</span>,
    },
  ];

  const exportProps =
    tab === 'collection'
      ? {
        path: '/api/v1/superadmin/payments/collection',
        params: { groupId, month: selectedMonth || undefined, status: collectionStatus, q: search || undefined },
        disabled: !groupId || !collection,
      }
      : {
        path: '/api/v1/superadmin/payments',
        params: { status: auditStatus || undefined, groupId: auditGroupId || undefined, q: search || undefined },
        disabled: false,
      };

  const progressPct = schedule ? Math.round((schedule.current_month / schedule.total_months) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-stone-900 dark:text-white tracking-tight">Payments &amp; Gateway Audit</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Track who has paid each month in a chit group, and reconcile collections with Razorpay.
          </p>
        </div>
        <ExportMenu {...exportProps} />
      </div>

      {/* tabs */}
      <div className="flex gap-2 border-b border-stone-200 dark:border-maroon-900/50">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 -mb-px transition cursor-pointer ${tab === t.key
                ? 'border-gold-500 text-maroon-600 dark:text-gold-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'collection' ? (
        <>
          {/* selectors */}
          <div className="bg-white/95 dark:bg-[#150A11]/95 border border-stone-200/90 dark:border-maroon-900/50 rounded-2xl shadow-sm p-5 backdrop-blur-md space-y-5">
            <FilterBar
              searchQuery={search}
              onSearchChange={(q) => {
                setSearch(q);
                setPage(1);
              }}
              searchPlaceholder="Search subscriber, phone or ticket..."
            >
              <select
                value={groupId}
                onChange={(e) => {
                  setGroupId(e.target.value);
                  setMonth('');
                  setCollectionStatus('ALL');
                  setPage(1);
                }}
                className={selectClass}
                aria-label="Chit group"
              >
                {!groups.length && <option value="">No chit groups</option>}
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {formatIndianRupees(g.chit_amount)} · {g.subscriber_count} subs
                  </option>
                ))}
              </select>

              <select
                value={selectedMonth || ''}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setPage(1);
                }}
                disabled={!collection}
                className={selectClass}
                aria-label="Month"
              >
                {!collection && <option value="">Month</option>}
                {(collection?.months || []).map((m) => (
                  <option key={m.month} value={m.month}>
                    Month {m.month}
                    {m.due_date ? ` · ${fmtDate(m.due_date)}` : ''}
                    {schedule && m.month === schedule.current_month ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </FilterBar>

            {collectionError ? (
              <div className="text-xs text-rose-600 dark:text-rose-400">
                {collectionError.response?.data?.error || collectionError.message}
              </div>
            ) : null}

            {schedule && summary ? (
              <>
                {/* schedule */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <MiniStat
                    label="Current month"
                    value={schedule.started ? `Month ${schedule.current_month}` : 'Not started'}
                    sub={schedule.started ? `of ${schedule.total_months} months` : 'No auction scheduled yet'}
                  />
                  <MiniStat label="Total months" value={schedule.total_months} sub={`${summary.total_subscribers} of ${summary.slots} slots filled`} />
                  <MiniStat
                    label="Months remaining"
                    value={schedule.months_remaining}
                    sub={schedule.last_due_date ? `Ends ${fmtDate(schedule.last_due_date)}` : 'End date after 1st auction'}
                    tone="text-maroon-600 dark:text-gold-400"
                  />
                  <MiniStat
                    label={`Month ${schedule.selected_month} due date`}
                    value={fmtDate(schedule.selected_due_date)}
                    sub={`${formatIndianRupees(collection.group.installment_amount, true)} per subscriber`}
                  />
                </div>

                <div>
                  <div className="h-2 rounded-full bg-stone-200 dark:bg-maroon-950 overflow-hidden">
                    <div className="h-2 rounded-full bg-gradient-to-r from-maroon-600 to-gold-500" style={{ width: `${progressPct}%` }} />
                  </div>
                  <div className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                    {collection.group.name} · {progressPct}% of the chit period completed
                  </div>
                </div>

                {/* status filter */}
                <div className="flex flex-wrap items-center gap-2">
                  {STATUS_PILLS.map((p) => (
                    <button
                      key={p.key}
                      onClick={() => {
                        setCollectionStatus(p.key);
                        setPage(1);
                      }}
                      className={`px-3.5 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${collectionStatus === p.key
                          ? p.active
                          : 'bg-stone-50 dark:bg-[#1C0D18] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-maroon-800/60 hover:border-gold-500/50'
                        }`}
                    >
                      {p.label} <span className="opacity-80">({p.count(summary)})</span>
                    </button>
                  ))}
                  <span className="ml-auto text-[11px] text-stone-500 dark:text-stone-400">
                    Collected{' '}
                    <b className="text-emerald-600 dark:text-emerald-400">{formatIndianRupees(summary.collected, true)}</b> of{' '}
                    {formatIndianRupees(summary.expected, true)} · Outstanding{' '}
                    <b className="text-rose-600 dark:text-rose-400">{formatIndianRupees(summary.outstanding, true)}</b>
                  </span>
                </div>
                <p className="text-[11px] text-stone-400">
                  Unpaid = not paid yet, due date still ahead. Overdue = not paid and the due date has passed.
                </p>
              </>
            ) : null}
          </div>

          <DataTable
            columns={collectionColumns}
            data={collection?.data || []}
            isLoading={collectionLoading && !collection}
            emptyTitle={groupId ? 'No subscribers match these filters' : 'Select a chit group'}
            emptyDescription={groupId ? 'Try another month or status.' : 'Choose a chit group to see its subscribers.'}
          />
          <Pagination
            currentPage={page}
            totalPages={collection?.meta?.totalPages || 1}
            totalItems={collection?.meta?.total || 0}
            pageSize={pageSize}
            onPageSizeChange={setPageSize}
            onPageChange={setPage}
          />
        </>
      ) : (
        <div className="bg-white/95 dark:bg-[#150A11]/95 border border-stone-200/90 dark:border-maroon-900/50 rounded-2xl shadow-sm p-5 backdrop-blur-md">
          <FilterBar
            searchQuery={search}
            onSearchChange={(q) => {
              setSearch(q);
              setPage(1);
            }}
            searchPlaceholder="Search by subscriber, phone, or order ID..."
          >
            <select
              value={auditGroupId}
              onChange={(e) => {
                setAuditGroupId(e.target.value);
                setPage(1);
              }}
              className={selectClass}
              aria-label="Chit group"
            >
              <option value="">All Chit Groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <select
              value={auditStatus}
              onChange={(e) => {
                setAuditStatus(e.target.value);
                setPage(1);
              }}
              className={selectClass}
              aria-label="Payment status"
            >
              <option value="">All Payment Statuses</option>
              <option value="SUCCESS">Success Only</option>
              <option value="CREATED">Pending / Created</option>
              <option value="FAILED">Failed Payments</option>
            </select>
          </FilterBar>

          <DataTable columns={auditColumns} data={audit?.data || []} isLoading={auditLoading} emptyTitle="No Payments Recorded" />
          <Pagination
            currentPage={page}
            totalPages={audit?.meta?.totalPages || 1}
            totalItems={audit?.meta?.total || 0}
            pageSize={pageSize}
            onPageSizeChange={setPageSize}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
};
