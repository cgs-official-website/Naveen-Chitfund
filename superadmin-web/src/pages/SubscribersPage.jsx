import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { api } from '../api/client';
import { DataTable } from '../components/common/DataTable';
import { FilterBar } from '../components/common/FilterBar';
import { useSearchTerm } from '../hooks/useSearchTerm';
import { Pagination } from '../components/common/Pagination';
import { StatusBadge } from '../components/common/StatusBadge';
import { CurrencyText } from '../components/common/CurrencyText';
import { Modal } from '../components/common/Modal';
export const SubscribersPage = () => {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useSearchTerm();
  useEffect(() => { setPage(1); }, [search]);
  const [kycFilter, setKycFilter] = useState('');
  const [selectedSubId, setSelectedSubId] = useState(null);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const { data, isLoading } = useQuery({
    queryKey: ['superadmin-subscribers', page, pageSize, search, kycFilter],
    queryFn: async () => {
      const res = await api.get('/api/v1/superadmin/subscribers', {
        params: { page, limit: pageSize, q: search || undefined, kycStatus: kycFilter || undefined },
      });
      return res.data;
    },
  });
  const { data: detailData, isLoading: isDetailLoading } = useQuery({
    queryKey: ['superadmin-subscriber-detail', selectedSubId],
    queryFn: async () => {
      if (!selectedSubId)
        return null;
      const res = await api.get(`/api/v1/superadmin/subscribers/${selectedSubId}`);
      return res.data.data;
    },
    enabled: Boolean(selectedSubId),
  });
  const columns = [
    {
      header: 'Subscriber',
      accessorKey: 'full_name',
      cell: (item) => (<div>
        <span className="font-bold text-slate-900 dark:text-slate-100 block">{item.full_name}</span>
        <span className="text-xs text-slate-500 font-mono">{item.phone}</span>
      </div>),
    },
    {
      header: 'PAN Number',
      accessorKey: 'pan_number',
      cell: (item) => <span className="font-mono text-xs">{item.pan_number || 'NOT_SUBMITTED'}</span>,
    },
    {
      header: 'KYC Status',
      accessorKey: 'kyc_status',
      cell: (item) => <StatusBadge status={item.kyc_status} />,
    },
    {
      header: 'Chit Groups',
      cell: (item) => {
        const total = Number(item.tickets_count) || 0;
        const prized = Number(item.prized_tickets_count) || 0;
        if (total === 0)
          return <span className="text-xs text-stone-400">Not in any group</span>;
        return (<div>
          <span className="font-bold text-xs text-slate-800 dark:text-slate-100 block">
            {total} Active Group{total === 1 ? '' : 's'}
          </span>
          <span className="text-[11px] text-stone-500 dark:text-stone-400">
            <span className="text-purple-500 dark:text-purple-400 font-semibold">{prized} Prized</span>
            {' · '}{total - prized} Awaiting Prize
          </span>
        </div>);
      },
    },
    {
      header: 'Registered On',
      accessorKey: 'created_at',
      cell: (item) => (<span className="text-xs text-slate-500">
        {new Date(item.created_at).toLocaleDateString()}
      </span>),
    },
    {
      header: 'Actions',
      cell: (item) => (<button onClick={() => setSelectedSubId(item.id)} className="text-xs font-semibold text-gold-600 dark:text-gold-400 hover:underline flex items-center gap-1">
        <Eye className="w-3.5 h-3.5" /> View Ledger
      </button>),
    },
  ];
  const sub = detailData?.subscriber;
  // Installments are shown for ONE group at a time (the subscriber may be in many groups)
  const allSubs = detailData?.subscriptions || [];
  // Two different groups can share a name - add the ticket number so the choices are distinguishable
  const groupOptions = allSubs.map((s) => ({
    id: s.chit_group_id,
    name: allSubs.filter((x) => x.group_name === s.group_name).length > 1 ? `${s.group_name} (Ticket #${s.ticket_number})` : s.group_name,
  }));
  const activeGroupId = groupOptions.find((g) => g.id === selectedGroupId)?.id || groupOptions[0]?.id || null;
  const rank = (st) => (st === 'OVERDUE' ? 0 : st === 'PENDING' ? 1 : 2);
  const groupInstallments = (detailData?.installments || [])
    .filter((inst) => inst.chit_group_id === activeGroupId)
    .sort((a, b) => rank(a.effective_status || a.status) - rank(b.effective_status || b.status) || a.month_number - b.month_number);
  const countBy = (st) => groupInstallments.filter((i) => (i.effective_status || i.status) === st).length;
  return (<div className="space-y-6">
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-black text-stone-900 dark:text-white tracking-tight">
          Subscribers Roster
        </h1>
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
          Review participant identity, verified tickets, KYC credentials, and installment payments.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs font-bold text-gold-600 dark:text-gold-300">
          Registered Chit Members
        </span>
      </div>
    </div>

    <div className="bg-white/95 dark:bg-[#150A11]/95 border border-stone-200/90 dark:border-maroon-900/50 rounded-2xl shadow-sm p-5 backdrop-blur-md">
      <FilterBar searchQuery={search} onSearchChange={(q) => {
        setSearch(q);
        setPage(1);
      }} searchPlaceholder="Search subscribers by name or phone...">
        <select value={kycFilter} onChange={(e) => {
          setKycFilter(e.target.value);
          setPage(1);
        }} className="text-xs py-2 px-3 bg-stone-50 dark:bg-[#1C0D18] border border-stone-200 dark:border-maroon-800/60 rounded-xl text-stone-800 dark:text-stone-200 focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500">
          <option value="">All KYC Statuses</option>
          <option value="APPROVED">Approved Only</option>
          <option value="PENDING">Pending Review</option>
          <option value="NOT_SUBMITTED">Not Submitted</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </FilterBar>

      <DataTable columns={columns} data={data?.data || []} isLoading={isLoading} onRowClick={(item) => setSelectedSubId(item.id)} emptyTitle="No Subscribers" emptyDescription="No subscribers match your search filter." />

      <Pagination
        currentPage={page}
        totalPages={data?.meta?.totalPages || 1}
        totalItems={data?.meta?.total || 0}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </div>

    {/* Subscriber Detail Modal */}
    <Modal isOpen={Boolean(selectedSubId)} onClose={() => setSelectedSubId(null)} title={sub?.full_name ? `Subscriber: ${sub.full_name}` : 'Subscriber Profile'} maxWidth="2xl">
      {isDetailLoading ? (<div className="p-8 text-center text-xs text-slate-400 animate-pulse">Loading profile...</div>) : (<div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-navy-950/60 border border-slate-100 dark:border-navy-800 text-xs">
          <div>
            <span className="text-slate-400 block font-semibold">Contact Phone</span>
            <span className="font-mono text-slate-800 dark:text-slate-200">{sub?.phone}</span>
          </div>
          <div>
            <span className="text-slate-400 block font-semibold">PAN Card</span>
            <span className="font-mono text-slate-800 dark:text-slate-200">{sub?.pan_number || 'N/A'}</span>
          </div>
          <div>
            <span className="text-slate-400 block font-semibold">KYC Verification</span>
            <StatusBadge status={sub?.kyc_status} />
          </div>
        </div>

        {/* Enrolled Chits */}
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
            Active Chit Tickets ({detailData?.subscriptions?.length || 0})
          </h4>
          <div className="space-y-2">
            {(detailData?.subscriptions || []).map((s) => (<div key={s.id} className="p-3 bg-white dark:bg-navy-950 border border-slate-200 dark:border-navy-800 rounded-2xl flex items-center justify-between text-xs">
              <div>
                <span className="font-bold text-slate-900 dark:text-slate-100 block">{s.group_name}</span>
                <span className="text-slate-500">
                  Ticket #{s.ticket_number} • Chit Value: <CurrencyText amount={s.chit_amount} />
                </span>
              </div>
              <StatusBadge status={s.subscriber_status} />
            </div>))}
          </div>
        </div>

        {/* Installments History - one group at a time */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
              Installments Schedule ({groupInstallments.length})
            </h4>
            {groupOptions.length > 1 && (<select value={activeGroupId || ''} onChange={(e) => setSelectedGroupId(e.target.value)} className="text-xs py-1.5 px-3 bg-stone-50 dark:bg-[#1C0D18] border border-stone-200 dark:border-maroon-800/60 rounded-xl text-stone-800 dark:text-stone-200 focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500">
              {groupOptions.map((g) => (<option key={g.id} value={g.id}>{g.name}</option>))}
            </select>)}
          </div>
          {groupInstallments.length > 0 && (<p className="text-[11px] text-slate-500 mb-2">
            {groupOptions.find((g) => g.id === activeGroupId)?.name} • {countBy('OVERDUE')} overdue • {countBy('PENDING')} pending • {countBy('PAID')} paid
          </p>)}
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {groupInstallments.map((inst) => (<div key={inst.id} className="p-2.5 bg-slate-50 dark:bg-navy-950 border border-slate-100 dark:border-navy-800 rounded-2xl flex items-center justify-between text-xs">
              <div>
                <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                  Month #{inst.month_number} — {inst.group_name}
                </span>
                <span className="text-slate-400 text-[11px]">Due: <CurrencyText amount={inst.amount_due} /></span>
              </div>
              <StatusBadge status={inst.effective_status || inst.status} />
            </div>))}
            {groupInstallments.length === 0 && (<div className="p-4 text-center text-xs text-slate-400">No installments for this group.</div>)}
          </div>
        </div>
      </div>)}
    </Modal>
  </div>);
};

