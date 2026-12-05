/// <reference lib="webworker" />
import type { SaveData } from "../core/save";
import { Engine, type Storage } from "./engine";
import type { Command } from "./protocol";

/** IndexedDB storage for saves, used from inside the worker. */
function idbStorage(): Storage {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("four-cities", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("saves");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return {
    async put(key, value) {
      const db = await open();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("saves", "readwrite");
        tx.objectStore("saves").put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async get(key) {
      const db = await open();
      return new Promise<SaveData | undefined>((resolve, reject) => {
        const req = db.transaction("saves").objectStore("saves").get(key);
        req.onsuccess = () => resolve(req.result as SaveData | undefined);
        req.onerror = () => reject(req.error);
      });
    },
  };
}

const seed = Math.floor(Math.random() * 1_000_000); // seed choice only; the simulation itself never uses Math.random
const engine = new Engine((r) => self.postMessage(r), seed, idbStorage(), () => performance.now());

self.onmessage = (e: MessageEvent<Command>) => engine.handle(e.data);

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  engine.pump((now - last) / 1000);
  last = now;
}, 16);
