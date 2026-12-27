import { NAMES, PLACE_CODES } from './places.ts';

export type Zone = string | { offset: number }; // an IANA name, or minutes ahead of UTC
// Abbreviations and short names -> IANA zones; cities, countries, states and airports are in places.ts.
const EXTRA: Record<string, string> = {
  eastern: 'America/New_York',
  central: 'America/Chicago',
  mountain: 'America/Denver',
  pacific: 'America/Los_Angeles',
  akst: 'America/Anchorage',
  akdt: 'America/Anchorage',
  hst: 'Pacific/Honolulu',
  mt: 'America/Denver',
  pst: 'America/Los_Angeles',
  pdt: 'America/Los_Angeles',
  pt: 'America/Los_Angeles',
  mst: 'America/Denver',
  mdt: 'America/Denver',
  cst: 'America/Chicago',
  cdt: 'America/Chicago',
  ct: 'America/Chicago',
  est: 'America/New_York',
  edt: 'America/New_York',
  et: 'America/New_York',
  gmt: 'UTC',
  utc: 'UTC',
  bst: 'Europe/London',
  cet: 'Europe/Paris',
  cest: 'Europe/Paris',
  ist: 'Asia/Kolkata',
  jst: 'Asia/Tokyo',
  aest: 'Australia/Brisbane',
  aedt: 'Australia/Sydney',
  seattle: 'America/Los_Angeles',
  'san francisco': 'America/Los_Angeles',
  'san fran': 'America/Los_Angeles',
  sf: 'America/Los_Angeles',
  la: 'America/Los_Angeles',
  vegas: 'America/Los_Angeles',
  philly: 'America/New_York',
  'san diego': 'America/Los_Angeles',
  portland: 'America/Los_Angeles',
  'las vegas': 'America/Los_Angeles',
  lax: 'America/Los_Angeles',
  sfo: 'America/Los_Angeles',
  california: 'America/Los_Angeles',
  austin: 'America/Chicago',
  dallas: 'America/Chicago',
  houston: 'America/Chicago',
  texas: 'America/Chicago',
  'new orleans': 'America/Chicago',
  minneapolis: 'America/Chicago',
  'salt lake city': 'America/Denver',
  colorado: 'America/Denver',
  boston: 'America/New_York',
  miami: 'America/New_York',
  atlanta: 'America/New_York',
  washington: 'America/New_York',
  philadelphia: 'America/New_York',
  nyc: 'America/New_York',
  jfk: 'America/New_York',
  montreal: 'America/Toronto',
  hawaii: 'Pacific/Honolulu',
  alaska: 'America/Anchorage',
  uk: 'Europe/London',
  england: 'Europe/London',
  scotland: 'Europe/London',
  ireland: 'Europe/Dublin',
  france: 'Europe/Paris',
  germany: 'Europe/Berlin',
  munich: 'Europe/Berlin',
  frankfurt: 'Europe/Berlin',
  spain: 'Europe/Madrid',
  barcelona: 'Europe/Madrid',
  italy: 'Europe/Rome',
  milan: 'Europe/Rome',
  netherlands: 'Europe/Amsterdam',
  switzerland: 'Europe/Zurich',
  geneva: 'Europe/Zurich',
  greece: 'Europe/Athens',
  japan: 'Asia/Tokyo',
  osaka: 'Asia/Tokyo',
  china: 'Asia/Shanghai',
  beijing: 'Asia/Shanghai',
  india: 'Asia/Kolkata',
  mumbai: 'Asia/Kolkata',
  delhi: 'Asia/Kolkata',
  bangalore: 'Asia/Kolkata',
  thailand: 'Asia/Bangkok',
  korea: 'Asia/Seoul',
  'south korea': 'Asia/Seoul',
  taiwan: 'Asia/Taipei',
  philippines: 'Asia/Manila',
  vietnam: 'Asia/Ho_Chi_Minh',
  israel: 'Asia/Jerusalem',
  'tel aviv': 'Asia/Jerusalem',
  'abu dhabi': 'Asia/Dubai',
  'new zealand': 'Pacific/Auckland',
};
let cities: Map<string, string> | undefined;
const codes = new Map<string, string>();
export function findZone(name: string): Zone | null {
  const n = name.trim().toLowerCase();
  const g = /^(?:gmt|utc) ?([+-]) ?(\d{1,2})(?::?(\d\d))?$/.exec(n);
  if (g) return { offset: (g[1] === '+' ? 1 : -1) * (+g[2] * 60 + +(g[3] || 0)) };
  if (!cities) {
    cities = new Map();
    for (const z of Intl.supportedValuesOf('timeZone')) cities.set(z.split('/').pop()!.replace(/_/g, ' ').toLowerCase(), z);
    for (const [z, names] of Object.entries(NAMES)) for (const c of names.split(',')) cities.set(c, z);
    for (const k in EXTRA) cities.set(k, EXTRA[k]);
    for (const [z, names] of Object.entries(PLACE_CODES)) for (const c of names.split(',')) codes.set(c, z);
  }
  return cities.get(n) || codes.get(name.trim()) || cities.get(n.normalize('NFD').replace(/\p{M}/gu, '')) || null;
}
// Minutes ahead of UTC at an instant.
export function zoneOffset(zone: Zone, ms: number) {
  if (typeof zone === 'object') return zone.offset;
  const p: Record<string, number> = {};
  for (const { type, value } of new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(ms))
    p[type] = +value;
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms) / 6e4);
}
