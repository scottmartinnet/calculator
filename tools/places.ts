// Writes src/places.ts: city, airport, country and state names with their time zones. Run it with: npm run places
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
interface City {
  city: string;
  city_ascii: string;
  iso2: string;
  pop: number;
  timezone: string;
}
interface Country {
  id: string;
  name: string;
  timezones: string[];
}
const { cityMapping }: { cityMapping: City[] } = require('city-timezones');
const airports = new Map((require('airport-timezone') as { code: string; timezone: string }[]).map((a) => [a.code, a.timezone]));
const { getAllCountries }: { getAllCountries: () => Record<string, Country> } = require('countries-and-timezones');

// A country with several zones uses its capital's.
const CAPITAL: Record<string, string | undefined> = {
  AR: 'America/Argentina/Buenos_Aires',
  AU: 'Australia/Sydney',
  BR: 'America/Sao_Paulo',
  CA: 'America/Toronto',
  CD: 'Africa/Kinshasa',
  CL: 'America/Santiago',
  CN: 'Asia/Shanghai',
  CY: 'Asia/Nicosia',
  DE: 'Europe/Berlin',
  EC: 'America/Guayaquil',
  ES: 'Europe/Madrid',
  FM: 'Pacific/Pohnpei',
  GL: 'America/Nuuk',
  ID: 'Asia/Jakarta',
  KI: 'Pacific/Tarawa',
  KZ: 'Asia/Almaty',
  MH: 'Pacific/Majuro',
  MN: 'Asia/Ulaanbaatar',
  MX: 'America/Mexico_City',
  MY: 'Asia/Kuala_Lumpur',
  NZ: 'Pacific/Auckland',
  PF: 'Pacific/Tahiti',
  PG: 'Pacific/Port_Moresby',
  PS: 'Asia/Hebron',
  PT: 'Europe/Lisbon',
  RU: 'Europe/Moscow',
  UA: 'Europe/Kyiv',
  US: 'America/New_York',
  UZ: 'Asia/Tashkent',
  VN: 'Asia/Ho_Chi_Minh',
};
const COUNTRY_NAMES: Record<string, string | undefined> = {
  US: 'usa,united states,america,united states of america',
  GB: 'great britain,britain,wales,northern ireland',
  AE: 'uae,emirates',
  CZ: 'czechia,czech republic',
  KR: 'korea,south korea',
  KP: 'north korea',
  RU: 'russia',
  TR: 'turkey,türkiye',
  VN: 'vietnam',
  HK: 'hong kong',
  CI: 'ivory coast',
  MM: 'burma,myanmar',
  LA: 'laos',
  SY: 'syria',
  TZ: 'tanzania',
  MD: 'moldova',
  BO: 'bolivia',
  VE: 'venezuela',
  IR: 'iran',
  NL: 'holland,the netherlands',
  PS: 'palestine',
  TW: 'taiwan',
  MO: 'macau,macao',
  MK: 'macedonia,north macedonia',
  SZ: 'eswatini,swaziland',
  VA: 'vatican,vatican city',
  BN: 'brunei',
  CV: 'cape verde',
};
const STATES = {
  'America/New_York':
    'connecticut CT,delaware DE,district of columbia DC,florida FL,georgia GA,indiana IN,kentucky KY,maine ME,maryland MD,massachusetts MA,michigan MI,new hampshire NH,new jersey NJ,new york NY,north carolina NC,ohio OH,pennsylvania PA,rhode island RI,south carolina SC,vermont VT,virginia VA,west virginia WV',
  'America/Chicago':
    'alabama AL,arkansas AR,illinois IL,iowa IA,kansas KS,louisiana LA,minnesota MN,mississippi MS,missouri MO,nebraska NE,north dakota ND,oklahoma OK,south dakota SD,tennessee TN,texas TX,wisconsin WI',
  'America/Denver': 'colorado CO,montana MT,new mexico NM,utah UT,wyoming WY,idaho ID',
  'America/Phoenix': 'arizona AZ',
  'America/Los_Angeles': 'california CA,nevada NV,oregon OR,washington state WA',
  'America/Anchorage': 'alaska AK',
  'Pacific/Honolulu': 'hawaii HI',
  'America/Puerto_Rico': 'puerto rico PR',
  'America/Toronto': 'ontario ON,quebec QC',
  'America/Vancouver': 'british columbia BC',
  'America/Edmonton': 'alberta AB',
  'America/Regina': 'saskatchewan SK',
  'America/Winnipeg': 'manitoba MB',
  'America/Halifax': 'nova scotia NS,prince edward island PE',
  'America/Moncton': 'new brunswick NB',
  'America/St_Johns': 'newfoundland NL,newfoundland and labrador',
  'America/Whitehorse': 'yukon YT',
  'America/Yellowknife': 'northwest territories',
  'America/Iqaluit': 'nunavut NU',
  'Australia/Sydney': 'new south wales NSW,australian capital territory ACT',
  'Australia/Melbourne': 'victoria VIC',
  'Australia/Brisbane': 'queensland QLD',
  'Australia/Adelaide': 'south australia SA',
  'Australia/Perth': 'western australia',
  'Australia/Hobart': 'tasmania TAS',
  'Australia/Darwin': 'northern territory NT',
};
const RESORTS = {
  'Asia/Makassar': 'bali',
  'Asia/Bangkok': 'phuket,koh samui,pattaya,krabi',
  'America/Cancun': 'cancun,tulum,playa del carmen',
  'Europe/Rome': 'venice,florence,sicily,sardinia,capri',
  'Europe/Athens': 'santorini,mykonos,crete,corfu,rhodes',
  'Europe/Madrid': 'ibiza,mallorca,majorca',
  'Atlantic/Canary': 'tenerife,canary islands,gran canaria,lanzarote',
  'Pacific/Honolulu': 'maui,oahu,kauai,waikiki',
  'America/Los_Angeles': 'lake tahoe,palm springs,napa,silicon valley',
  'America/Denver': 'aspen,vail,jackson hole,yellowstone',
  'America/New_York': 'key west,disney world,niagara falls',
  'Asia/Ho_Chi_Minh': 'saigon,hanoi,da nang',
  'Asia/Kathmandu': 'everest',
  'America/Lima': 'machu picchu,cusco',
  'Indian/Maldives': 'maldives',
  'Pacific/Tahiti': 'bora bora',
  'Pacific/Easter': 'easter island',
  'Pacific/Galapagos': 'galapagos',
  'Pacific/Auckland': 'queenstown',
  'Australia/Brisbane': 'gold coast,cairns',
  'Africa/Johannesburg': 'cape town,johannesburg',
  'Europe/Monaco': 'monte carlo',
};
const AIRPORTS =
  `ATL LAX ORD DFW DEN JFK SFO SEA LAS MCO EWR CLT PHX IAH MIA BOS MSP FLL DTW PHL LGA BWI SLC SAN IAD DCA MDW TPA PDX HNL STL DAL HOU BNA AUS OAK SJC SMF MSY RDU SNA MCI IND CLE PIT CVG CMH SAT JAX RSW BDL PVD MKE ABQ OMA BUF BUR ONT ANC OGG KOA LIH TUS OKC MEM SDF RIC BOI
YYZ YVR YUL YYC YEG YOW YHZ YWG MEX CUN GDL MTY SJD PVR GRU GIG BSB EZE SCL LIM BOG UIO CCS PTY SJO SJU MBJ NAS PUJ HAV
LHR LGW STN LTN LCY MAN BHX EDI GLA BRS DUB CDG ORY NCE LYS MRS TLS AMS EIN BRU FRA MUC BER DUS HAM CGN STR ZRH GVA BSL VIE PRG BUD WAW KRK MAD BCN AGP PMI VLC SVQ IBZ LIS OPO FCO MXP LIN VCE NAP BLQ ATH SKG JTR JMK HER CPH ARN OSL BGO HEL KEF RIX VNO TLL SVO DME LED IST SAW AYT ESB OTP SOF BEG ZAG SPU DBV KBP MLA LCA
DXB AUH DOH KWI BAH RUH JED MCT AMM BEY TLV CAI CMN RAK TUN ALG LOS ACC NBO ADD JNB CPT DUR DAR KGL MRU SEZ
DEL BOM BLR MAA HYD CCU COK GOI CMB MLE KTM DAC KHI LHE ISB TAS ALA BKK DMK HKT CNX USM SGN HAN DAD REP PNH RGN KUL PEN BKI SIN CGK DPS SUB MNL CEB HKG MFM TPE KHH PEK PKX PVG SHA CAN SZX CTU XIY KMG HGH ICN GMP PUS CJU NRT HND KIX ITM CTS FUK OKA NGO
SYD MEL BNE PER ADL CBR OOL CNS HBA DRW AKL WLG CHC ZQN NAN PPT GUM`.split(/\s+/);
// Everyday words that are also small places.
const WORDS =
  /^(of|date|most|same|man|split|bath|mobile|orange|columbia|nice|reading|total|central|lunch|sale|best|data|bar|along|enterprise|home)$/;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
