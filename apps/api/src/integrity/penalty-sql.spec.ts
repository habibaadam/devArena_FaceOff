import { integrityPenaltySql, teamPenaltySql } from './penalty-sql';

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

describe('teamPenaltySql', () => {
  const fragment = teamPenaltySql('comp-1');

  it('reads the team stamped on the event, not who is on the team now', () => {
    expect(fragment.sql).toContain('ie."teamId" IS NOT NULL');
    expect(fragment.sql).not.toContain('team_members');
  });

  it('caps the whole team at ten percent of the round weight', () => {
    expect(fragment.sql).toContain('LEAST(SUM(');
    expect(fragment.values.filter((v) => v === 10).length).toBeGreaterThanOrEqual(2);
  });

  it('leaves waived events and individual rounds out', () => {
    expect(fragment.sql).toContain('"waivedAt" IS NULL');
    expect(fragment.sql).toContain(`<> 'INDIVIDUAL'::"ParticipationMode"`);
  });

  it('is named team_penalty with the columns the team query joins on', () => {
    expect(fragment.sql).toContain('team_penalty AS');
    expect(fragment.sql).toContain('team_id');
    expect(fragment.sql).toContain('round_id');
  });
});
