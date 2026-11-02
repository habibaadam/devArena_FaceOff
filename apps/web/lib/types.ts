// Imported rather than redeclared: a second copy of the difficulty list is how
// EXPERT came to exist in the database and nowhere else.
import type { Difficulty } from './taxonomy';

export type Role = 'PARTICIPANT' | 'ORGANIZER' | 'SUPER_ADMIN';
export type RoundState =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'LIVE'
  | 'PAUSED'
  | 'COMPLETED'
  | 'FINALIZED'
  | 'ARCHIVED';
export type CompetitionState = 'DRAFT' | 'REGISTRATION' | 'LIVE' | 'COMPLETED' | 'ARCHIVED';
export type RoundType = 'MCQ' | 'CODING' | 'DEBUGGING';

/// Mirrors the ChallengeType enum. Deliberately a separate type from RoundType
/// even though the members currently match: a round is a container with a
/// lifecycle, a challenge is the thing inside it, and conflating them is what
/// let a debugging round list coding problems.
export type ChallengeType = 'MCQ' | 'CODING' | 'DEBUGGING';
export type Language =
  | 'PYTHON'
  | 'JAVASCRIPT'
  | 'TYPESCRIPT'
  | 'JAVA'
  | 'CPP'
  | 'C'
  | 'GO'
  | 'CSHARP';
export type SubmissionStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'SYSTEM_ERROR';

export interface CurrentUser {
  id: string;
  email: string;
  role: Role;
  emailVerified: boolean;
}

export interface Profile {
  id: string;
  email: string;
  role: Role;
  emailVerified: boolean;
  createdAt: string;
  profile: {
    displayName: string;
    bio: string | null;
    country: string | null;
    githubUrl: string | null;
    avatarUrl: string | null;
  } | null;
}

export interface RoundSummary {
  id: string;
  name: string;
  description: string | null;
  type: RoundType;
  state: RoundState;
  orderIndex: number;
  startsAt: string | null;
  endsAt: string | null;
  /// How long the round runs once started. `endsAt` is derived from it at the
  /// moment the round goes live, so before that this is the only thing that
  /// says how long participants will get. Null means untimed.
  durationSeconds?: number | null;
  /// Advisory tier. Prefills a suggested duration in the organizer form and is
  /// not enforced anywhere.
  difficulty?: Difficulty | null;
  allowedLanguages: Language[];
  revealMode?: RevealMode;
  participationMode?: ParticipationMode;
  weight?: string | number;
  /// Null means unlimited. Graded submissions per challenge, not per round.
  attemptLimit?: number | null;
  /// Points deducted per wrong MCQ answer. Decimal, so it arrives as a string.
  negativeMarking?: string | number | null;
  _count: { challenges: number };
}

export interface Competition {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  state: CompetitionState;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  maxTeamSize?: number | null;
  /// Cover art. Null until an organizer sets one, which is most of a
  /// competition's life, so every surface reading it needs a path without.
  coverUrl?: string | null;
  /// Whether the audience display at /competitions/<slug>/live is readable
  /// without an account.
  publicStandings?: boolean;
  rounds: RoundSummary[];
  joined?: boolean;
}

export interface CompetitionListItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  state: CompetitionState;
  // Returned by the API's participant list but previously absent here, so the
  // dashboard had no way to tell anyone when registration actually closes.
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  coverUrl?: string | null;
  maxTeamSize?: number | null;
  _count?: { participants: number };
}

export interface McqOption {
  id: string;
  label: string;
  text: string;
}

export interface TestCase {
  id: string;
  stdin: string;
  expectedOutput: string;
}

export interface DebuggingChallenge {
  id: string;
  bugReport: string;
  failingTestOutput: string;
  brokenCode: Partial<Record<Language, string>>;
  contextFiles: Record<string, string> | null;
  testCases: TestCase[];
}

