// Airport database, geographic projection, time zones and sun position
// Positions are approximate; runway headings are true headings (approx).
import { DEG, RAD } from './util.js';

export const ORIGIN = { lat: 30.11149935, lon: 31.4139319 }; // Cairo Intl (HECA) runway 05C midpoint — world origin
export const ORIGIN_ELEV_M = 116.4;
const R_EARTH = 6371000;

// --- azimuthal equidistant projection centred on Cairo ---
export function geoToWorld(lat, lon) {
  const p1 = ORIGIN.lat * DEG, p2 = lat * DEG, dl = (lon - ORIGIN.lon) * DEG;
  const c = Math.acos(Math.min(1, Math.max(-1, Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl))));
  const d = c * R_EARTH;
  const brg = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl));
  return { x: d * Math.sin(brg), z: -d * Math.cos(brg) };
}
export function worldToGeo(x, z) {
  const d = Math.hypot(x, z) / R_EARTH, brg = Math.atan2(x, -z);
  const p1 = ORIGIN.lat * DEG, l1 = ORIGIN.lon * DEG;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg));
  const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 * RAD, lon: l2 * RAD };
}
export function gcDistance(a, b) {
  const p1 = a.lat * DEG, p2 = b.lat * DEG, dp = p2 - p1, dl = (b.lon - a.lon) * DEG;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}

// --- airports ---
// runways: [designator pair, length m, lateral offset m]; hdg = true heading of the first designator
export const AIRPORTS = [
  { id: 'HECA', iata: 'CAI', name: 'Cairo International', city: 'Cairo', country: 'Egypt', lat: 30.11149935, lon: 31.4139319, elev: 382, hdg: 48.97, tz: 'Africa/Cairo', detailed: true },
  { id: 'HEBA', iata: 'HBE', name: 'Borg El Arab', city: 'Alexandria', country: 'Egypt', lat: 30.9177, lon: 29.6964, elev: 177, hdg: 140, tz: 'Africa/Cairo', rwys: [[['14', '32'], 3400, 0]], sea: { brg: 0, dist: 21000 } },
  { id: 'HEGN', iata: 'HRG', name: 'Hurghada International', city: 'Hurghada', country: 'Egypt', lat: 27.1783, lon: 33.7994, elev: 52, hdg: 162, tz: 'Africa/Cairo', rwys: [[['16', '34'], 4000, 0]], sea: { brg: 70, dist: 4500 } },
  { id: 'HESH', iata: 'SSH', name: 'Sharm El Sheikh International', city: 'Sharm El Sheikh', country: 'Egypt', lat: 27.9773, lon: 34.3950, elev: 143, hdg: 43, tz: 'Africa/Cairo', rwys: [[['04L', '22R'], 3080, 0], [['04R', '22L'], 3080, 300]], sea: { brg: 140, dist: 6500 } },
  { id: 'HELX', iata: 'LXR', name: 'Luxor International', city: 'Luxor', country: 'Egypt', lat: 25.6710, lon: 32.7066, elev: 294, hdg: 20, tz: 'Africa/Cairo', rwys: [[['02', '20'], 3000, 0]] },
  { id: 'HESN', iata: 'ASW', name: 'Aswan International', city: 'Aswan', country: 'Egypt', lat: 23.9644, lon: 32.8200, elev: 662, hdg: 172, tz: 'Africa/Cairo', rwys: [[['17', '35'], 3400, 0]] },
  { id: 'OJAI', iata: 'AMM', name: 'Queen Alia International', city: 'Amman', country: 'Jordan', lat: 31.7226, lon: 35.9932, elev: 2395, hdg: 87, tz: 'Asia/Amman', rwys: [[['08L', '26R'], 3660, 0], [['08R', '26L'], 3660, 400]] },
  { id: 'OLBA', iata: 'BEY', name: 'Beirut Rafic Hariri International', city: 'Beirut', country: 'Lebanon', lat: 33.8209, lon: 35.4884, elev: 87, hdg: 166, tz: 'Asia/Beirut', rwys: [[['16', '34'], 3395, 0]], sea: { brg: 270, dist: 1600 } },
  { id: 'OEJN', iata: 'JED', name: 'King Abdulaziz International', city: 'Jeddah', country: 'Saudi Arabia', lat: 21.6796, lon: 39.1565, elev: 48, hdg: 160, tz: 'Asia/Riyadh', rwys: [[['16L', '34R'], 4000, 0], [['16R', '34L'], 3800, -1100]], sea: { brg: 255, dist: 5000 } },
  { id: 'OERK', iata: 'RUH', name: 'King Khalid International', city: 'Riyadh', country: 'Saudi Arabia', lat: 24.9576, lon: 46.6988, elev: 2049, hdg: 152, tz: 'Asia/Riyadh', rwys: [[['15L', '33R'], 4205, 0], [['15R', '33L'], 4205, 1500]] },
  { id: 'OMDB', iata: 'DXB', name: 'Dubai International', city: 'Dubai', country: 'UAE', lat: 25.2528, lon: 55.3644, elev: 62, hdg: 121, tz: 'Asia/Dubai', rwys: [[['12L', '30R'], 4450, 0], [['12R', '30L'], 4000, 385]], sea: { brg: 315, dist: 6000 } },
  { id: 'LGAV', iata: 'ATH', name: 'Athens International', city: 'Athens', country: 'Greece', lat: 37.9364, lon: 23.9445, elev: 308, hdg: 36, tz: 'Europe/Athens', rwys: [[['03L', '21R'], 4000, 0], [['03R', '21L'], 3800, 1500]], sea: { brg: 90, dist: 6000 } },
  { id: 'LTFM', iata: 'IST', name: 'Istanbul Airport', city: 'Istanbul', country: 'Türkiye', lat: 41.2753, lon: 28.7519, elev: 325, hdg: 175, tz: 'Europe/Istanbul', rwys: [[['17L', '35R'], 4100, 0], [['17R', '35L'], 3750, -1200]], sea: { brg: 0, dist: 3500 } },
];
for (const a of AIRPORTS) {
  const p = geoToWorld(a.lat, a.lon);
  a.x = p.x; a.z = p.z;
  a.y = a.elev * 0.3048 - ORIGIN_ELEV_M;
}
export const airportById = (id) => AIRPORTS.find((a) => a.id === id);

