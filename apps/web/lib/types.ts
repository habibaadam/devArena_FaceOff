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

/// Mirrors the ChallengeType enum. There is no RoundType: a round is a
/// container with a lifecycle that holds challenges of any kind, and the two
/// were conflated for long enough that a round could only ever be one format.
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
  state: RoundState;
  orderIndex: number;
  /// How many challenges of each kind the round holds. Replaces the old
  /// `type`, which answered "what is in this round" only because a round could
  /// hold one kind. A client reads this to decide what to show and which
  /// progress endpoints apply.
  challengeCounts?: Record<ChallengeType, number>;
  startsAt: string | null;
  endsAt: string | null;
  /// What the organizer originally set as the round's length. **Decides no
  /// clock**: each part of the round is timed separately, by the three fields
  /// below. Kept as the record of what was set.
  durationSeconds?: number | null;
  /// How long each part of the round gets, in seconds. Null means that part is
  /// untimed — a setting, not an absence, so a round can hold untimed questions
  /// and a 45-minute coding problem. Nothing falls back to `durationSeconds`.
  mcqDurationSeconds?: number | null;
  codingDurationSeconds?: number | null;
  debuggingDurationSeconds?: number | null;
  /// Seconds allowed per question. Null means no per-question clock. A later
  /// answer is still accepted but earns at most `mcqLateCapPercent` of the points.
  mcqQuestionSeconds?: number | null;
  mcqLateCapPercent?: number;
  /// Percent of the round's score lost per strike for leaving the page. Null means
  /// leaving is not checked. The first `integrityFreeWarnings` times are free.
  integrityPenaltyPercent?: number | null;
  integrityFreeWarnings?: number;
  /// The organizer opens each part in turn, and only the open part can be
  /// started. Absent or false: any part can be started while the round is live.
  partsOrdered?: boolean;
  /// The parts that are open now, which the organizer opens and closes one at a
  /// time. Empty means none yet. Meaningful only when `partsOrdered` is true.
  openSegments?: ChallengeType[];
  /// How many members of a team may attempt each challenge of this kind. Null
  /// means uncapped. Counts people, not submissions — `attemptLimit` already
  /// bounds one person's retries. TEAM rounds only.
  mcqTeamAttempts?: number | null;
  codingTeamAttempts?: number | null;
  debuggingTeamAttempts?: number | null;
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
  /// What the organizer said the round would hold, per kind. Null means the
  /// kind is not part of the round.
  ///
  /// Distinct from `challengeCounts`, which is what the round actually holds.
  /// The plan exists because at the moment a round is created it holds nothing,
  /// and the organizer UI still has to know which kinds to offer. Nothing on
  /// the server checks one against the other.
  plannedMcqCount?: number | null;
  plannedCodingCount?: number | null;
  plannedDebuggingCount?: number | null;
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
  /// Cover art. Null until an organizer sets one, which is most of a
  /// competition's life, so every surface reading it needs a path without.
  coverUrl?: string | null;
  /// Whether the audience display at /competitions/<slug>/live is readable
  /// without an account.
  publicStandings?: boolean;
  /// Whether this is the competition the platform leads with. At most one is,
  /// and it is ordering only — it never makes a hidden competition visible.
  featured?: boolean;
  rounds: RoundSummary[];
  joined?: boolean;
}

export interface CompetitionListItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  state: CompetitionState;
  /// Whether this is the competition the platform leads with. The list arrives
  /// featured-first, so the dashboard can take the first row.
  featured?: boolean;
  // Returned by the API's participant list but previously absent here, so the
  // dashboard had no way to tell anyone when registration actually closes.
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  coverUrl?: string | null;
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
  /// Sent with a question on a round that has a per-question clock: when the
  /// server first served it, and the server's time when it replied.
  clock?: { openedAt: string; serverNow: string };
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
  /// Whether the team standings are this competition's headline, derived by the
  /// server from its rounds' participation modes. Carried on both payloads so
  /// the page can open the right board on first paint rather than flipping
  /// after a second request.
  teamBased: boolean;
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
  /// Which part of the round this clock belongs to.
  segment: ChallengeType;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
}

/// One part of a round, and this participant's clock for it.
export interface AttemptSegment {
  segment: ChallengeType;
  challengeCount: number;
  /// Null means this part is untimed, which is a setting rather than an
  /// absence: a round may hold untimed questions and a timed coding problem.
  durationSeconds: number | null;
  /// When they would run out if they started this part now. Null once started,
  /// or when the part is untimed.
  wouldExpireAt: string | null;
  /// Their clock for this part, if it has been started.
  attempt: RoundAttempt | null;
  /// Finished for them: the clock ran out, or they were marked done.
  closed: boolean;
}

/// Every part of the round, what each one gets, and where this participant is.
///
/// It used to describe one clock for the whole round, which is why 15 questions
/// and a bug hunt shared 30 minutes. Each part is timed on its own now, and
/// only one may run at a time — `runningSegment` is what blocks starting
/// another.
export interface AttemptPreview {
  segments: AttemptSegment[];
  /// The part whose clock is running, if any.
  runningSegment: ChallengeType | null;
  /// See RoundSummary. Carried here so the waiting screen can poll one cheap
  /// endpoint instead of the whole round.
  partsOrdered?: boolean;
  openSegments?: ChallengeType[];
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
  /// The competitions this team is taking part in, most relevant first (live,
  /// then open, then over). It replaced a single `competitionId`: a team
  /// belongs to the platform now and carries across competitions, so there is
  /// no one competition to name. Empty when no member has entered anything yet.
  competitions: { id: string; name: string; slug: string; state: CompetitionState }[];
  name: string;
  /// Present only when the viewer is a member — it is the join credential.
  code?: string;
  avatarUrl: string | null;
  captainId: string;
  createdAt: string;
  members: TeamMemberSummary[];
}

/// Who on a team carried what, for one competition.
///
/// Exists because individual excellence is deliberately NOT in the team score:
/// averaging or maxing over members taxes division of labour, since under
/// division every member's own total is necessarily low. So "is this team
/// carrying a passenger?" is answered by showing the split instead.
export interface TeamContribution {
  competition: { id: string; name: string; state: CompetitionState } | null;
  members: {
    userId: string;
    displayName: string | null;
    avatarUrl: string | null;
    /// Challenges where this member's result was the team's best.
    carried: number;
    /// Their share of the team's score. These plus `unattributedScore` sum to
    /// the team total.
    contributed: number;
    /// Everything they worked on, best or not.
    attempted: number;
  }[];
  /// Challenges carried by somebody who has since left the team.
  unattributed: number;
  /// And their score. Needed because their points are in the team's total and
  /// in none of the member rows, so a total built from the rows alone reads
  /// lower than the board.
  unattributedScore: number;
  /// Net organizer corrections for the team, in percentage points of the final
  /// score. In the standing but in no member's row.
  organizerAdjustment?: number;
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
  teamBased: boolean;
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
/// The caller's team, as `GET /teams/mine` returns it: a list of nought or one.
///
/// It used to carry the competition, because a person had one team per
/// competition and callers had to pick the right one out of the list. A person
/// now has one team across everything, so "do I have a team" is the length of
/// this list rather than a search through it for a matching competitionId —
/// which is what used to tell somebody in a team that they had none.
export interface MyTeam {
  id: string;
  name: string;
  avatarUrl: string | null;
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