export interface Challenge {
  id: string;
  type: 'MCQ' | 'CODING' | 'DEBUGGING';
  title: string;
  category: string;
  difficulty: string;
  points: number;
  version: number;
  mcqQuestion: {
    id: string;
    prompt: string;
    codeSnippet: string | null;
    options: McqOption[];
  } | null;
  codingChallenge: {
    id: string;
    statement: string;
    constraints: string | null;
    inputFormat: string | null;
    outputFormat: string | null;
    /// Keyed by Language, e.g. { PYTHON: "...", JAVA: "..." }.
    starterCode: Partial<Record<Language, string>> | null;
    testCases: TestCase[];
  } | null;
  debuggingChallenge: DebuggingChallenge | null;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  displayName: string;
  country: string | null;
  finalScore: number;
  completedChallenges: number;
  totalTimeMs: number;
  lastScoredAt: string | null;
}

export interface Leaderboard {
  competition: { id: string; name: string; state: CompetitionState };
  rows: LeaderboardRow[];
  generatedAt: string;
}

/// One of a participant's own code submissions, as `listMine` selects it.
export interface CodeSubmissionSummary {
  id: string;
  challengeId: string;
  language: Language;
  status: SubmissionStatus;
  passedTests: number | null;
  totalTests: number | null;
  rawScore: string | number | null;
  submittedAt: string;
  gradedAt: string | null;
}

/// One participant's run at one timed round. The only clock that matters.
export interface RoundAttempt {
  id: string;
  roundId: string;
  userId: string;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
}

/// What starting would cost, asked before committing to it.
export interface AttemptPreview {
  /// Null on an untimed round, where there is nothing to start.
  durationSeconds: number | null;
  /// When they would run out if they started now — already capped by the
  /// round's own close time. Null once they have started, or if untimed.
  wouldExpireAt: string | null;
  /// Their attempt, if the clock is already running.
  attempt: RoundAttempt | null;
  serverNow: string;
}

export interface McqProgress {
  answered: { challengeId: string; questionId: string; answeredAt: string }[];
  answeredCount: number;
  totalQuestions: number;
}

export interface RunResult {
  testCaseId: string;
  passed: boolean;
  outcome: string;
  message: string;
  stdin: string;
  expectedOutput: string;
  actualOutput: string | null;
  stderr: string | null;
  compileOutput: string | null;
  timeMs: number | null;
}

export interface SubmissionDetail {
  id: string;
  status: SubmissionStatus;
  language: Language;
  passedTests: number | null;
  totalTests: number | null;
  rawScore: string | null;
  compileOutput: string | null;
  errorMessage: string | null;
  executionMs: number | null;
  submittedAt: string;
  gradedAt: string | null;
  challenge: { id: string; title: string; points: number };
  results: {
    testCaseId: string;
    hidden: boolean;
    passed: boolean;
    outcome: string;
    message: string;
    timeMs: number | null;
    actualOutput: string | null;
    stderr: string | null;
  }[];
}

export type RevealMode = 'IMMEDIATE' | 'ON_ROUND_END' | 'NEVER';

/// Discriminated on `revealed`: under ON_ROUND_END and NEVER the correctness keys
/// are absent from the payload entirely, not merely null.
export type McqSubmitResponse =
  | { recorded: true; answeredAt: string; revealed: false }
  | {
      recorded: true;
      answeredAt: string;
      revealed: true;
      isCorrect: boolean;
      correctOptionId: string;
      explanation: string | null;
      pointsAwarded: number;
    };

export type ParticipationMode = 'INDIVIDUAL' | 'TEAM' | 'HYBRID';

export interface TeamMemberSummary {
  userId: string;
  joinedAt: string;
  user: {
    id: string;
    profile: { displayName: string; country: string | null; avatarUrl: string | null } | null;
  };
}

export interface Team {
  id: string;
  competitionId: string;
  name: string;
  /// Present only when the viewer is a member — it is the join credential.
  code?: string;
  avatarUrl: string | null;
  captainId: string;
  createdAt: string;
  members: TeamMemberSummary[];
}

export interface TeamLeaderboardRow {
  rank: number;
  teamId: string;
  name: string;
  memberCount: number;
  finalScore: number;
  completedChallenges: number;
  totalTimeMs: number;
  lastScoredAt: string | null;
}

export interface TeamLeaderboard {
  competition: { id: string; name: string; state: CompetitionState };
  rows: TeamLeaderboardRow[];
  generatedAt: string;
}

