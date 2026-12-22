import { useEffect, useState } from 'react';
import type { Fields } from '../contracts.ts';
import { station } from './operations.ts';
interface ReadState {
  path?: string;
  data?: Fields;
  error?: string;
}
export function useRead(path: string | null, interval = 0) {
  const [state, set] = useState<ReadState>({});
  useEffect(() => {
    if (!path) return;
    const endpoint = path;
    let dead = false,
      timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const data = await station(endpoint);
        if (!dead) set({ path: endpoint, data });
      } catch (cause) {
        const e = cause instanceof Error ? cause : new Error(String(cause));

        if (!dead) set({ path: endpoint, error: e.message });
      }
      if (!dead && interval) timer = setTimeout(read, interval);
    }
    read();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [path, interval]);
  return state.path === path ? state : {};
}
