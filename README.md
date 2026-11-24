# devArena Face-Off

A platform for running live software engineering competitions. Participants answer multiple choice questions, write code that the server compiles and runs against hidden tests, and fix broken programs, while a leaderboard and a big-screen audience view follow the results in real time.

Live at [faceoff.akwannya-hub.org](https://faceoff.akwannya-hub.org). Built for the Software Engineering Face-Off, where teams of software engineers(beginners, intermediate, senior-level) strengthen their fundamental knowlegde in a gamified way.

[![Screenshot-2026-11-24-at-16-30-59.png](https://i.postimg.cc/vmHqYp81/Screenshot-2026-11-24-at-16-30-59.png)](https://postimg.cc/sMq9KHhy)


## Architecture

```mermaid
flowchart TB
    subgraph client["Browser"]
        UI["Next.js app"]
    end

    subgraph vercel["Vercel"]
        WEB["Web app"]
    end

    subgraph ec2["AWS EC2 instance"]
        CADDY["Caddy reverse proxy, HTTPS"]
        API["NestJS API"]
        WORKER["Execution worker"]
        REDIS["Redis, job queue"]
        JUDGE0["Judge0 sandbox"]
    end

    subgraph rds["AWS RDS, private subnet"]
        PG[("PostgreSQL")]
    end

    UI -->|"pages"| WEB
    UI -->|"API calls, cookies"| CADDY
    CADDY --> API
    API -->|"reads and writes"| PG
    API -->|"grading jobs"| REDIS
    REDIS --> WORKER
    WORKER -->|"run this code"| JUDGE0
    WORKER -->|"results"| PG
```

**Components Explained**

| Component | Runs on | Responsibility |
| --- | --- | --- |
| Next.js web app | Vercel | The interface. It renders pages and calls the API. Every rule that matters is enforced by the API, not here |
| Caddy | EC2 | Terminates HTTPS and forwards requests to the API |
| NestJS API | EC2 | All the rules: sign in, round state and clocks, attempt limits, scoring, standings, and the data behind the audience screen |
| Redis | EC2 | A job queue (BullMQ) used only for grading code |
| Execution worker | Inside the API process | Takes grading jobs off the queue, runs them through Judge0, and saves the results |
| Judge0 | EC2 | The sandbox that compiles and runs submitted code with CPU, time, memory and process limits and no network |
| PostgreSQL | RDS | All persistent data: accounts, competitions, submissions, score events |

**Reading the arrows**

- **Pages.** The browser downloads the interface from Vercel. The web app and the API are separate deployments and can be released independently.
- **API calls.** After the page loads, the browser calls the API directly over HTTPS, through Caddy, with its session cookies. The audience screen's live stream uses this same path.
- **Ordinary requests.** Answering a question, loading a leaderboard or creating a team is a single trip: the API checks the rules, reads or writes PostgreSQL, and responds.
- **Code submissions.** These take the longer path through the queue. The API queues a job, the worker picks it up and asks Judge0 to run the code, and the results are written to PostgreSQL. The browser polls for the outcome. The step-by-step sequence is in [Code submission flow](#code-submission-flow).

**Boundaries.** Only the API can reach Judge0, because it is the component that runs untrusted code. PostgreSQL accepts connections only from the application server's security group and is not reachable from the internet. The instance and the database are in the same availability zone, which keeps each database round trip well under a millisecond.


## Features

**Challenges**
- Three formats that can be mixed in one round: multiple choice questions, coding problems, and bug hunts (fix a program that gives wrong answers, given a bug report and the failing output).
- Eight languages offered (Python, JavaScript, TypeScript, Java, C++, C, Go, C#), chosen per round.
- Question bank with bulk import for all three formats.

**Running a competition**
- Competitions and rounds with a state machine (draft, scheduled, live, paused, completed, finalized, archived).
- A clock for each part of a round, started by the participant, with an optional per-question timer for questions.
- Individual, team or hybrid scoring, weighted rounds, attempt limits, negative marking and result reveal modes.
- Organizers can open the parts of a round one at a time, preview a round without writing any data, pair teams for head-to-head matchups, and record score adjustments with a reason.
- Teams with join codes and join requests. Teams belong to the platform and carry across competitions.

**Audience screen**
- A public full-screen page that rotates through scenes: an arena with a live event feed, the problem currently open with a progress lane for each team, standings, duels and spotlights.
- Fed by a server-sent event stream with a polling fallback. It shows counts only, never source code, names or hidden tests.

**Integrity and administration**
- Leaving the competition page is recorded as a strike, with free warnings, a capped penalty, and a waive option for organizers.
- Audit log, announcements, in-app notifications, user management and a system health page.


## Tech stack

**Frontend**

![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![TanStack Query](https://img.shields.io/badge/TanStack%20Query-FF4154?style=for-the-badge&logo=reactquery&logoColor=white)
![Framer Motion](https://img.shields.io/badge/Framer%20Motion-0055FF?style=for-the-badge&logo=framer&logoColor=white)
![CodeMirror](https://img.shields.io/badge/CodeMirror-D30707?style=for-the-badge&logo=codemirror&logoColor=white)

**Backend**

![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=for-the-badge&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-FF4438?style=for-the-badge&logo=redis&logoColor=white)
![BullMQ](https://img.shields.io/badge/BullMQ-D6254D?style=for-the-badge)
![Judge0](https://img.shields.io/badge/Judge0-1F2937?style=for-the-badge)
![JWT](https://img.shields.io/badge/JWT-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)
![Google OAuth](https://img.shields.io/badge/Google%20OAuth-4285F4?style=for-the-badge&logo=google&logoColor=white)
![Resend](https://img.shields.io/badge/Resend-000000?style=for-the-badge&logo=resend&logoColor=white)

**Cloud and delivery**

![AWS EC2](https://img.shields.io/badge/AWS%20EC2-232F3E?style=for-the-badge)
![AWS ECR](https://img.shields.io/badge/AWS%20ECR-232F3E?style=for-the-badge)
![AWS RDS](https://img.shields.io/badge/AWS%20RDS-232F3E?style=for-the-badge)
![AWS IAM OIDC](https://img.shields.io/badge/AWS%20IAM%20OIDC-232F3E?style=for-the-badge)
![AWS Systems Manager](https://img.shields.io/badge/AWS%20Systems%20Manager-232F3E?style=for-the-badge)
![AWS S3 and DynamoDB](https://img.shields.io/badge/AWS%20S3%20and%20DynamoDB-232F3E?style=for-the-badge)
![Terraform](https://img.shields.io/badge/Terraform-844FBA?style=for-the-badge&logo=terraform&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)
![Caddy](https://img.shields.io/badge/Caddy-1F88C0?style=for-the-badge&logo=caddy&logoColor=white)

**Tooling**

![pnpm](https://img.shields.io/badge/pnpm-F69220?style=for-the-badge&logo=pnpm&logoColor=white)
![Jest](https://img.shields.io/badge/Jest-C21325?style=for-the-badge&logo=jest&logoColor=white)
![ESLint](https://img.shields.io/badge/ESLint-4B32C3?style=for-the-badge&logo=eslint&logoColor=white)
![k6](https://img.shields.io/badge/k6-7D64FF?style=for-the-badge&logo=k6&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, CodeMirror 6, Framer Motion |
| Backend | NestJS 11, TypeScript, Prisma 6, PostgreSQL, BullMQ on Redis |
| Code execution | Judge0 CE |
| Auth and mail | Passport and JWT, Google OAuth 2.0, bcrypt, Resend |
| Hosting | Vercel (web), AWS (API, database, registry) |
| Delivery | GitHub Actions, Terraform, Docker |
| Tooling | pnpm workspaces, Jest, ESLint |


### Code submission flow

Submitting does not wait for grading. The API stores the submission, queues a job and answers immediately, and the browser polls for the result. A slow or looping program therefore cannot hold a request open.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as API
    participant DB as PostgreSQL
    participant Q as Redis queue
    participant W as Worker
    participant J as Judge0

    B->>A: POST /submissions/code
    A->>A: Check sign in, round state, clock, attempts left
    A->>DB: Save submission as QUEUED
    A->>Q: Add grading job, id is the submission id
    A-->>B: Submission id

    loop until finished
        B->>A: GET /submissions/:id
        A-->>B: Current status
    end

    Q->>W: Deliver job
    W->>J: Run against every test case
    J-->>W: Per-test results
    W->>DB: Save results, status and score in one transaction
    A-->>B: Completed, with score
```

- The job id is the submission id, so a duplicate submission cannot produce two grading runs.
- A failed job retries three times with backoff. After that the submission is marked as a system error, which is distinct from a wrong answer and does not use an attempt.
- Results and status are written in one transaction.
- Judge0 enforces limits on CPU time, wall time, memory, processes and file size, with no network access.

### Scoring model

- A round contributes its points earned divided by its points available, multiplied by its weight. Weights sum to at most 100%.
- A team scores its best result on each challenge across its members, so work can be divided without penalty.
- Negative marking never takes a round below zero.
- Integrity penalties are a percentage of the round's share per strike after the free warnings, capped at 10%.
- Organizer adjustments are separate records in percentage points (-25 to +25) with a reason. Deleting one restores the standing exactly.
- Standings are computed in SQL when read, so a correction appears on every screen at once.

The data model is in [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma).

## Getting started

Requirements: Node 20.11 or newer, pnpm, Docker.

```bash
pnpm install
pnpm infra:up                              # PostgreSQL on :5433, Redis on :6380
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm --filter api exec prisma generate
pnpm db:migrate && pnpm db:seed
pnpm dev                                   # web on :3000, API on :4000
```

Judge0 does not run in the local Compose file. Without it, code submissions stay queued and end as system errors. Everything else works locally. To run code, point `JUDGE0_URL` at a Judge0 instance (see [ONBOARDING.md](ONBOARDING.md)).

### Configuration

API (`apps/api/.env`):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | PostgreSQL connection. `DIRECT_URL` is used by migrations and must bypass any pooler |
| `REDIS_URL` | Queue for grading jobs |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Token signing keys. Generate with `openssl rand -base64 48` |
| `WEB_URL`, `CORS_ORIGINS` | Allowed web origins |
| `COOKIE_DOMAIN`, `COOKIE_SECURE` | Cookie scope. Leave the domain unset locally |
| `JUDGE0_URL`, `JUDGE0_TOKEN` | Code execution backend |
| `MAIL_DRIVER`, `RESEND_API_KEY`, `RESEND_FROM_ADDRESS` | `console` prints emails locally, `resend` sends them |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Optional Google sign in. Set all three or none |

Web (`apps/web/.env.local`): `NEXT_PUBLIC_API_URL` is the API origin, with no trailing slash. `NEXT_PUBLIC_GOOGLE_SIGN_IN` is a hint that renders the Google button early.

The API validates its environment at boot and refuses unsafe combinations, such as the console mail driver in production.

### Scripts

| Command | Does |
| --- | --- |
| `pnpm dev` | Runs both apps |
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | Checks for both apps |
| `pnpm --filter api build` | The build the production image runs |
| `pnpm db:migrate`, `pnpm db:seed` | Apply migrations, load sample data |
| `pnpm infra:up`, `pnpm infra:down` | Start and stop local PostgreSQL and Redis |

## Project structure

```text
apps/
  api/                    NestJS backend
    prisma/               schema.prisma, migrations, seed
    src/                  one folder per module: auth, competitions, rounds,
                          challenges, teams, submissions, execution, scoring,
                          leaderboard, integrity, matchups, public (audience
                          data), admin, notifications, audit
  web/                    Next.js frontend
    app/                  one folder per URL
    components/           shared UI, audience stage scenes
    lib/                  API client, helpers, unit tests
infra/                    Terraform, deploy runbook, infrastructure notes
.github/workflows/        ci.yml, deploy.yml
docker-compose.dev.yml    local PostgreSQL and Redis
```

## Deployment

The API runs on AWS, deployed from GitHub Actions. The web app deploys to Vercel on push.

| Service | Role |
| --- | --- |
| EC2 | API, Redis, Judge0 and Caddy under Docker Compose |
| ECR | Container images, tagged with the commit SHA |
| RDS for PostgreSQL | Production database. Private, encrypted at rest, 7 day backups, deletion protection |
| IAM with OIDC | GitHub Actions assumes a role, so no long-lived AWS keys are stored |
| Systems Manager | Run Command performs the deploy on the instance. Session Manager is the fallback access |
| VPC security groups | The database accepts traffic only from the application server's security group |
| S3 and DynamoDB | Terraform remote state, with versioning, encryption and locking |

```mermaid
flowchart LR
    PR["Pull request"] --> CI["CI: lint, typecheck, tests, build"]
    CI --> MERGE["Merge to main"]
    MERGE --> VERIFY["Verify job"]
    VERIFY --> OIDC["Assume AWS role via OIDC"]
    OIDC --> BUILD["Build image, push to ECR"]
    BUILD --> SSM["SSM command to the instance"]
    SSM --> PULL["Pull new image"]
    PULL --> MIGRATE["Run migrations"]
    MIGRATE --> UP["Replace serving container"]
    UP --> HEALTH["Poll health endpoint"]
```

- Migrations run before the serving container is replaced, so a migration that cannot apply fails the deploy and leaves the old container serving.
- The migrate step aborts if its database host differs from the running service's.
- The deploy workflow repeats lint, typecheck, tests and the production build, so a red check stops a release.
- A concurrency group prevents two deploys racing, and the SHA tag makes rollback a redeploy of an earlier image.

The reasoning behind each of these is in [`infra/DEPLOY-RUNBOOK.md`](infra/DEPLOY-RUNBOOK.md). The database and the Terraform state backend are managed with Terraform in [`infra/`](infra/): a bootstrap stack for the state bucket and lock table, a reusable RDS module, and a production environment that calls it. Environment values live in an uncommitted `terraform.tfvars`.

## Security

- Access tokens and refresh tokens are in `httpOnly`, `SameSite=Strict` cookies. Passwords use bcrypt. Account lockout is stored in PostgreSQL.
- Every request passes an origin check, then identity, then role, then rate limiting. Public routes have their own tighter limits, and audience streams are limited per address.
- Input is validated at the edge with `class-validator` and Zod. Helmet sets protective headers.
- Scores, clocks, attempt limits and round state are enforced at the API, never only in the interface. Hidden tests never leave the server.
- The audience endpoints return counts and shares only. They never select source code, answers, hidden tests or participant identities.
- Judge0 is reachable only from the API. Hostile programs (infinite loop, memory hog, fork bomb, long sleep, outbound network call) were tested and contained.
- The API container runs as an unprivileged user with a health check. Secrets are not committed.
- Organizer actions are audit logged. Production traces and errors go to NestJS Observe.

## Testing

- More than 1,500 Jest unit tests across both apps cover scoring, the round state machine, clocks, the grading pipeline, permissions, public data shapes and the stage director. Some tests assert that something is absent, for example that the audience payload contains no source code.
- CI runs lint, typecheck, tests and the production build on every pull request.
- Database changes are ordered migrations. An applied migration is never edited.
- A load and correctness kit (Judge0 throughput, hostile code, k6 scenarios) is used to size the system before an event. On one instance the sandbox graded roughly two simple submissions a second when saturated.

## Known limitations

- A single application server. The live stream, its per-address limiter and the rate-limit counters are held in process memory, so running a second API instance needs those moved to shared storage first.
- The EC2 instance, ECR repository and IAM role were created by hand and are not yet in Terraform. There is no staging environment.
- Challenges cannot be edited after creation. Changing one means creating a new one.
- A program that prints unbounded output ran past the hostile-code test's 16 second timeout. The runner recovered, but the output limit needs a closer look.

## Documentation

| Document | Covers |
| --- | --- |
| [ONBOARDING.md](ONBOARDING.md) | Architecture, glossary, branching rules, detailed local setup |
| [infra/INFRASTRUCTURE.md](infra/INFRASTRUCTURE.md) | AWS resources, Terraform layout, the database migration, day to day operations |
| [infra/DEPLOY-RUNBOOK.md](infra/DEPLOY-RUNBOOK.md) | How a deploy runs, what to do when one fails, rollback, design decisions |
| [infra/bootstrap/README.md](infra/bootstrap/README.md) | Creating the Terraform state backend |

## Contributing

`main` changes only through a reviewed pull request. Branch as `feat/<short_description>`, and run `pnpm lint && pnpm typecheck && pnpm test` before opening one. Details are in [ONBOARDING.md](ONBOARDING.md), section 8.

## License

MIT. See [LICENSE](LICENSE).
