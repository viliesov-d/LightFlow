// Adapted from uapowerguardkit/outage-data-ua, plugins/regions/zakarpattia
// MIT (c) 2025 Alexander Tartmin. See docs/outage-data-license.txt.
import { sha256 } from './schedule-png.mjs';


// Black ink only, covering the verified 00:00–23:30 headers, 1.1–6.2
// queue labels and date separators. Neither schedules nor dates are stored.
const labelHash = '277887a76cca82fd62a8ff91faa89622ca5045cbef27e760992cc18e357e8ae1';

async function labelFingerprint({ data, width }) {
  const parts = [];
  for (const [left, right, top, bottom] of [
    [202, 2010, 49, 121], [12, 195, 127, 515], [1334, 1338, 24, 36], [1356, 1360, 24, 36],
  ]) {
    const mask = new Uint8Array((right - left) * (bottom - top));
    let i = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const p = (width * y + x) * 4;
        mask[i++] = Math.max(data[p], data[p + 1], data[p + 2]) < 128 ? 1 : 0;
      }
    }
    parts.push(mask);
  }
  return sha256(await new Blob(parts).arrayBuffer());
}


// The bold hours and date share 9×12 digit cells. Summing ink by row
// compensates for fractional horizontal placement of anti-aliased glyphs.
function digitProfile(sample) {
  return Array.from({ length: 12 }, (_, y) => {
    let ink = 0;
    let moment = 0;
    for (let x = 0; x < 9; x++) {
      const weight = 255 - sample(x, y);
      ink += weight;
      moment += x * weight;
    }
    return { ink, center: ink ? moment / ink : 0 };
  });
}

function matches(profile, reference) {
  let difference = 0;
  let total = 0;
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i];
    const b = reference[i];
    if (a.ink && b.ink && Math.abs(a.center - b.center) > 0.65) return false;
    difference += Math.abs(a.ink - b.ink);
    total += Math.max(a.ink, b.ink);
  }
  // On verified tables matching digits differ by <1%, distinct ones by >8%.
  return difference < total * 0.03;
}

export function readDate({ data, width }, columns) {
  function shade(x, y) {
    const p = (width * y + x) * 4;
    if (data[p] !== data[p + 1] || data[p] !== data[p + 2]) throw new Error('Unexpected digit color');
    return data[p];
  }
  // The second digit of each vertical label 00:00 to 09:00 is the reference.
  const digits = columns.slice(0, 10).map(left => digitProfile((x, y) => shade(left + 11 + y, 99 - x)));
  const date = [1316, 1325, 1338, 1347, 1360, 1369, 1378, 1387].map(left => {
    const profile = digitProfile((x, y) => shade(left + x, 24 + y));
    const found = digits.filter(candidate => matches(profile, candidate));
    if (found.length !== 1) throw new Error('Unrecognized date digit');
    return digits.indexOf(found[0]);
  }).join('');
  return [date.slice(4), date.slice(2, 4), date.slice(0, 2)].join('-');
}

const columns = Array.from({ length: 25 }, (_, i) => 202 + Math.round(i * 75.25));
const black = 0x000000ff;
const white = 0xffffffff;

export function readRows({ pixels, width }) {
  const pixel = (x, y) => pixels.getUint32((y * width + x) * 4);
  const rows = {};
  const palette = new Set();
  let hasOutage = false;
  for (let i = 0; i < 12; i++) {
    const group = Math.floor(i / 2);
    const top = 127 + group * 66 + (i % 2) * 30;
    const color = pixel(110, top + 4);
    const channels = [color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255];
    if (Math.max(...channels) - Math.min(...channels) < 80) throw new Error('Invalid queue color');
    // The queue and subqueue labels independently show the outage color.
    for (const x of [16, 90, 110, 186]) {
      for (let y = top; y < top + 28; y++) {
        if (pixel(x, y) !== color) throw new Error('Inconsistent queue colors');
      }
    }
    palette.add(color);
    const states = [];
    for (let hour = 0; hour < 24; hour++) {
      const left = columns[hour] + 2;
      const right = columns[hour + 1];
      const middle = Math.floor((left + right) / 2);
      for (const [start, end] of [[left, middle], [middle, right]]) {
        const fill = pixel(start, top);
        if (fill !== color && fill !== white) throw new Error('Unknown half-hour color');
        for (let x = start; x < end; x++) {
          if (pixel(x, top - 1) !== black || pixel(x, top + 28) !== black) throw new Error('Missing row border');
          for (let y = top; y < top + 28; y++) {
            if (pixel(x, y) !== fill) throw new Error('Inconsistent half-hour cell');
          }
        }
        states.push(fill === color ? 'off' : 'on');
        if (fill === color) hasOutage = true;
      }
      for (let y = top; y < top + 28; y++) {
        if (pixel(left - 1, y) !== black || pixel(right, y) !== black) throw new Error('Missing hour border');
      }
    }
    rows[(group + 1) + '.' + (i % 2 + 1)] = states;
  }
  if (!hasOutage || palette.size !== 6) throw new Error('Unconfirmed schedule');
  return rows;
}

export async function zakarpattiaGrid(image, date) {
  if (readDate(image, columns) !== date || await labelFingerprint(image) !== labelHash)
    throw Error("Unverified Zakarpattia date or layout");
  return readRows(image);
}