type Zones = Map<string, string>; // name -> time zone
const zone: Zones = new Map(),
  code: Zones = new Map();
const put = (map: Zones, name: string, z?: string) => {
  if (name && z && !map.has(name)) map.set(name, z);
};
for (const [z, l] of Object.entries(STATES))
  for (const s of l.split(',')) {
    const m = /^(.*?)(?: ([A-Z]{2,3}))?$/.exec(s)!;
    if (m[2]) put(code, m[2], z);
    if (!/^(georgia|new york)$/.test(m[1])) put(zone, m[1], z);
  }
for (const c of Object.values(getAllCountries())) {
  const z = CAPITAL[c.id] || (c.timezones.length === 1 ? c.timezones[0] : undefined);
  if (z) for (const n of [plain(c.name), ...(COUNTRY_NAMES[c.id] || '').split(',')]) put(zone, n, z);
}
for (const [z, l] of Object.entries(RESORTS)) for (const n of l.split(',')) put(zone, n, z);
const big = cityMapping
  .filter((c) => c.timezone && (c.pop > 3e5 || (c.pop > 1e5 && ['US', 'CA', 'GB', 'AU', 'NZ', 'IE'].includes(c.iso2))))
  .sort((a, b) => b.pop - a.pop);
for (const c of big)
  for (const n of [plain(c.city), plain(c.city_ascii)])
    if (n.length > 2 && (c.pop > 2e5 || !WORDS.test(n)) && /^[\p{L} .'’-]+$/u.test(n)) put(zone, n, c.timezone);
for (const a of AIRPORTS) {
  const z = airports.get(a);
  if (z) put(code, a, z);
  else console.warn('no zone for', a);
}

const byZone = (map: Zones) => {
  const g: Record<string, string[]> = {};
  for (const [n, z] of map) (g[z] ||= []).push(n);
  return Object.keys(g)
    .sort()
    .map((z) => `  '${z}': ${JSON.stringify(g[z].sort().join())},`)
    .join('\n');
};
writeFileSync(
  new URL('../src/places.ts', import.meta.url),
  `// Made by tools/places.ts; don't edit by hand.\nexport const NAMES = {\n${byZone(zone)}\n};\n// Written in capitals: airports and states\nexport const PLACE_CODES = {\n${byZone(code)}\n};\n`,
);
console.log(zone.size, 'names,', code.size, 'codes');
