import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell } from 'lucide-react';
import PageHeader from '../../components/shared/PageHeader';
import { usePipelineTable } from './hooks/usePipelineTable';
import {
  PipelineTableStats,
  PipelineStageCards,
  PipelineTableFilters,
  PipelineTableView,
  DealNoteModal,
} from './components';
import { AddDealModal } from '../pipeline/components/AddDealModal';
import { DateReminderRulesModal } from '../pipeline/components/DateReminderRulesModal';
import { Deal, getDeal } from '../pipeline/api';

export function PipelineTable() {
  const {
    pipelines,
    activePipeline,
    stages,
    deals,
    totalDealsCount,
    contacts,
    loading,
    deletingId,
    stats,
    extraFieldColumns,
    allPipelineFields,

    // Pagination
    page,
    pageSize,
    totalPages,
    totalCount,
    handlePageChange,
    handlePageSizeChange,

    // Filters
    selectedPipelineId,
    setSelectedPipelineId,
    selectedStageId,
    setSelectedStageId,
    instances,
    instanceFilter,
    setInstanceFilter,
    timeframe,
    startDate,
    endDate,
    onDateFilterChange,
    stageCounts,
    search,
    setSearch,

    // Actions
    handleStageChange,
    handleAssignUser,
    handleDeleteDeal,
    handleSaveDeal,
    agents,

    // Note Modal
    editingNoteDeal,
    noteText,
    setNoteText,
    savingNote,
    handleOpenNoteModal,
    handleCloseNoteModal,
    handleSaveNoteModal,
  } = usePipelineTable();

  // Selected deal for View/Edit popup modal (exact same modal as pipeline page)
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null);
  const [isAddingDeal, setIsAddingDeal] = useState(false);
  const [showDateRemindersModal, setShowDateRemindersModal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Support deep-linking from Bell notifications: /pipeline-table?deal=<id>
  useEffect(() => {
    const dealId = searchParams.get('deal');
    if (!dealId) return;

    const existing = deals.find((d) => String(d.id) === String(dealId));
    if (existing) {
      setActiveDeal(existing);
      searchParams.delete('deal');
      setSearchParams(searchParams, { replace: true });
      return;
    }

    getDeal(dealId)
      .then((deal) => {
        if (deal) setActiveDeal(deal);
      })
      .catch((err) => console.error('Failed loading linked deal:', err))
      .finally(() => {
        searchParams.delete('deal');
        setSearchParams(searchParams, { replace: true });
      });
  }, [searchParams, setSearchParams, deals]);

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <PageHeader
        title="Pipeline Deals Table"
        description="Comprehensive table view of all deals, stages, contacts, and custom attributes."
      >
        {activePipeline && (
          <button
            type="button"
            onClick={() => setShowDateRemindersModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#007e3a] bg-white dark:bg-slate-800 hover:bg-[#007e3a]/5 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors shadow-xs cursor-pointer"
            title="Configure date custom-field notifications"
          >
            <Bell className="h-3.5 w-3.5 text-[#007e3a]" />
            <span>Date Reminders</span>
          </button>
        )}
      </PageHeader>

      {/* KPI Stats Overview */}
      <PipelineTableStats stats={stats} loading={loading} />

      {/* Stage Cards: Max 6 in a row */}
      <PipelineStageCards
        stages={stages}
        stageCounts={stageCounts}
        selectedStageId={selectedStageId}
        onStageSelect={setSelectedStageId}
        totalDeals={stats.totalDeals}
        loading={loading}
      />

      {/* Table Toolbar & Filters */}
      <PipelineTableFilters
        search={search}
        onSearchChange={setSearch}
        pipelines={pipelines}
        selectedPipelineId={selectedPipelineId}
        onPipelineChange={setSelectedPipelineId}
        stages={stages}
        selectedStageId={selectedStageId}
        onStageChange={setSelectedStageId}
        instances={instances}
        selectedInstanceId={instanceFilter}
        onInstanceChange={setInstanceFilter}
        timeframe={timeframe}
        startDate={startDate}
        endDate={endDate}
        onDateFilterChange={onDateFilterChange}
        onAddDeal={() => {
          setActiveDeal(null);
          setIsAddingDeal(true);
        }}
      />

      {/* Main Deals Table View */}
      <PipelineTableView
        deals={deals}
        totalDealsCount={totalCount}
        stages={stages}
        agents={agents}
        loading={loading}
        extraFieldColumns={extraFieldColumns}
        deletingId={deletingId}
        pipelineName={activePipeline?.name}
        onStageChange={handleStageChange}
        onAssignUser={handleAssignUser}
        onView={deal => setActiveDeal(deal)}
        onEdit={deal => setActiveDeal(deal)}
        onDelete={handleDeleteDeal}
        onOpenNote={handleOpenNoteModal}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
      />

      {/* Same View/Edit Popup Modal as Pipeline Page */}
      {(isAddingDeal || activeDeal) && (
        <AddDealModal
          contacts={contacts}
          initialData={activeDeal || undefined}
          extraFields={allPipelineFields}
          stages={stages}
          agents={agents}
          onClose={() => {
            setActiveDeal(null);
            setIsAddingDeal(false);
          }}
          onSubmit={async (data) => {
            const ok = await handleSaveDeal({
              ...data,
              pipeline: selectedPipelineId,
            });
            if (ok) {
              setActiveDeal(null);
              setIsAddingDeal(false);
            }
            return ok;
          }}
          onDelete={
            activeDeal
              ? async () => {
                  await handleDeleteDeal(activeDeal);
                  setActiveDeal(null);
                }
              : undefined
          }
        />
      )}

      {/* Quick Note Modal */}
      <DealNoteModal
        deal={editingNoteDeal}
        noteText={noteText}
        saving={savingNote}
        onNoteChange={setNoteText}
        onClose={handleCloseNoteModal}
        onSave={handleSaveNoteModal}
      />

      {showDateRemindersModal && activePipeline && (
        <DateReminderRulesModal
          pipeline={activePipeline}
          stages={stages}
          onClose={() => setShowDateRemindersModal(false)}
        />
      )}
    </div>
  );
}

export default PipelineTable;
