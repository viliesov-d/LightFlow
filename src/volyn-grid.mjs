// Adapted from uapowerguardkit/outage-data-ua, plugins/regions/volyn
// MIT (c) 2025 Alexander Tartmin. See docs/outage-data-license.txt.
import { sha256 } from './schedule-png.mjs';

// The two time axes, paired queue columns and the legend have fixed pixels.
// A rearranged row, swapped legend or new font requires a fresh visual review.
const layout = 'fc188192959884281720a10154b9c0922de079f00c16c9eb2484367000aff9f2';

async function labelFingerprint({ width, data }) {
  const parts = [];
  function rectangle(x, y, w, h) {
    for (let row = y; row < y + h; row++) {
      const start = (row * width + x) * 4;
      parts.push(data.subarray(start, start + w * 4));
    }
  }
  for (const y of [350, 1241]) {
    rectangle(15, y, 1718, 67);
    rectangle(15, y + 70, 158, 717);
  }
  rectangle(535, 2085, 830, 80);
  return sha256(await new Blob(parts).arrayBuffer());
}

// Check the printed date independently of the archive. Each digit occupies
// a 5 × 7 grid. '?' allows a stroke edge to shift across a bin boundary.
const digits = [
  '.###. ##.## ##.?# ##.?# ##.?# ##.## .###.',
  '.##?. #?#?. ..#?. ..#?. ..#?. ..#?. #####',
  '.###. ##.## ...## ..?#. .##.. ##... #####',
  '.###. ##.## ...## ..##. ...## ##.## .###.',
  '...#. ..##. .#.#. .#.#. ##### ##### ...#.',
  '##### ##... ####. ##### ....# ##.## .###.',
  '.###. ##.#? ##... ##### ##.?# ##.## .###.',
  '##### ...## ...#. ..##. ..#.. .?#.. .##..',
  '.###. ##.## ##.## .###. ##..# ##.## .###.',
  '.###. ##.## ##.## ##### ...## ##.## .###.',
].map(pattern => pattern.replaceAll(' ', ''));

function digit(left, right, top, bottom, ink) {
  const w = right - left;
  const h = bottom - top;
  if (w < 17 || w > 22 || h !== 28) throw new Error('Invalid date digit');
  let mask = '';
  for (let j = 0; j < 7; j++) {
    for (let i = 0; i < 5; i++) {
      const start = left + Math.floor(i * w / 5);
      const end = left + Math.floor((i + 1) * w / 5);
      let count = 0;
      for (let y = top + j * 4; y < top + (j + 1) * 4; y++) {
        for (let x = start; x < end; x++) if (ink(x, y)) count++;
      }
      mask += count >= (end - start) * 2 ? '#' : '.';
    }
  }
  const matches = digits.flatMap((pattern, i) =>
    [...pattern].every((value, k) => value === '?' || mask[k] === value) ? [i] : []);
  if (matches.length !== 1) throw new Error('Unknown or ambiguous date digit');
  return String(matches[0]);
}

function printedDate({ data, width }) {
  const ink = (x, y) => data[(y * width + x) * 4] < 130;
  let left;
  let top = 206;
  let bottom = 160;
  let label = '';
  for (let x = 154; x < 380; x++) {
    let occupied = false;
    for (let y = 160; y < 206; y++) {
      if (!ink(x, y)) continue;
      occupied = true;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
    if (occupied) {
      left ??= x;
    } else if (left !== undefined) {
      const dot = x - left >= 4 && x - left <= 6 && bottom - top >= 4 && bottom - top <= 6 && bottom === 197;
      label += dot ? '.' : digit(left, x, top, bottom, ink);
      left = undefined;
      top = 206;
      bottom = 160;
    }
  }
  if (left !== undefined || !/^\d{2}\.\d{2}\.\d{4}$/.test(label)) throw new Error('Missing schedule date');
  return label.split('.').reverse().join('-');
}


const white = 0xffffffff;
const on = 0xb9c8d7ff;
const off = 0x446e9bff;
const gridWidth = 24 * 65 + 3;

// Coordinates describe one verified layout, including its three-pixel white grid.
export async function volynGrid(image, date) {
  if (printedDate(image) !== date || await labelFingerprint(image) !== layout) throw Error("Unverified Volyn date or layout");
  const { width, pixels } = image;
  function solid(x, y, w, h, color) {
    for (let row = y; row < y + h; row++) {
      let offset = (row * width + x) * 4;
      const end = offset + w * 4;
      for (; offset < end; offset += 4) {
        if (pixels.getUint32(offset) !== color) throw new Error('Unexpected schedule color or grid');
      }
    }
  }

  solid(539, 2091, 60, 60, on);
  solid(893, 2091, 60, 60, off);
  const queues = {};
  for (const top of [420, 1311]) {
    solid(173, top - 3, gridWidth, 3, white);
    for (let i = 0; i < 12; i++) {
      const group = `${1 + Math.floor(i / 2)}.${1 + i % 2}`;
      const slots = queues[group] ??= [];
      const y = top + 60 * i;
      solid(173, y, 3, 57, white);
      solid(173, y + 57, gridWidth, 3, white);
      for (let j = 0; j < 24; j++) {
        const x = 176 + 65 * j;
        const color = pixels.getUint32((y * width + x) * 4);
        if (color !== on && color !== off) throw new Error('Unknown schedule color');
        solid(x, y, 62, 57, color);
        solid(x + 62, y, 3, 57, white);
        slots.push(color === on ? 'on' : 'off');
      }
    }
  }
  return queues;
}
