// Persistent records per team size, saved to a JSON file:
// fastest Boss Rush clears ("rush") and best survival round per map ("survival:<map>").
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Records } from '../shared/sim/Sim';

type Data = Record<string, Record<string, number>>;

/** Lower is better for these kinds; higher for everything else. */
const LOWER_IS_BETTER = new Set(['rush']);

export class FileRecords implements Records {
  private data: Data = {};
  constructor(private file: string) {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (d && typeof d === 'object') this.data = d;
    } catch {
      /* first run */
    }
  }
  get(kind: string, players: number) {
    return this.data[kind]?.[players] ?? null;
  }
  submit(kind: string, players: number, value: number) {
    const tab = (this.data[kind] ??= {});
    const cur = tab[players];
    const better = cur === undefined || (LOWER_IS_BETTER.has(kind) ? value < cur : value > cur);
    if (better) {
      tab[players] = value;
      try {
        mkdirSync(path.dirname(this.file), { recursive: true });
        writeFileSync(this.file, JSON.stringify(this.data, null, 2));
      } catch (e) {
        console.warn('Could not save records:', (e as Error).message);
      }
    }
    return better;
  }
}
