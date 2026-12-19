import { useCallback, useState } from 'react';
import { api } from '../api.js';
import { useApi } from './useApi.js';

const PAGE_SIZE = 20;

/** Adds checks to the list without duplicates, newest first. */
function merge(current, incoming) {
  const byId = new Map([...current, ...incoming].map((check) => [check.id, check]));
  return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** The recent checks of a monitor, kept up to date, with older pages on request. */
export function useCheckHistory(monitorId, pollMs) {
  const [checks, setChecks] = useState([]);
  // undefined: nothing loaded yet. null: the oldest check has been reached.
  const [cursor, setCursor] = useState(undefined);

  const loadNewest = useCallback(async () => {
    const page = await api.get(`/monitors/${monitorId}/checks?limit=${PAGE_SIZE}`);
    setChecks((current) => merge(current, page.checks));
    // Polling adds checks at the top. It must not move the cursor at the bottom.
    setCursor((current) => (current === undefined ? page.nextCursor : current));
    return page;
  }, [monitorId]);
  const { error, loading, reload } = useApi(loadNewest, pollMs);

  async function loadOlder() {
    const page = await api.get(`/monitors/${monitorId}/checks?limit=${PAGE_SIZE}&before=${cursor}`);
    setChecks((current) => merge(current, page.checks));
    setCursor(page.nextCursor);
  }

  return { checks, error, loading, reload, loadOlder, hasOlder: Boolean(cursor) };
}
