/**
 * M0 placeholder UI: proves the worker bridge works in the browser.
 * The real observer interface (React + PixiJS) arrives in Milestone 1.
 */
import { formatDate, type SpeedName } from "./core/clock";
import type { Command, Reply } from "./worker/protocol";

const worker = new Worker(new URL("./worker/sim.worker.ts", import.meta.url), { type: "module" });
const send = (c: Command) => worker.postMessage(c);
const app = document.getElementById("app") as HTMLDivElement;

app.innerHTML = `
  <h1>FOUR CITIES <small>Milestone 0</small></h1>
  <p>${(["paused", "normal", "fast", "veryFast"] as SpeedName[]).map((s) => `<button data-speed="${s}">${s}</button>`).join(" ")}</p>
  <pre id="out">Loading…</pre>`;

app.querySelectorAll<HTMLButtonElement>("button[data-speed]").forEach((b) =>
  b.addEventListener("click", () => send({ type: "set_speed", speed: b.dataset.speed as SpeedName })),
);

const out = document.getElementById("out") as HTMLPreElement;
worker.onmessage = (e: MessageEvent<Reply>) => {
  const r = e.data;
  if (r.type === "view" && r.view.kind === "overview") {
    out.textContent = [formatDate(r.view.tick), ...r.view.cities.map((c) => `${c.name.padEnd(12)} ${c.population}`)].join("\n");
  }
};
send({ type: "subscribe", view: { kind: "overview" } });
