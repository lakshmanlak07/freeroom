import { describe, expect, it } from 'vitest';
import { matchCampuses, toDomain } from './CampusPage';

describe('campus picker privacy: only a domain ever leaves the device', () => {
  it.each([
    ['owl@UMass.edu', 'umass.edu'],
    ['  umass.edu ', 'umass.edu'],
    ['cs.umass.edu', 'cs.umass.edu'],
  ])('%s → %s', (input, out) => expect(toDomain(input)).toBe(out));
  it.each(['UMass Amherst', 'smith', 'owl@', '@'])('%s is a name, not a domain', (input) =>
    expect(toDomain(input)).toBeNull(),
  );
});

describe('campus name search', () => {
  const campuses = [
    {
      tenant: 'umass',
      name: 'University of Massachusetts Amherst',
      shortName: 'UMass',
      status: 'LIVE' as const,
    },
    { tenant: 'smith', name: 'Smith College', shortName: 'Smith', status: 'PREVIEW' as const },
  ];
  it('matches name or short name, case-insensitively', () => {
    expect(matchCampuses(campuses, 'umass').map((c) => c.tenant)).toEqual(['umass']);
    expect(matchCampuses(campuses, 'college').map((c) => c.tenant)).toEqual(['smith']);
  });
  it('empty text lists every campus', () => expect(matchCampuses(campuses, '')).toHaveLength(2));
});
