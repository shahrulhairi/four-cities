import type { World } from "./world";

/** FNV-1a over raw bytes. Used to prove two runs produced the same world. */
function fnvBytes(h: number, bytes: Uint8Array): number {
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i] as number;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function worldHash(world: World): string {
  let h = 0x811c9dc5;
  h = fnvBytes(h, new Uint8Array(new Int32Array([world.tick, world.citizens.count, world.events.events.length]).buffer));
  for (const arr of world.citizens.hotArrays()) {
    h = fnvBytes(h, new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  }
  return h.toString(16).padStart(8, "0");
}
