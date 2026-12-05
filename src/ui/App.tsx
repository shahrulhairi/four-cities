import { useEffect, useMemo, useState } from "react";
import type { SpeedName } from "../core/clock";
import { INFLUENCE_MAX } from "../core/state";
import type { CitizenView, CityView, SearchView, TreeView, ViewRequest, WhyView } from "../worker/protocol";
import { CitizenPanel } from "./CitizenPanel";
import { CityPanel } from "./CityPanel";
import { EventFeed } from "./EventFeed";
import { formatDate } from "./format";
import { Overview } from "./Overview";
import { TreePanel } from "./TreePanel";
import { useSim } from "./useSim";
import { WhyPanel } from "./WhyPanel";

type Drawer = { kind: "citizen"; id: number } | { kind: "tree"; id: number } | { kind: "why"; eventId: number };

const SPEED_BUTTONS: { speed: SpeedName; label: string; title: string }[] = [
  { speed: "paused", label: "❚❚", title: "Pause (space)" },
  { speed: "normal", label: "▶", title: "Normal: 1 year per minute" },
  { speed: "fast", label: "▶▶", title: "Fast: 1 year per 10 seconds" },
  { speed: "veryFast", label: "▶▶▶", title: "Very fast: as fast as possible" },
];

export function App() {
  const sim = useSim();
  const [cityId, setCityId] = useState<number | null>(null);
  const [drawers, setDrawers] = useState<Drawer[]>([]);
  const [query, setQuery] = useState("");
  const [intro, setIntro] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);

  const drawer = drawers.at(-1) ?? null;

  // Tell the worker which views are on screen. Slots: city, search, selected citizen, drawer.
  const views = useMemo<ViewRequest[]>(() => {
    const none: ViewRequest = { kind: "none" };
    return [
      cityId !== null ? { kind: "city", cityId } : none,
      cityId !== null ? { kind: "search", query, cityId } : none,
      cityId !== null && selected !== null ? { kind: "citizen", id: selected } : none,
      drawer ? (drawer.kind === "why" ? { kind: "why", eventId: drawer.eventId } : { kind: drawer.kind, id: drawer.id }) : none,
    ];
  }, [cityId, query, drawer, selected]);
  useEffect(() => sim.setViews(views), [views, sim.setViews]);

  const ov = sim.overview;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && (e.target as HTMLElement).tagName !== "INPUT") {
        e.preventDefault();
        sim.send({ type: "set_speed", speed: ov?.speed === "paused" ? "normal" : "paused" });
      }
      if (e.key === "Escape") setDrawers((d) => d.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ov?.speed, sim.send]);

  useEffect(() => {
    if (!sim.notice) return;
    const t = setTimeout(sim.clearNotice, 4000);
    return () => clearTimeout(t);
  }, [sim.notice, sim.clearNotice]);

  if (!ov) return <div className="loading">Founding four cities…</div>;

  const cityNames = ov.cities.map((c) => c.name);
  const details = sim.details;
  const cityView = cityId !== null ? (details[0] as CityView | null) : null;
  const searchView = cityId !== null ? (details[1] as SearchView | null) : null;
  const selectedView = cityId !== null && selected !== null ? (details[2] as CitizenView | null) : null;
  const drawerView = drawer ? (details[3] ?? null) : null;
  const push = (d: Drawer) => setDrawers((s) => [...s.slice(-12), d]);
  const openPerson = (id: number) => push({ kind: "citizen", id });
  const openWhy = (eventId: number) => push({ kind: "why", eventId });

  const selectCity = (id: number | null) => {
    setCityId(id);
    setSelected(null);
  };

  return (
    <div className="app">
      <header className="top">
        <h1>FOUR CITIES</h1>
        <div className="influence" title="Influence regenerates 10 per year. Providence acts spend it.">
          <i>✦</i>
          <div className="meter">
            <i style={{ width: `${ov.sandbox ? 100 : (ov.influence / INFLUENCE_MAX) * 100}%` }} />
          </div>
          <span>{ov.sandbox ? "∞" : Math.floor(ov.influence)}</span>
          <small>influence</small>
        </div>
        {ov.followed && (
          <button className="link following" onClick={() => openPerson(ov.followed!.id)}>
            Following {ov.followed.name}
          </button>
        )}
        <div className="spacer" />
        <button onClick={() => sim.send({ type: "save" })}>Save</button>
        <button onClick={() => sim.send({ type: "load" })}>Load</button>
        <button
          onClick={() => {
            const seed = Math.floor(Math.random() * 1_000_000);
            sim.resetEvents();
            setDrawers([]);
            selectCity(null);
            sim.send({ type: "new_world", seed });
          }}
          title="Found a new world with a random seed"
        >
          New world
        </button>
        <span className="seed small">seed {ov.seed}</span>
      </header>

      {intro && (
        <div className="intro">
          <p>
            You are the <strong>Observer</strong>. Four cities live on their own: every tiny figure is a real person who chooses their own school, work, partner
            and family. Press <strong>▶</strong>, open a city, click anyone to follow their life, and ask <em>why</em> about anything that happens. You cannot
            command anyone, but you can spend Influence to change circumstances.
          </p>
          <button onClick={() => setIntro(false)}>Got it</button>
        </div>
      )}

      <main className="body">
        <div className="main-wrap">
          <div className={`main ${cityId !== null ? "full" : ""}`}>
            {cityId === null ? (
              <Overview view={ov} onOpenCity={(i) => selectCity(i)} />
            ) : (
              <CityPanel
                overview={ov}
                cityId={cityId}
                view={cityView?.kind === "city" ? cityView : null}
                search={searchView?.kind === "search" ? searchView : null}
                selected={selectedView?.kind === "citizen" ? selectedView : null}
                selectedId={selected}
                query={query}
                onQuery={setQuery}
                onCity={selectCity}
                onSelect={setSelected}
                onOpen={openPerson}
                onTree={(id) => push({ kind: "tree", id })}
                onFollow={(id) => sim.send({ type: "follow", id })}
                onAct={(kind) => sim.send({ type: "providence", cityId, kind })}
              />
            )}
          </div>
          <div className="time">
            <strong>{formatDate(Math.max(0, ov.tick))}</strong>
            {SPEED_BUTTONS.map((b) => (
              <button key={b.speed} title={b.title} className={ov.speed === b.speed ? "on" : ""} onClick={() => sim.send({ type: "set_speed", speed: b.speed })}>
                {b.label}
              </button>
            ))}
          </div>
          {drawer && (
            <div className="drawer">
              <div className="drawer-bar">
                <button className="link" onClick={() => setDrawers((d) => d.slice(0, -1))}>
                  ← Back
                </button>
                <button className="link" onClick={() => setDrawers([])}>
                  Close ✕
                </button>
              </div>
              <div className="drawer-body">
                {!drawerView && <p className="muted">Loading…</p>}
                {drawerView?.kind === "citizen" && (
                  <CitizenPanel
                    view={drawerView as CitizenView}
                    onPerson={openPerson}
                    onWhy={openWhy}
                    onTree={(id) => push({ kind: "tree", id })}
                    onFollow={(id) => sim.send({ type: "follow", id })}
                  />
                )}
                {drawerView?.kind === "tree" && <TreePanel view={drawerView as TreeView} onPerson={openPerson} />}
                {drawerView?.kind === "why" && <WhyPanel view={drawerView as WhyView} cityNames={cityNames} onWhy={openWhy} onPerson={openPerson} />}
              </div>
            </div>
          )}
        </div>
        <EventFeed events={sim.events} cityNames={cityNames} followedId={ov.followed?.id ?? null} onWhy={openWhy} />
      </main>
      {sim.notice && <div className="notice">{sim.notice}</div>}
    </div>
  );
}
