const { tokenSortKey } = require('../../src/common/normalize/name');
const { ParticipantResolver } = require('../../src/modules/pipeline/participant-resolver');

const contender = (contenderId, first, last) => ({
  contenderId,
  normalizedName: tokenSortKey(`${first} ${last}`),
});

const contenders = [
  contender('c-105', 'Sean', "O'Brien"),
  contender('c-111', 'Pedro', 'Gomez Ruiz'),
  contender('c-112', 'Pedro', 'Gomez Santos'),
  contender('c-130', 'Dup', 'Person'),
  contender('c-131', 'Person', 'Dup'),
];

describe('ParticipantResolver', () => {
  const resolver = new ParticipantResolver();

  it('resolves an exact normalized match with score 100', () => {
    const { resolvedByKey, candidates } = resolver.resolve(['Sean OBrien'], contenders, new Map());
    expect(resolvedByKey.get(tokenSortKey('Sean OBrien'))).toBe('c-105');
    expect(candidates.size).toBe(0);
  });

  it('sends an ambiguous prefix (Pedro Gomez) to manual matching with a suggestion', () => {
    const { resolvedByKey, candidates } = resolver.resolve(['Pedro Gomez'], contenders, new Map());
    expect(resolvedByKey.size).toBe(0);
    const candidate = candidates.get(tokenSortKey('Pedro Gomez'));
    expect(candidate.rawName).toBe('Pedro Gomez');
    expect(['c-111', 'c-112']).toContain(candidate.suggestedContenderId);
    expect(candidate.suggestedScore).toBeLessThan(90);
  });

  it('does not resolve when two contenders share the same normalized name (gap rule)', () => {
    const { resolvedByKey, candidates } = resolver.resolve(['Dup Person'], contenders, new Map());
    expect(resolvedByKey.size).toBe(0);
    expect(candidates.get(tokenSortKey('Dup Person')).suggestedScore).toBe(100);
  });

  it('creates a low-score suggestion for an unknown name', () => {
    const { candidates } = resolver.resolve(['John Doe'], contenders, new Map());
    const candidate = candidates.get('doe john');
    expect(candidate.suggestedContenderId).not.toBeNull();
    expect(candidate.suggestedScore).toBeLessThan(50);
  });

  it('prefers a resolved manual mapping over fuzzy scoring', () => {
    const mappings = new Map([[tokenSortKey('Pedro Gomez'), 'c-111']]);
    const { resolvedByKey, candidates } = resolver.resolve(['Pedro Gomez'], contenders, mappings);
    expect(resolvedByKey.get(tokenSortKey('Pedro Gomez'))).toBe('c-111');
    expect(candidates.size).toBe(0);
  });

  it('creates one candidate per distinct normalized name', () => {
    const { candidates } = resolver.resolve(
      ['Pedro Gomez', 'pedro  gomez', 'Gomez, Pedro'],
      contenders,
      new Map(),
    );
    expect(candidates.size).toBe(1);
  });

  it('has no suggestion when there are no contenders', () => {
    const { candidates } = resolver.resolve(['Someone'], [], new Map());
    expect(candidates.get('someone')).toMatchObject({
      suggestedContenderId: null,
      suggestedScore: null,
    });
  });
});
