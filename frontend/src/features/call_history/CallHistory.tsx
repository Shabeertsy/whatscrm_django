import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import PageHeader from '../../components/shared/PageHeader';
import ConfirmDialog from '../../components/shared/ConfirmDialog';
import { TablePagination } from '../../components/shared/TablePagination';
import { AccessDenied, usePermissionGate } from '../../utils/dataScope';
import { useCallHistory } from './hooks/useCallHistory';
import { CallHistoryStats } from './components/CallHistoryStats';
import { CallHistoryFilters } from './components/CallHistoryFilters';
import { CallHistoryTable } from './components/CallHistoryTable';
import { RemarkModal } from './components/RemarkModal';

export function CallHistory() {
  const { allowed } = usePermissionGate('canAccessCallHistory');
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const {
    records,
    stats,
    loading,
    search,
    setSearch,
    callType,
    setCallType,
    hasRemark,
    setHasRemark,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    resetFilters,
    page,
    setPage,
    pageSize,
    handlePageSizeChange,
    totalCount,
    totalPages,
    loadCallHistory,
    editingRemarkItem,
    remarkText,
    setRemarkText,
    savingRemark,
    openRemarkModal,
    closeRemarkModal,
    saveRemark,
    handleDelete,
  } = useCallHistory(allowed);

  if (!allowed) {
    return <AccessDenied module="Call History" />;
  }

  const confirmDelete = async () => {
    if (deleteId) {
      await handleDelete(deleteId);
      setDeleteId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Call History"
        description="Mobile app call logs synced to your CRM with editable remarks."
      >
        <button
          type="button"
          onClick={loadCallHistory}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </PageHeader>

      <CallHistoryStats loading={loading} stats={stats} />

      <div className="space-y-4">
        <CallHistoryFilters
          search={search}
          onSearchChange={setSearch}
          callType={callType}
          onCallTypeChange={setCallType}
          hasRemark={hasRemark}
          onHasRemarkChange={setHasRemark}
          dateFrom={dateFrom}
          onDateFromChange={setDateFrom}
          dateTo={dateTo}
          onDateToChange={setDateTo}
          onReset={resetFilters}
        />

        <div className="bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800/80 rounded-lg overflow-hidden">
          <CallHistoryTable
            records={records}
            loading={loading}
            onEditRemark={openRemarkModal}
            onDelete={id => setDeleteId(id)}
          />
          <TablePagination
            page={page}
            pageSize={pageSize}
            totalCount={totalCount}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
            loading={loading}
            itemLabel="calls"
          />
        </div>
      </div>

      <RemarkModal
        callItem={editingRemarkItem}
        remarkText={remarkText}
        saving={savingRemark}
        onRemarkChange={setRemarkText}
        onClose={closeRemarkModal}
        onSave={saveRemark}
      />

      <ConfirmDialog
        isOpen={!!deleteId}
        title="Delete Call Record"
        description="Are you sure you want to delete this call history record? This action cannot be undone."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

export default CallHistory;

