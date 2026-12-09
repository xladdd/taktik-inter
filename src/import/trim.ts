// Finds the TrimBox of the first page in raw PDF bytes (print PDFs from InDesign write it
// uncompressed in the page dictionary). Returns null when none matches the IDML page size.

import type { Box } from "../lib/types";

const KEY = [47, 84, 114, 105, 109, 66, 111, 120]; // "/TrimBox"

export function detectTrim(bytes: Uint8Array, pageSize: { w: number; h: number }): Box | null {
  const limit = bytes.length - KEY.length;
  for (let i = 0; i < limit; i++) {
    if (bytes[i] !== 47) continue;
    let ok = true;
    for (let k = 1; k < KEY.length; k++) if (bytes[i + k] !== KEY[k]) { ok = false; break; }
    if (!ok) continue;
    let s = "";
    for (let j = i + KEY.length; j < Math.min(bytes.length, i + KEY.length + 120); j++) {
      s += String.fromCharCode(bytes[j]);
      if (bytes[j] === 93) break; // "]"
    }
    const m = /^\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/.exec(s);
    if (!m) continue;
    const v = m.slice(1).map(Number);
    const box: Box = [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])];
    if (Math.abs(box[2] - box[0] - pageSize.w) < 3 && Math.abs(box[3] - box[1] - pageSize.h) < 3) return box;
  }
  return null;
}