// local airport frame (u along runway heading, w to the right) -> world
export function apToWorld(ap, u, w) {
  const h = ap.hdg * DEG, s = Math.sin(h), c = Math.cos(h);
  return { x: ap.x + u * s + w * c, z: ap.z - u * c + w * s };
}
export function worldToAp(ap, x, z) {
  const h = ap.hdg * DEG, s = Math.sin(h), c = Math.cos(h);
  const dx = x - ap.x, dz = z - ap.z;
  return { u: dx * s - dz * c, w: dx * c + dz * s };
}

// --- generic airport layout (Cairo has its own detailed layout in airport.js) ---
export function genericLayout(ap) {
  const runways = ap.rwys.map(([name, len, w], i) => ({ id: String.fromCharCode(65 + i), name, w, u0: -len / 2, u1: len / 2, width: 45 + (len > 3500 ? 15 : 0) }));
  const minW = Math.min(...runways.map((r) => r.w));
  // terminal side = left of the leftmost runway
  const shift = minW; // everything on terminal side is relative to this runway
  const r0 = runways.find((r) => r.w === minW);
  const taxiW = shift - 190;
  const taxi = [[[r0.u0 - 60, taxiW], [r0.u1 + 60, taxiW]]];
  const nConn = Math.max(3, Math.round((r0.u1 - r0.u0) / 900));
  for (let i = 0; i <= nConn; i++) {
    const u = r0.u0 + 10 + (r0.u1 - r0.u0 - 20) * (i / nConn);
    const wMax = Math.max(...runways.map((r) => r.w));
    taxi.push([[u, taxiW], [u, wMax]]);
  }
  const STAND_W = shift - 633;
  const stands = [];
  for (let u = -540; u <= 540; u += 72) stands.push({ u, term: 'T1' });
  const holds = [];
  for (let i = 0; i <= nConn; i++) holds.push(r0.u0 + 10 + (r0.u1 - r0.u0 - 20) * (i / nConn));
  return {
    detailed: false, runways, taxi, stands, standW: STAND_W, holdW: shift - 92, holds,
    aprons: [[0, shift - 432, 1300, 435]],
    terminals: [{ type: 'glass', u0: -590, u1: 590, w: shift - 665, sign: `${ap.city.toUpperCase()}  ${ap.iata}` }],
    tower: [760, shift - 905], hangars: [[-1050, shift - 760]], hangarApron: [-1050, shift - 560, 360, 260],
    roads: [[0, shift - 985, 2200, 22], [0, shift - 1040, 2200, 22]], parks: [[-350, shift - 900, 500, 90], [450, shift - 900, 400, 90]],
    palms: { u0: -1000, u1: 1000, ws: [shift - 972, shift - 1053] },
    service: [-600, shift - 470], masts: { u0: -620, u1: 620, w: shift - 560 },
    fence: [[r0.u0 - 800, shift - 1150], [r0.u1 + 800, shift - 1150], [r0.u1 + 800, Math.max(...runways.map((r) => r.w)) + 500], [r0.u0 - 800, Math.max(...runways.map((r) => r.w)) + 500]],
    signs: runways.flatMap((rw) => [[r0.u0 + 10, taxiW + 75, `${rw.name[0]}-${rw.name[1]}|A`, 'rwy']]),
  };
}

// --- time ---
export function localTimeString(tz, date = new Date(), withDay = false) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false, ...(withDay ? { weekday: 'short', day: '2-digit', month: 'short' } : {}) }).format(date);
}
export function tzOffsetLabel(tz, date = new Date()) {
  const s = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(date).find((p) => p.type === 'timeZoneName');
  return s ? s.value.replace('GMT', 'UTC') : '';
}

// --- sun position (NOAA approximation) ---
export function sunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lon) * DEG;
  const ha = lst - ra;
  const la = lat * DEG;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { el: el * RAD, az: ((az * RAD) + 360) % 360 };
}

// --- flight planning ---
export function planFlight(dep, arr) {
  const dist = gcDistance(dep, arr);
  const nm = dist / 1852;
  const cruiseFt = nm < 150 ? 15000 : nm < 300 ? 25000 : nm < 600 ? 33000 : 37000;
  const cruiseKt = nm < 150 ? 300 : nm < 300 ? 380 : 450; // ground speed estimate
  const minutes = 12 /* taxi */ + 14 /* climb+descent overhead */ + (nm / cruiseKt) * 60;
  const tripFuel = 900 + nm * 5.6; // kg (A320-class approx)
  const fuel = Math.min(18700, Math.round((tripFuel + 2800) / 100) * 100);
  return { dist, nm, cruiseFt, cruiseKt, minutes, fuel };
}
