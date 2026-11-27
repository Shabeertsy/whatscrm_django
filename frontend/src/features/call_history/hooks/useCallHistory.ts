import { useState, useCallback, useEffect } from 'react';
import {
  callHistoryApi,
  type CallHistoryItem,
  type CallHistoryStats,
} from '../../../api/callHistory';
import { showToast } from '../../../utils/toast';

const EMPTY_STATS: CallHistoryStats = {
  total_calls: 0,
  total_duration: 0,
  incoming_count: 0,
  outgoing_count: 0,
  missed_count: 0,
  rejected_count: 0,
};

export function useCallHistory(enabled: boolean = true) {
  const [records, setRecords] = useState<CallHistoryItem[]>([]);
  const [stats, setStats] = useState<CallHistoryStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [callType, setCallType] = useState('');
  const [hasRemark, setHasRemark] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [editingRemarkItem, setEditingRemarkItem] = useState<CallHistoryItem | null>(null);
  const [remarkText, setRemarkText] = useState('');
  const [savingRemark, setSavingRemark] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [search, callType, hasRemark, dateFrom, dateTo]);

  const loadCallHistory = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params: Record<string, any> = { page, page_size: pageSize };
      if (search.trim()) params.search = search.trim();
      if (callType) params.call_type = callType;
      if (hasRemark) params.has_remark = hasRemark;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;

      const res = await callHistoryApi.list(params);
      setRecords(res.data.results || []);
      setTotalCount(res.data.count || 0);
      setTotalPages(res.data.total_pages || 1);
      setStats(res.data.stats || EMPTY_STATS);
    } catch {
      showToast('Error', 'Failed to load call history.', 'error');
    } finally {
      setLoading(false);
    }
  }, [enabled, page, pageSize, search, callType, hasRemark, dateFrom, dateTo]);

  useEffect(() => {
    loadCallHistory();
  }, [loadCallHistory]);

  const resetFilters = () => {
    setSearch('');
    setCallType('');
    setHasRemark('');
    setDateFrom('');
    setDateTo('');
  };

  const openRemarkModal = (item: CallHistoryItem) => {
    setEditingRemarkItem(item);
    setRemarkText(item.remark || '');
  };

  const closeRemarkModal = () => {
    if (savingRemark) return;
    setEditingRemarkItem(null);
    setRemarkText('');
  };

  const saveRemark = async () => {
    if (!editingRemarkItem) return;
    setSavingRemark(true);
    try {
      const res = await callHistoryApi.updateRemark(editingRemarkItem.id, remarkText);
      setRecords(prev => prev.map(r => (r.id === editingRemarkItem.id ? res.data : r)));
      showToast('Remark Saved', 'Call remark updated successfully.', 'success');
      setEditingRemarkItem(null);
      setRemarkText('');
    } catch (error: any) {
      showToast('Error', error.response?.data?.detail || 'Failed to save remark.', 'error');
    } finally {
      setSavingRemark(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await callHistoryApi.delete(id);
      showToast('Deleted', 'Call history record removed.', 'success');
      await loadCallHistory();
    } catch (error: any) {
      showToast('Error', error.response?.data?.detail || 'Failed to delete call record.', 'error');
    }
  };

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setPage(1);
  };

  return {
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
  };
}

