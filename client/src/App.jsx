import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createRelease,
  getHealth,
  getRelease,
  listReleases,
  toggleChecklistItem,
  updateReleaseStatus,
} from './api/releases.js';
import { CreateReleaseModal } from './components/CreateReleaseModal.jsx';
import { FilterBar } from './components/FilterBar.jsx';
import { ReleaseDetail } from './components/ReleaseDetail.jsx';
import { ReleaseList } from './components/ReleaseList.jsx';
import { SummaryCards } from './components/SummaryCards.jsx';

const EMPTY_FILTERS = {
  service: '',
  environment: '',
  status: '',
};

export default function App() {
  const [healthState, setHealthState] = useState('checking'); // checking | ok | error
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [debouncedService, setDebouncedService] = useState('');

  const [releases, setReleases] = useState([]);
  const [summaryReleases, setSummaryReleases] = useState([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);
  const [listError, setListError] = useState(null);

  const [selectedId, setSelectedId] = useState(null);
  const [detailRelease, setDetailRelease] = useState(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isSyncingDetail, setIsSyncingDetail] = useState(false);
  const [detailError, setDetailError] = useState(null);

  const [mobileView, setMobileView] = useState('list');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [bannerMessage, setBannerMessage] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const trimmed = filters.service.trim();
    if (!trimmed) {
      setDebouncedService('');
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedService(trimmed);
    }, 220);
    return () => clearTimeout(timer);
  }, [filters.service]);

  const activeFilters = useMemo(
    () => ({
      service: debouncedService,
      environment: filters.environment,
      status: filters.status,
    }),
    [debouncedService, filters.environment, filters.status]
  );

  const hasActiveFilters = Boolean(
    activeFilters.service || activeFilters.environment || activeFilters.status
  );

  useEffect(() => {
    const controller = new AbortController();
    setHealthState((prev) => (prev === 'ok' ? 'ok' : 'checking'));

    getHealth({ signal: controller.signal })
      .then((res) => {
        if (res?.status === 'ok') {
          setHealthState('ok');
        } else {
          setHealthState('error');
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setHealthState('error');
        }
      });

    return () => controller.abort();
  }, [refreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingList(true);
    setListError(null);

    listReleases(activeFilters, { signal: controller.signal })
      .then((data) => {
        const fetched = Array.isArray(data?.releases) ? data.releases : [];
        setReleases(fetched);
        setHealthState('ok');

        if (!hasActiveFilters) {
          setSummaryReleases(fetched);
          setIsLoadingSummary(false);
        }

        setSelectedId((prevSelected) => {
          if (
            prevSelected &&
            fetched.some((item) => item.id === prevSelected)
          ) {
            return prevSelected;
          }
          return fetched[0]?.id || null;
        });
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setListError({
            message: err?.message || 'Could not load releases.',
            code: err?.code || '',
          });
          if (!hasActiveFilters) {
            setIsLoadingSummary(false);
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingList(false);
        }
      });

    return () => controller.abort();
  }, [activeFilters, hasActiveFilters, refreshTick]);

  useEffect(() => {
    if (!hasActiveFilters) {
      return undefined;
    }

    const controller = new AbortController();
    setIsLoadingSummary(true);

    listReleases({}, { signal: controller.signal })
      .then((data) => {
        const all = Array.isArray(data?.releases) ? data.releases : [];
        setSummaryReleases(all);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          // Keep existing summary counts if background summary refresh fails
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingSummary(false);
        }
      });

    return () => controller.abort();
  }, [hasActiveFilters, refreshTick]);

  const fetchDetail = useCallback(
    async (id, { signal, background = false } = {}) => {
      if (!id) {
        setDetailRelease(null);
        setDetailError(null);
        return;
      }

      if (background) {
        setIsSyncingDetail(true);
      } else {
        setIsLoadingDetail(true);
      }
      setDetailError(null);

      try {
        const data = await getRelease(id, { signal });
        if (data?.release) {
          setDetailRelease(data.release);
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setDetailError({
            message: err?.message || 'Failed to load release details.',
            code: err?.code || '',
          });
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoadingDetail(false);
          setIsSyncingDetail(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!selectedId) {
      setDetailRelease(null);
      setDetailError(null);
      return undefined;
    }

    const cached =
      releases.find((item) => item.id === selectedId) ||
      summaryReleases.find((item) => item.id === selectedId) ||
      null;

    if (cached) {
      setDetailRelease((prev) => (prev?.id === selectedId ? prev : cached));
    }

    const controller = new AbortController();
    fetchDetail(selectedId, {
      signal: controller.signal,
      background: Boolean(cached),
    });

    return () => controller.abort();
  }, [selectedId, fetchDetail, refreshTick]); // eslint-disable-line react-hooks/exhaustive-deps

  function syncReleaseIntoLists(updated) {
    setDetailRelease(updated);
    setSummaryReleases((prev) => {
      const exists = prev.some((item) => item.id === updated.id);
      return exists
        ? prev.map((item) => (item.id === updated.id ? updated : item))
        : [updated, ...prev];
    });
    setReleases((prev) => {
      const matchesFilters =
        (!activeFilters.environment ||
          updated.environment === activeFilters.environment) &&
        (!activeFilters.status || updated.status === activeFilters.status) &&
        (!activeFilters.service ||
          updated.service
            .toLowerCase()
            .includes(activeFilters.service.toLowerCase()));

      if (!matchesFilters) {
        return prev.filter((item) => item.id !== updated.id);
      }

      const exists = prev.some((item) => item.id === updated.id);
      return exists
        ? prev.map((item) => (item.id === updated.id ? updated : item))
        : [updated, ...prev];
    });
  }

  async function handleCreateRelease(payload) {
    const data = await createRelease(payload);
    const created = data?.release;
    if (!created) {
      throw new Error('Unexpected response from server.');
    }

    setIsCreateOpen(false);
    setFilters(EMPTY_FILTERS);
    setDebouncedService('');
    setSelectedId(created.id);
    setDetailRelease(created);
    setMobileView('detail');
    setBannerMessage(
      `Created release ${created.service} ${created.version} (${created.environment}).`
    );
    setRefreshTick((tick) => tick + 1);
  }

  async function handleToggleCheck(releaseId, checkId, completed) {
    const data = await toggleChecklistItem(releaseId, checkId, completed);
    if (data?.release) {
      syncReleaseIntoLists(data.release);
    }
  }

  async function handleUpdateStatus(releaseId, payload) {
    const data = await updateReleaseStatus(releaseId, payload);
    if (data?.release) {
      syncReleaseIntoLists(data.release);
    }
  }

  function handleSelectRelease(id) {
    setSelectedId(id);
    setMobileView('detail');
  }

  function handleClearFilters() {
    setFilters(EMPTY_FILTERS);
    setDebouncedService('');
  }

  function handleRefreshAll() {
    setRefreshTick((tick) => tick + 1);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar__inner">
          <div className="topbar__brand">
            <div className="topbar__logo" aria-hidden="true">
              RH
            </div>
            <div>
              <h1 className="topbar__title">Release Handoff</h1>
              <p className="topbar__subtitle">
                Deployment verification, checklist sign-off &amp; rollback log
              </p>
            </div>
          </div>

          <div className="topbar__actions">
            <div
              className={`health-pill health-pill--${healthState}`}
              title="Backend API health status"
              aria-live="polite"
            >
              <span className="health-pill__dot" aria-hidden="true" />
              <span>
                {healthState === 'ok'
                  ? 'API Connected'
                  : healthState === 'checking'
                    ? 'Checking API…'
                    : 'API Unavailable'}
              </span>
            </div>

            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setIsCreateOpen(true)}
            >
              + New Release
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {bannerMessage && (
          <div className="alert alert--success" role="status">
            <div className="alert__content">{bannerMessage}</div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setBannerMessage(null)}
              aria-label="Dismiss notification"
            >
              Dismiss
            </button>
          </div>
        )}

        <SummaryCards
          releases={summaryReleases}
          activeStatus={filters.status}
          onSelectStatus={(status) =>
            setFilters((prev) => ({ ...prev, status }))
          }
          isLoading={isLoadingSummary}
        />

        <FilterBar
          filters={filters}
          onChange={setFilters}
          onReset={handleClearFilters}
          onRefresh={handleRefreshAll}
          isRefreshing={isLoadingList || isSyncingDetail}
        />

        <div
          className={`workspace ${
            mobileView === 'detail'
              ? 'workspace--mobile-detail'
              : 'workspace--mobile-list'
          }`}
        >
          <div className="workspace__list">
            <ReleaseList
              releases={releases}
              selectedId={selectedId}
              onSelect={handleSelectRelease}
              isLoading={isLoadingList}
              error={listError}
              onRetry={handleRefreshAll}
              hasActiveFilters={hasActiveFilters}
              onClearFilters={handleClearFilters}
              onOpenCreate={() => setIsCreateOpen(true)}
            />
          </div>

          <div className="workspace__detail">
            <ReleaseDetail
              release={detailRelease}
              isLoading={isLoadingDetail}
              isSyncing={isSyncingDetail}
              error={detailError}
              onRetry={() => selectedId && fetchDetail(selectedId)}
              onBack={() => setMobileView('list')}
              onToggleCheck={handleToggleCheck}
              onUpdateStatus={handleUpdateStatus}
              onRefreshRelease={(id) => fetchDetail(id, { background: true })}
            />
          </div>
        </div>
      </main>

      {isCreateOpen && (
        <CreateReleaseModal
          onClose={() => setIsCreateOpen(false)}
          onCreate={handleCreateRelease}
        />
      )}
    </div>
  );
}
