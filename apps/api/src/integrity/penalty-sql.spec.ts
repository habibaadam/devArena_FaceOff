import { integrityPenaltySql } from './penalty-sql';

describe('integrityPenaltySql', () => {
  const fragment = integrityPenaltySql('comp-1');

  it('is scoped to the competition and to rounds that check for it', () => {
    expect(fragment.sql).toContain('FROM integrity_events');
    expect(fragment.sql).toContain('"integrityPenaltyPercent" IS NOT NULL');
    expect(fragment.values).toContain('comp-1');
  });

  it('leaves waived events out', () => {
    expect(fragment.sql).toContain('"waivedAt" IS NULL');
  });

  it('applies the free warnings, the percent and the cap, in the round weight', () => {
    expect(fragment.sql).toContain('"integrityFreeWarnings"');
    expect(fragment.sql).toContain('"integrityPenaltyPercent"');
    expect(fragment.sql).toContain('LEAST(');
    expect(fragment.sql).toContain('r.weight');
    expect(fragment.values).toContain(10);
  });

  it('names its columns the way the standings queries read them', () => {
    expect(fragment.sql).toContain('user_id');
    expect(fragment.sql).toContain('round_id');
    expect(fragment.sql).toContain('penalty');
  });
});
