// Fastest Boss Rush clears and best Feeding Frenzy scores, per team size, persisted to a JSON file.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Records } from '../shared/sim/Sim';

type Data = { rush: Record<string, number>; frenzy: Record<string, number> };

export class FileRecords implements Records {
  private data: Data = { rush: {}, frenzy: {} };
  constructor(private file: string) {
    try {
      this.data = { rush: {}, frenzy: {}, ...JSON.parse(readFileSync(file, 'utf8')) };
    } catch {
      /* first run */
    }
  }
  get(kind: 'rush' | 'frenzy', players: number) {
    return this.data[kind][players] ?? null;
  }
  submit(kind: 'rush' | 'frenzy', players: number, value: number) {
    const cur = this.data[kind][players];
    const better = cur === undefined || (kind === 'rush' ? value < cur : value > cur);
    if (better) {
      this.data[kind][players] = value;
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
