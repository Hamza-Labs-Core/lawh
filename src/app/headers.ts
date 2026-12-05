import type { AppEnv } from '../shared/env';
import { origins } from '../shared/origin';
import { publicRobotsTag } from './publicSite';

/** Security model, section 4. */
export const appHeaders = (env: AppEnv, response?: Response): Record<string, string> => ({
  'Content-Security-Policy': [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "connect-src 'self'",
    `frame-src ${origins(env).content}`, "manifest-src 'self'", "worker-src 'self'", "font-src 'self'", "base-uri 'none'",
    "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'X-Robots-Tag': publicRobotsTag(response) ?? 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  ...(origins(env).app.startsWith('https:') && { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }),
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': [
    'accelerometer=()', 'autoplay=()', 'camera=()', 'display-capture=()', 'encrypted-media=()', 'fullscreen=(self)',
    'geolocation=()', 'gyroscope=()', 'magnetometer=()', 'microphone=()', 'midi=()', 'payment=()',
    'picture-in-picture=()', 'screen-wake-lock=()', 'usb=()', 'xr-spatial-tracking=()',
    'publickey-credentials-create=(self)', 'publickey-credentials-get=(self)',
  ].join(', '),
});
