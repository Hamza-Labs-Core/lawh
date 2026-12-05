import { ApiError } from '../../shared/errors';

// Shapes of common credentials. Each must be recognizable within OVERLAP characters.
const SECRET = new RegExp([
  'whsec_[A-Za-z0-9_-]{32}',
  '(?:sk|rk)_live_[A-Za-z0-9]{20}',
  'lawh_key_[0-9A-HJKMNP-TV-Z]{26}_[A-Za-z0-9_-]{43}',
  '-----BEGIN [A-Z0-9 -]{0,30}PRIVATE KEY(?: BLOCK)?-----',
  '\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b',
  '\\bgh[pousr]_[A-Za-z0-9]{36}',
  '\\bgithub_pat_[A-Za-z0-9_]{60}',
  '\\bglpat-[A-Za-z0-9_-]{20}',
  '\\bxox[abeprs]-[A-Za-z0-9-]{20}',
  '\\bAIza[0-9A-Za-z_-]{35}',
  '\\bsk-ant-[A-Za-z0-9_-]{24}',
  '\\bsk-(?:svcacct|admin|proj)-[A-Za-z0-9_-]{20}',
  '\\bnpm_[A-Za-z0-9]{36}\\b',
  '\\bSG\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}',
].join('|'), 'g');
const OVERLAP = 256;

const DATABASE_URI = /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?):\/\/[^\s:@/]+:[^\s@/]+@/i;

export const hasSecret = (text: string): boolean => { SECRET.lastIndex = 0; return SECRET.test(text) || DATABASE_URI.test(text); };

/** Passes bytes through, and fails with the position of anything that looks like a key. Holds one chunk at a time. */
export function secretScanner(): TransformStream<Uint8Array, Uint8Array> {
  // One character for each byte, so positions are byte positions whatever the file is.
  const decoder = new TextDecoder('latin1');
  let tail = '', seen = 0;
  // URI credentials have no length limit. Keep only the scheme overlap and
  // the position and parse state of an unfinished authority across chunks.
  let uriStart = -1, authorityStart = 0, colon = -1, schemeTail = '';
  const scheme = /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?):\/\//gi;
  const scanUris = (chunk: string) => {
    const input = schemeTail + chunk, offset = seen - schemeTail.length;
    scheme.lastIndex = 0;
    let next = scheme.exec(input);
    for (let i = schemeTail.length; i < input.length; i++) {
      while (next && scheme.lastIndex <= i) next = scheme.exec(input);
      if (uriStart < 0) {
        if (!next) break;
        i = scheme.lastIndex - 1;
      }
      const ch = input[i]!, at = offset + i;
      if (next && scheme.lastIndex === i + 1) {
        uriStart = offset + next.index;
        authorityStart = at + 1;
        colon = -1;
        next = scheme.exec(input);
      } else if (uriStart >= 0) {
        if (ch === '@' && colon >= 0 && at > colon + 1) {
          throw new ApiError('secret_found', 'The file looks like it has a key or password in it.', { position: uriStart });
        }
        if (/[\s@/]/.test(ch) || (at === authorityStart && ch === ':')) uriStart = -1;
        else if (ch === ':' && colon < 0) colon = at;
      }
    }
    schemeTail = input.slice(-13);
  };
  let held: Uint8Array | null = null;
  // Whether a word ends or begins is known only with the characters on both sides. So a match at the end of what has
  // come waits for the next chunk, and one at the very start of a later window is left out: it was already looked at,
  // with the character before it. Every pattern is shorter than the tail.
  const scan = (window: string, final: boolean) => {
    const base = seen - tail.length;
    SECRET.lastIndex = base > 0 ? 1 : 0;
    const match = SECRET.exec(window);
    if (!match || (!final && match.index + match[0].length === window.length)) return;
    throw new ApiError('secret_found', 'The file looks like it has a key or password in it.', { position: base + match.index });
  };
  return new TransformStream({
    transform(chunk, controller) {
      if (chunk.byteLength === 0) return;
      const decoded = decoder.decode(chunk);
      scanUris(decoded);
      const window = tail + decoded;
      scan(window, false);
      seen += chunk.byteLength;
      tail = window.slice(-OVERLAP);
      // The last byte waits for the last check, so no reader ever gets the whole of a file that is refused.
      if (held) controller.enqueue(held);
      if (chunk.byteLength > 1) controller.enqueue(chunk.subarray(0, -1));
      held = chunk.slice(-1);
    },
    flush(controller) {
      scan(tail, true);
      if (held) controller.enqueue(held);
    },
  });
}
