/**
 * The event log. Every significant event records its causes, so the
 * "why" view can walk the chain backwards. Nothing here is invented for
 * display: events are only written by systems, as things happen.
 */

export type EventKind =
  | "world_founded"
  | "birth"
  | "death"
  | "providence"
  | "partnership"
  | "separation"
  | "child_decision"
  | "job"
  | "job_lost"
  | "graduation"
  | "moved_out"
  | "retired"
  | "famine"
  | "weather"
  | "outbreak"
  | "city_milestone";

export interface Cause {
  /** An earlier event that led to this one. */
  eventId?: number;
  /** A plain-language fact from the simulation state, e.g. "health 0.12". */
  fact?: string;
  /** How much this cause contributed, 0..1, when known. */
  weight?: number;
}

export interface SimEvent {
  id: number;
  tick: number;
  kind: EventKind;
  cityId: number; // -1 = world-wide
  citizenIds: number[];
  summary: string;
  causes: Cause[];
  /** 0..1, used to decide what the feed surfaces and what history keeps in full. */
  significance: number;
}

export class EventLog {
  events: SimEvent[] = [];

  add(e: Omit<SimEvent, "id">): number {
    const id = this.events.length;
    this.events.push({ ...e, id });
    return id;
  }

  get(id: number): SimEvent | undefined {
    return this.events[id];
  }

  since(id: number): SimEvent[] {
    return this.events.slice(id);
  }

  /** Walk causes backwards, breadth first, up to `depth` steps. */
  why(id: number, depth = 3): SimEvent[] {
    const out: SimEvent[] = [];
    const seen = new Set<number>([id]);
    let frontier = [id];
    for (let d = 0; d < depth && frontier.length > 0; d++) {
      const next: number[] = [];
      for (const fid of frontier) {
        const ev = this.events[fid];
        if (!ev) continue;
        for (const c of ev.causes) {
          if (c.eventId !== undefined && !seen.has(c.eventId)) {
            seen.add(c.eventId);
            const cause = this.events[c.eventId];
            if (cause) {
              out.push(cause);
              next.push(c.eventId);
            }
          }
        }
      }
      frontier = next;
    }
    return out;
  }
}
