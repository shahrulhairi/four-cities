/// <reference lib="webworker" />
import { Engine } from "./engine";
import type { Command } from "./protocol";

const engine = new Engine((r) => self.postMessage(r));

self.onmessage = (e: MessageEvent<Command>) => engine.handle(e.data);

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  engine.pump((now - last) / 1000);
  last = now;
}, 16);
