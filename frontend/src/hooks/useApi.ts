import { useCallback, useEffect, useRef, useState } from "react";

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  /** re-run the loader */
  reload: () => void;
}

/**
 * Runs `loader` whenever `deps` change. Stale responses are ignored.
 * `loader` receives `force` = true after reload() (use it to pass ?refresh=true).
 */
export function useApi<T>(loader: (force: boolean) => Promise<T>, deps: unknown[]): ApiState<T> {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: Error | null }>({
    data: null,
    loading: true,
    error: null,
  });
  const [tick, setTick] = useState(0);
  const forced = useRef(false);

  useEffect(() => {
    let alive = true;
    const force = forced.current;
    forced.current = false;
    setState((s) => ({ data: force ? s.data : null, loading: true, error: null }));
    loader(force)
      .then((data) => alive && setState({ data, loading: false, error: null }))
      .catch((error: Error) => alive && setState({ data: null, loading: false, error }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => {
    forced.current = true;
    setTick((t) => t + 1);
  }, []);

  return { ...state, reload };
}
