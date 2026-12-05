// Map registry.
import type { MapDef, MapId } from '../world/types';
import { GLASSHOUSE } from './glasshouse';
import { POLAR } from './polar';
import { PROMENADE } from './promenade';

export const MAPS: Record<MapId, MapDef> = { promenade: PROMENADE, glasshouse: GLASSHOUSE, polar: POLAR };
export { MAP_IDS, type MapId } from '../world/types';