/// Shape of GET /admin/overview.
///
/// Shared because both the console strip and the console landing page read it
/// from one polled query — two local copies of this interface would drift the
/// first time a counter is added.
export interface Overview {
  competitions: number;
  participants: number;
  submissions: number;
  pendingSubmissions: number;
  failedSubmissions: number;
  liveRounds: number;
}

/// Mirrors NotificationType in the Prisma schema.
///
/// The last three are declared but not emitted yet — the team join-request
/// flow lands next. They are here so the union does not have to change again.
export type NotificationType =
  | 'ANNOUNCEMENT'
  /// Sent to every account, not to a competition's participants — when it
  /// fires there are none, which is the point of it.
  | 'COMPETITION_OPEN'
  | 'TEAM_JOINED'
  | 'ROUND_STARTED'
  | 'ROUND_ENDED'
  | 'GRADING_ALERT'
  | 'TEAM_JOIN_REQUEST'
  | 'TEAM_REQUEST_APPROVED'
  | 'TEAM_REQUEST_DECLINED';

/// Named `AppNotification` rather than `Notification`: the latter is a DOM
/// global, and shadowing it would make every `Notification` in a component file
/// ambiguous to a reader even where TypeScript resolves it correctly.
export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /// App-relative, or null for a row that is not clickable. Still passed
  /// through `safeNotificationLink` before it is followed.
  linkUrl: string | null;
  metadata: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

/// Shape of GET /notifications.
export interface NotificationPage {
  items: AppNotification[];
  unreadCount: number;
  /// Pass back as `?before=` for the next page. Null means this was the last.
  nextCursor: string | null;
}

/// A team as it appears in a competition's team list.
export interface TeamListItem {
  id: string;
  name: string;
  avatarUrl: string | null;
  captainId: string;
  captainName: string | null;
  /// Whether the viewer has already asked to join this one.
  pendingRequest: boolean;
  _count: { members: number };
}

export interface TeamJoinRequest {
  id: string;
  createdAt: string;
  message: string | null;
  user: {
    id: string;
    profile: { displayName: string; avatarUrl: string | null; country: string | null } | null;
  };
}

/// A team the viewer belongs to, as returned by GET /teams/mine.
export interface MyTeam {
  id: string;
  name: string;
  avatarUrl: string | null;
  competitionId: string;
  competitionName: string;
  competitionState: CompetitionState;
}

export type UserStats = {
  competitionsEntered: number;
  challengesSolved: number;
  roundsCompleted: number;
  bestPlacing: {
    rank: number;
    outOf: number;
    competitionName: string;
  } | null;
};

/// One side of a fixture. Score and solved are derived at read time from the
/// same score events the leaderboard sums, never stored on the matchup.
export interface MatchupSide {
  teamId: string;
  name: string;
  avatarUrl: string | null;
  members: number;
  score: number;
  solved: number;
}

export interface Matchup {
  id: string;
  roundId: string | null;
  orderIndex: number;
  a: MatchupSide;
  b: MatchupSide;
}

/// The organizer round preview payload.
///
/// `challenges` carries exactly what a participant would receive, so the preview
/// renders the same components with the same data. `answerKey` is the one
/// addition, and it is a sibling on purpose: MCQ verdicts need the correct
/// option, which the participant payload omits, and merging it into a challenge
/// would mean the participant components were rendering something a participant
/// never gets.
export interface RoundPreview extends RoundSummary {
  competitionId: string;
  challenges: Challenge[];
  answerKey: Record<string, { correctOptionId: string; explanation: string | null }>;
  serverNow: string;
}

/// Result of a preview Run: the visible cases, with their inputs, exactly as
/// `/submissions/code/run` returns them.
export type PreviewRunResponse =
  | { available: true; results: RunResult[] }
  | { available: false; reason: string };

/// Result of a preview Submit: every case graded, with hidden ones reported as
/// verdicts only. No submission row exists, so there is no id to poll.
export type PreviewSubmitResponse =
  | {
      available: true;
      passedTests: number;
      totalTests: number;
      rawScore: number;
      maxScore: number;
      executionMs: number | null;
      compileOutput: string | null;
      results: { testCaseId: string; hidden: boolean; passed: boolean; message: string }[];
    }
  | { available: false; reason: string };
