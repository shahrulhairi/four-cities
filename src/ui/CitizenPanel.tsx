import type { CitizenView, PersonRef } from "../worker/protocol";
import { EVENT_ICONS, formatDate, MEMORY_LABELS, pct, TRAIT_ENDS, traitWords } from "./format";

export function CitizenPanel(props: {
  view: CitizenView;
  onPerson: (id: number) => void;
  onWhy: (eventId: number) => void;
  onTree: (id: number) => void;
  onFollow: (id: number | null) => void;
}) {
  const v = props.view;
  const words = traitWords(v.traits);
  const Person = ({ p }: { p: PersonRef | null }) =>
    p ? (
      <button className="link" onClick={() => props.onPerson(p.id)}>
        {p.name}
        <span className="muted">
          {" "}
          {p.age}
          {p.alive ? "" : " ✝"}
        </span>
      </button>
    ) : (
      <span className="muted">unknown</span>
    );
  return (
    <div className="citizen">
      <header>
        <h2>
          {v.name} {!v.alive && <span className="muted">✝</span>}
        </h2>
        <p className="muted">
          {v.alive ? `${v.age}, ${v.sex}, ${v.occupation} in ${v.city}` : `Died aged ${v.age} of ${v.causeOfDeath} in ${v.city}`}
        </p>
        {words.length > 0 && <p className="traits-words">{words.join(" · ")}</p>}
        <div className="row">
          {v.alive && (
            <button className={v.followed ? "on" : ""} onClick={() => props.onFollow(v.followed ? null : v.id)}>
              {v.followed ? "Following" : "Follow this life"}
            </button>
          )}
          <button onClick={() => props.onTree(v.id)}>Family tree</button>
        </div>
      </header>

      <section>
        <h3>Circumstances</h3>
        <dl className="stats">
          <div>
            <dt>Education</dt>
            <dd>
              {v.education}
              {v.inSchool ? " (in school)" : ""}
            </dd>
          </div>
          <div>
            <dt>Savings</dt>
            <dd>{v.wealth} coins</dd>
          </div>
          <div>
            <dt>Health</dt>
            <dd>{pct(v.health)}</dd>
          </div>
          <div>
            <dt>Mood</dt>
            <dd>{v.mood > 0.4 ? "content" : v.mood > 0 ? "getting by" : v.mood > -0.4 ? "unhappy" : "miserable"}</dd>
          </div>
          <div>
            <dt>Learning aptitude</dt>
            <dd>{pct(v.aptitude)}</dd>
          </div>
          <div>
            <dt>Orientation</dt>
            <dd>{v.orientation}</dd>
          </div>
        </dl>
      </section>

      <section className="two">
        <div>
          <h3>Personality</h3>
          {v.traits.map((t) => {
            const ends = TRAIT_ENDS[t.name] ?? ["", ""];
            return (
              <div key={t.name} className="trait">
                <span>{ends[0]}</span>
                <div className="bar">
                  <i style={{ left: `${t.value * 100}%` }} />
                </div>
                <span>{ends[1]}</span>
              </div>
            );
          })}
        </div>
        <div>
          <h3>Needs</h3>
          {v.needs.map((n) => (
            <div key={n.name} className="need">
              <span>{n.name}</span>
              <div className="meter">
                <i style={{ width: `${n.value * 100}%`, background: n.value < 0.3 ? "var(--bad)" : n.value < 0.6 ? "var(--warn)" : "var(--good)" }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3>Family</h3>
        <dl className="family">
          <dt>Mother</dt>
          <dd>
            <Person p={v.mother} />
          </dd>
          <dt>Father</dt>
          <dd>
            <Person p={v.father} />
          </dd>
          <dt>Partner</dt>
          <dd>{v.partner ? <Person p={v.partner} /> : <span className="muted">none</span>}</dd>
          <dt>Children</dt>
          <dd>
            {v.children.length === 0 ? (
              <span className="muted">none</span>
            ) : (
              v.children.map((k) => (
                <span key={k.id} className="chip">
                  <Person p={k} />
                </span>
              ))
            )}
          </dd>
          {v.household.length > 0 && (
            <>
              <dt>Lives with</dt>
              <dd>
                {v.household.map((k) => (
                  <span key={k.id} className="chip">
                    <Person p={k} />
                  </span>
                ))}
              </dd>
            </>
          )}
        </dl>
        {v.memories.length > 0 && (
          <p className="muted small">
            Carries memories: {v.memories.map((m) => `${MEMORY_LABELS[m.tag] ?? m.tag} (${pct(m.strength)})`).join(", ")}
          </p>
        )}
      </section>

      <section>
        <h3>Life history</h3>
        <ol className="history">
          {[...v.history].reverse().map((e) => (
            <li key={e.id}>
              <span className="date">{formatDate(e.tick)}</span>
              <span className="icon">{EVENT_ICONS[e.kind] ?? "·"}</span>
              <span>{e.summary}</span>
              {e.causes.length > 0 && (
                <button className="link small" onClick={() => props.onWhy(e.id)}>
                  why?
                </button>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
