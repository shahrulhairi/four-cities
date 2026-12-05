import { useCallback, useEffect, useRef, useState } from "react";
import type { SimEvent } from "../core/events";
import type { Command, DetailView, OverviewView, Reply, ViewRequest } from "../worker/protocol";

export interface SimState {
  overview: OverviewView | null;
  details: (DetailView | null)[];
  events: SimEvent[];
  notice: string | null;
}

/** Owns the simulation worker. The UI only sends commands and renders replies. */
export function useSim() {
  const workerRef = useRef<Worker | null>(null);
  const [state, setState] = useState<SimState>({ overview: null, details: [], events: [], notice: null });

  useEffect(() => {
    const worker = new Worker(new URL("../worker/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (e: MessageEvent<Reply>) => {
      const r = e.data;
      setState((s) => {
        switch (r.type) {
          case "overview":
            return { ...s, overview: r.view };
          case "details":
            return { ...s, details: r.views };
          case "events":
            return { ...s, events: [...s.events, ...r.events].slice(-300) };
          case "notice":
            return { ...s, notice: r.text };
          default:
            return s;
        }
      });
    };
    worker.postMessage({ type: "views", views: [] } satisfies Command);
    return () => worker.terminate();
  }, []);

  const send = useCallback((c: Command) => workerRef.current?.postMessage(c), []);
  const setViews = useCallback((views: ViewRequest[]) => send({ type: "views", views }), [send]);
  const clearNotice = useCallback(() => setState((s) => ({ ...s, notice: null })), []);
  const resetEvents = useCallback(() => setState((s) => ({ ...s, events: [] })), []);

  return { ...state, send, setViews, clearNotice, resetEvents };
}
