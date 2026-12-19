import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads data now, again whenever `load` changes, and every `pollMs` if given.
 * `load` must be stable: wrap it in useCallback or define it outside the component.
 *
 * Keeps showing the previous data while loading and after a failed refresh.
 */
export function useApi(load, pollMs) {
  const [state, setState] = useState({ data: null, error: null });
  const latestRequest = useRef(0);

  const reload = useCallback(async () => {
    // Answers can arrive out of order, for example when the range is switched
    // quickly. Only the answer to the newest request may be shown.
    latestRequest.current += 1;
    const thisRequest = latestRequest.current;
    const isLatest = () => thisRequest === latestRequest.current;
    try {
      const data = await load();
      if (isLatest()) setState({ data, error: null });
    } catch (error) {
      if (isLatest()) setState((previous) => ({ data: previous.data, error }));
    }
  }, [load]);

  useEffect(() => {
    reload();
    if (!pollMs) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, pollMs);
    return () => clearInterval(timer);
  }, [reload, pollMs]);

  return { ...state, loading: !state.data && !state.error, reload };
}
