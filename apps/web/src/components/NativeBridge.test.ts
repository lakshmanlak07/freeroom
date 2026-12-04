import { describe, expect, it } from 'vitest';
import { appPathFromUrl } from './NativeBridge';

describe('links that open the app', () => {
  it.each([
    ['https://freeroom.app/i/abcdefghijklmnop1234', '/i/abcdefghijklmnop1234'],
    [
      'https://umass.freeroom.app/rooms/LGRT-0101?date=2026-12-04',
      '/rooms/LGRT-0101?date=2026-12-04',
    ],
    ['freeroom://app/me', '/me'],
  ])('%s → %s', (url, path) => expect(appPathFromUrl(url)).toBe(path));
  it.each(['https://evil.example/admin', 'javascript:alert(1)', 'not a url', 'https://x/i/short'])(
    'ignores %s',
    (url) => expect(appPathFromUrl(url)).toBeNull(),
  );
});
