import { Prisma } from '@prisma/client';
import { MAX_PENALTY_PERCENT } from './integrity';

/// One CTE for the standings queries: what each person's counted strikes cost
/// in each round, in the weighted units a round's score is stored in.
///
/// It is the SQL form of `weightedPenalty` in integrity.ts and the two must
/// change together. A round that does not check for strikes, and a person with
/// none, produce no row, so the queries that join this subtract nothing and
/// every round before Round 2 scores exactly as it did.
export function integrityPenaltySql(competitionId: string): Prisma.Sql {
  return Prisma.sql`
      integrity_penalty AS (
        SELECT
          ie."userId"  AS user_id,
          ie."roundId" AS round_id,
          LEAST(
            GREATEST(COUNT(*) - r."integrityFreeWarnings", 0) * r."integrityPenaltyPercent",
            ${MAX_PENALTY_PERCENT}::int
          )::numeric / 100 * r.weight AS penalty
        FROM integrity_events ie
        JOIN rounds r ON r.id = ie."roundId"
        WHERE ie."competitionId" = ${competitionId}::uuid
          AND ie."waivedAt" IS NULL
          AND r."integrityPenaltyPercent" IS NOT NULL
        GROUP BY ie."userId", ie."roundId", r."integrityFreeWarnings",
                 r."integrityPenaltyPercent", r.weight
      )`;
}

/// What each team lost to strikes in each round, for rounds that score teams.
///
/// Reads the team stamped on the event when it was recorded, as score events
/// carry theirs, so a published team score cannot move because a penalised
/// member later left the team. Each member's loss is capped, and so is the
/// team's total, at the same share of the round's weight (`teamPenalty` in
/// integrity.ts): a bigger team is never charged more for the same round.
export function teamPenaltySql(competitionId: string): Prisma.Sql {
  return Prisma.sql`
      team_penalty AS (
        SELECT
          x.team_id,
          x.round_id,
          LEAST(SUM(x.penalty), ${MAX_PENALTY_PERCENT}::int / 100.0 * r.weight) AS penalty
        FROM (
          SELECT
            ie."teamId"  AS team_id,
            ie."userId"  AS user_id,
            ie."roundId" AS round_id,
            LEAST(
              GREATEST(COUNT(*) - r."integrityFreeWarnings", 0) * r."integrityPenaltyPercent",
              ${MAX_PENALTY_PERCENT}::int
            )::numeric / 100 * r.weight AS penalty
          FROM integrity_events ie
          JOIN rounds r ON r.id = ie."roundId"
          WHERE ie."competitionId" = ${competitionId}::uuid
            AND ie."waivedAt" IS NULL
            AND ie."teamId" IS NOT NULL
            AND r."integrityPenaltyPercent" IS NOT NULL
            AND r."participationMode" <> 'INDIVIDUAL'::"ParticipationMode"
          GROUP BY ie."teamId", ie."userId", ie."roundId", r."integrityFreeWarnings",
                   r."integrityPenaltyPercent", r.weight
        ) x
        JOIN rounds r ON r.id = x.round_id
        GROUP BY x.team_id, x.round_id, r.weight
      )`;
}
