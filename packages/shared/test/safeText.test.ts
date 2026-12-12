import { describe, expect, it } from 'vitest';
import { CreateClaimRequestSchema } from '../src';

const msg = (message: string) =>
  CreateClaimRequestSchema.safeParse({ partySize: 2, message }).success;

describe('SafeText', () => {
  it('keeps plain line breaks but refuses control, line-separator and bidi-override characters', () => {
    expect(msg('Can we share?\nWe are 2 people.')).toBe(true);
    expect(msg('ok \u202Eevil')).toBe(false); // right-to-left override: reverses what is shown
    expect(msg('fake\u2028line')).toBe(false);
    expect(msg('bell\u0007')).toBe(false);
    expect(msg('<b>hi</b>')).toBe(false);
  });
});
