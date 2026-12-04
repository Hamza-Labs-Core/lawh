// Generates a crisp 1200x630 PNG Open Graph social share card with zero external dependencies.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const W = 1200;
const H = 630;

const BG = [0x12, 0x16, 0x1a, 0xff];
const S1 = [0x1a, 0x20, 0x26, 0xff];
const S2 = [0x23, 0x2b, 0x33, 0xff];
const LINE = [0x34, 0x40, 0x4b, 0xff];
const ACCENT = [0xe0, 0xb1, 0x5a, 0xff];
const ACCENT_SOFT = [0xe0, 0xb1, 0x5a, 0x2c];
const OK = [0x6f, 0xcf, 0x97, 0xff];
const INK = [0xee, 0xf2, 0xf4, 0xff];
const MUTED = [0xa3, 0xb0, 0xba, 0xff];

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function blend(buf, x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= W || y >= H || alpha <= 0) return;
  const i = (y * W + x) * 4;
  const a = Math.min(1, alpha) * (color[3] / 255);
  const inv = 1 - a;
  buf[i] = Math.round(color[0] * a + buf[i] * inv);
  buf[i + 1] = Math.round(color[1] * a + buf[i + 1] * inv);
  buf[i + 2] = Math.round(color[2] * a + buf[i + 2] * inv);
  buf[i + 3] = 255;
}

function fillRoundedRect(buf, x, y, w, h, r, color) {
  const x0 = Math.max(0, Math.floor(x) - 1);
  const y0 = Math.max(0, Math.floor(y) - 1);
  const x1 = Math.min(W - 1, Math.ceil(x + w) + 1);
  const y1 = Math.min(H - 1, Math.ceil(y + h) + 1);
  const cx0 = x + r, cy0 = y + r, cx1 = x + w - r, cy1 = y + h - r;
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 < cx0 ? cx0 - (px + 0.5) : px + 0.5 > cx1 ? (px + 0.5) - cx1 : 0;
      const dy = py + 0.5 < cy0 ? cy0 - (py + 0.5) : py + 0.5 > cy1 ? (py + 0.5) - cy1 : 0;
      const dist = dx > 0 || dy > 0 ? Math.hypot(dx, dy) - r : Math.max(x - (px + 0.5), (px + 0.5) - (x + w), y - (py + 0.5), (py + 0.5) - (y + h));
      if (dist < 0.5) blend(buf, px, py, color, 0.5 - dist);
    }
  }
}

function strokeRoundedRect(buf, x, y, w, h, r, border, outerColor, fillColor) {
  fillRoundedRect(buf, x, y, w, h, r, outerColor);
  fillRoundedRect(buf, x + border, y + border, w - border * 2, h - border * 2, Math.max(1, r - border * 0.7), fillColor);
}

function fillCircle(buf, cx, cy, r, color) {
  const x0 = Math.max(0, Math.floor(cx - r) - 1);
  const y0 = Math.max(0, Math.floor(cy - r) - 1);
  const x1 = Math.min(W - 1, Math.ceil(cx + r) + 1);
  const y1 = Math.min(H - 1, Math.ceil(cy + r) + 1);
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy) - r;
      if (dist < 0.5) blend(buf, px, py, color, 0.5 - dist);
    }
  }
}

function drawRadialGlow(buf, cx, cy, radius, color, maxAlpha) {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const x1 = Math.min(W - 1, Math.ceil(cx + radius));
  const y1 = Math.min(H - 1, Math.ceil(cy + radius));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const d = Math.hypot(px - cx, py - cy) / radius;
      if (d < 1) {
        const falloff = (1 - d) * (1 - d) * maxAlpha;
        blend(buf, px, py, color, falloff);
      }
    }
  }
}

// Crisp 5x7 uppercase/symbol bitmap font rendered with smooth rounded blocks.
const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function drawText(buf, text, x, y, scale, color, letterGap = 1.6) {
  let cx = x;
  const upper = text.toUpperCase();
  for (const ch of upper) {
    const glyph = FONT[ch] ?? FONT[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === '1') {
          fillRoundedRect(buf, cx + col * scale, y + row * scale, scale * 1.06, scale * 1.06, scale * 0.14, color);
        }
      }
    }
    cx += (ch === ' ' ? 3.2 : 5 + letterGap) * scale;
  }
}

function parseHexColor(hex, fallback) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 0xff];
}

