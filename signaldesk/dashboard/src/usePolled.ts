import { useCallback, useEffect, useRef, useState } from "react";

export interface Polled<Data> {
  data?: Data;
  error?: string;
  refresh: () => void;
}

// Loads data now, again whenever `load` changes, and then every few seconds. Keeps showing the last
// data after a failure. Answers that arrive after a newer request are ignored.
export function usePolled<Data>(load: () => Promise<Data>, everyMs?: number): Polled<Data> {
  const [state, setState] = useState<{ data?: Data; error?: string }>({});
  const latest = useRef(0);

  const refresh = useCallback(() => {
    const request = ++latest.current;
    load().then(
      (data) => request === latest.current && setState({ data }),
      (error: Error) =>
        request === latest.current && setState(({ data }) => ({ data, error: error.message })),
    );
  }, [load]);

  useEffect(() => {
    refresh();
    const timer = everyMs ? setInterval(refresh, everyMs) : undefined;
    return () => {
      clearInterval(timer);
      // Whatever is still on its way belongs to something that is no longer shown.
      latest.current++;
    };
  }, [refresh, everyMs]);

  return { ...state, refresh };
}