export function renderOgImagePng(instance = {}) {
  const accent = parseHexColor(instance?.accent, ACCENT);
  const accentGlow = [accent[0], accent[1], accent[2], 0xff];
  const buf = Buffer.alloc(W * H * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = BG[0]; buf[i + 1] = BG[1]; buf[i + 2] = BG[2]; buf[i + 3] = 255;
  }

  // Subtle ambient radial glows.
  drawRadialGlow(buf, 220, 140, 460, accentGlow, 0.13);
  drawRadialGlow(buf, 980, 480, 420, OK, 0.08);

  // Subtle outer frame.
  strokeRoundedRect(buf, 28, 28, W - 56, H - 56, 28, 2, LINE, [0x15, 0x1a, 0x20, 0xff]);

  // Top-left Lawh tablet mark.
  const mx = 74, my = 76, ms = 72;
  strokeRoundedRect(buf, mx, my, ms, ms, 16, 3, LINE, S1);
  fillRoundedRect(buf, mx + 12, my + 12, ms - 24, 11, 5, accent);
  fillRoundedRect(buf, mx + 12, my + 31, ms - 24, 6, 3, INK);
  fillRoundedRect(buf, mx + 12, my + 43, (ms - 24) * 0.72, 5, 2.5, MUTED);
  fillCircle(buf, mx + 16, my + 56, 3.5, accent);
  fillRoundedRect(buf, mx + 24, my + 53.5, (ms - 24) * 0.56, 5, 2.5, MUTED);

  // Brand name beside mark.
  drawText(buf, 'LAWH', mx + ms + 24, my + 17, 6.2, INK, 1.6);

  // Pill badge.
  strokeRoundedRect(buf, 74, 180, 466, 40, 20, 1.5, [0x6e, 0x5c, 0x35, 0xff], [0x22, 0x20, 0x1a, 0xff]);
  fillCircle(buf, 98, 200, 5.5, accent);
  drawText(buf, 'SELF-HOSTED ON CLOUDFLARE', 118, 191, 2.55, accent, 1.3);

  // Hero headline.
  drawText(buf, 'HOST YOUR OWN', 74, 250, 6.8, INK, 1.5);
  drawText(buf, 'PRIVATE AI', 74, 316, 6.8, accent, 1.5);
  drawText(buf, 'ARTIFACT VAULT', 74, 382, 6.8, INK, 1.5);

  // Subtitle / feature tags along the bottom-left.
  drawText(buf, 'SANDBOXED HTML  +  DECISIONS  +  PASSKEYS', 74, 474, 2.4, MUTED, 1.15);
  drawText(buf, 'CLAUDE  /  CODEX  /  GEMINI  /  OPEN SOURCE', 74, 514, 2.4, MUTED, 1.15);

  // Right-side visual mockup: sandboxed artifact + live decision card.
  const cx = 716, cy = 84, cw = 418, ch = 462;
  strokeRoundedRect(buf, cx, cy, cw, ch, 20, 2, LINE, S1);
  // Window chrome bar.
  fillRoundedRect(buf, cx + 2, cy + 2, cw - 4, 42, 18, S2);
  fillRoundedRect(buf, cx + 2, cy + 26, cw - 4, 18, 0, S2);
  fillCircle(buf, cx + 24, cy + 23, 5, LINE);
  fillCircle(buf, cx + 42, cy + 23, 5, LINE);
  fillCircle(buf, cx + 60, cy + 23, 5, LINE);
  fillRoundedRect(buf, cx + 84, cy + 13, 210, 20, 8, BG);
  fillRoundedRect(buf, cx + 312, cy + 13, 86, 20, 10, [0x6f, 0xcf, 0x97, 0x26]);
  fillCircle(buf, cx + 326, cy + 23, 4, OK);
  fillRoundedRect(buf, cx + 338, cy + 20, 48, 6, 3, OK);

  // Mock artifact chart panel inside top half.
  strokeRoundedRect(buf, cx + 22, cy + 64, cw - 44, 152, 14, 1.5, LINE, BG);
  fillRoundedRect(buf, cx + 40, cy + 84, 150, 12, 6, INK);
  fillRoundedRect(buf, cx + 40, cy + 106, 240, 7, 3.5, MUTED);
  // Three bar rows.
  fillRoundedRect(buf, cx + 40, cy + 132, 334, 14, 7, S2);
  fillRoundedRect(buf, cx + 40, cy + 132, 118, 14, 7, accent);
  fillRoundedRect(buf, cx + 40, cy + 158, 334, 14, 7, S2);
  fillRoundedRect(buf, cx + 40, cy + 158, 290, 14, 7, LINE);
  fillRoundedRect(buf, cx + 40, cy + 184, 334, 14, 7, S2);
  fillRoundedRect(buf, cx + 40, cy + 184, 196, 14, 7, LINE);

  // Mock decision card in bottom half.
  fillRoundedRect(buf, cx + 22, cy + 234, 232, 12, 6, INK);
  // Selected option (gold outline).
  strokeRoundedRect(buf, cx + 22, cy + 262, cw - 44, 58, 12, 2, accent, BG);
  fillCircle(buf, cx + 48, cy + 291, 9, accent);
  fillCircle(buf, cx + 48, cy + 291, 4, BG);
  fillRoundedRect(buf, cx + 70, cy + 278, 168, 10, 5, INK);
  fillRoundedRect(buf, cx + 70, cy + 296, 114, 7, 3.5, MUTED);
  fillRoundedRect(buf, cx + 308, cy + 279, 68, 22, 11, accent);
  // Second option.
  strokeRoundedRect(buf, cx + 22, cy + 332, cw - 44, 52, 12, 1.5, LINE, BG);
  fillCircle(buf, cx + 48, cy + 358, 8.5, LINE);
  fillCircle(buf, cx + 48, cy + 358, 6, BG);
  fillRoundedRect(buf, cx + 70, cy + 347, 144, 9, 4.5, INK);
  fillRoundedRect(buf, cx + 70, cy + 364, 190, 6.5, 3, MUTED);

  // Primary "Record decision" CTA button.
  fillRoundedRect(buf, cx + 22, cy + 398, cw - 44, 44, 12, accent);
  drawText(buf, 'RECORD DECISION', cx + 104, cy + 412, 2.35, [0x1b, 0x14, 0x06, 0xff], 1.2);

  return encodePng(W, H, buf);
}

export function writeOgImage(outPath, instance = {}) {
  writeFileSync(outPath, renderOgImagePng(instance));
}
