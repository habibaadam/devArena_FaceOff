# devArena Face-Off

A platform for running live software engineering competitions. Participants answer multiple choice questions, write code that is compiled and run on the server against hidden tests, and fix broken programs, while a leaderboard and a big-screen audience view follow the action in real time.

Live at [faceoff.akwannya-hub.org](https://faceoff.akwannya-hub.org). Built for the Software Engineering Face-Off, an [Akwannya Hub](https://akwannya-hub.org) program.

## Contents

- [What it is](#what-it-is)
- [At a glance](#at-a-glance)
- [A competition, start to finish](#a-competition-start-to-finish)
- [Features](#features)
- [How scoring works](#how-scoring-works)
- [How it works](#how-it-works)
- [Running on AWS](#running-on-aws)
- [Security](#security)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Run it locally](#run-it-locally)
- [Testing and quality](#testing-and-quality)
- [Operating it](#operating-it)
- [Limits and what comes next](#limits-and-what-comes-next)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## What it is

Face-Off lets an organizer set up a competition, fill it with rounds, and run it live. Teams and individuals sign up, play each round against a clock, and see a leaderboard move as results come in.

There are three kinds of challenge:

- **Knowledge questions.** Multiple choice questions on algorithms, databases, security and similar topics. They are marked the moment an answer is given.
- **Coding problems.** The participant writes a solution in the language of their choice. The server runs it in a sandbox against test cases the participant cannot see.
- **Bug hunts.** The participant gets a program that runs but gives wrong answers, plus a written bug report. They find the fault and fix it. Hidden tests decide whether they did.

Running strangers' code safely is the hardest engineering problem in the project, and most of the architecture below exists because of it. Two rules shape the rest of the design. The browser is never trusted, so every score is computed on the server. And the tests that decide a score are never sent to the browser, so a solution cannot be written to match them.

## At a glance

| | |
| --- | --- |
| Challenge formats | 3 (questions, coding problems, bug hunts), which can be mixed inside one round |
| Languages | 8 offered (Python, JavaScript, TypeScript, Java, C++, C, Go, C#), chosen per round |
| Backend | NestJS 11, over 100 HTTP endpoints across more than 20 modules |
| Database | PostgreSQL with about 30 models and more than 30 ordered migrations |
| Frontend | Next.js 15 and React 19, more than 20 pages |
| Automated tests | More than 1,500 unit tests across both apps, run on every pull request |
| Cloud | AWS: EC2, ECR, RDS, IAM, Systems Manager, S3 and DynamoDB. Released through GitHub Actions, with the database and state backend in Terraform |
| History | Built from August 2026, with over 380 commits |

## A competition, start to finish

1. An organizer creates a competition and adds rounds. Each round has a weight, a clock for each part, and a set of challenges drawn from the question bank.
2. Participants register, verify their email (or sign in with Google), and join the competition. Many compete in teams, using a short join code.
3. The organizer starts a round. Participants see the parts it contains and the time each one allows. Their clock starts when they press Start, not when the organizer opens the round, so people entering a few minutes apart each get the full allowance.
4. Answers and code go to the server. Questions are marked immediately. Code is queued, run in a sandbox, and scored once every test has finished.
5. The leaderboard updates as scores arrive. If the organizer turns on public standings, an audience page shows the live state on a big screen: the leaderboard, a feed of events, head-to-head matchups, and the problem currently being worked on.
6. After the round the organizer reviews the results, corrects anything that needs correcting, and finalizes the scores, which locks them.

## Features

### For participants

- Register with email and password, verify the address, reset a forgotten password, or sign in with Google.
- Join a competition, create or join a team with a join code, or ask a team captain to accept a join request. A team belongs to the platform, so it carries from one competition to the next.
- Answer questions under a clock, optionally with a short per-question timer. A late answer is still accepted but earns a capped share of its points.
- Write, run and submit code in a browser editor. Running a program uses only the sample tests and never counts as an attempt. Submitting runs every test.
- Fix broken programs in bug hunts, given the symptom and the failing output.
- See the clock for each part before starting it, and a waiting screen when the organizer has not opened the next part yet.
- Notifications for round starts and ends, team activity and announcements.

### For organizers

- Create competitions and rounds. A round moves through draft, scheduled, live, paused, completed, finalized and archived.
- Build a question bank with bulk import for questions, coding problems and bug hunts, and attach challenges to rounds. Organizers can draw challenges automatically from a plan such as "five questions and two coding problems".
- Preview a round exactly as a participant sees it. The preview writes nothing, so it creates no attempts or scores.
- Set the rules per round: how long each part lasts, how many attempts a person gets, whether results show immediately or at the end, whether scoring is individual, team or both, negative marking, and which languages are allowed.
- Open the parts of a round one at a time, so that only the part the organizer has opened can be started.
- Pair teams against each other for head-to-head matchups.
- Correct a team's standing with a recorded adjustment (a deduction or a credit, with a reason), and undo it later. Every change is audited.
- Review integrity strikes and waive any that were caused by something outside the participant's control.
- Send announcements, watch system health, manage users, and read an audit log of who changed what.

### On the big screen

The public audience page at `/competitions/<slug>/live` is a full-screen view meant for a projector. It rotates through scenes:

- **Arena.** Teams racing, with a feed of events as they happen.
- **Now open.** The coding or debugging problem currently open, shown in full with one sample test, a spotlight on the leader, and a lane for each team showing tests passing, attempts, time used and last run. Banners appear when a team passes another test, takes the lead or solves it. Only counts are shown: never source code, never a person's name, never a hidden test.
- **Standings.** The leaderboard with score trends.
- **Duels.** Team head-to-head scores.
- **Spotlight.** Notable moments such as the fastest solve or a streak.

The page is fed by a server-sent event stream and falls back to polling if the stream drops. It has its own synthesized soundtrack, generated in the browser with the Web Audio API, with a different mood for different rounds.

### Fairness and integrity

- Hidden tests stay on the server. A participant sees only sample tests.
- Every score is calculated on the server from stored results.
- Leaving the competition page (switching tabs or windows) is recorded as an integrity event. After a set number of free warnings, each further event costs a small part of the round's score, up to a cap. Organizers can waive individual events.
- Organizers can cap attempts per person, and cap how many members of a team may attempt each challenge, so a large team need not get more shots at a problem than a small one.
- Late results cannot rewrite a published standing, because finalizing a round locks its scores.

## How scoring works

Scores are fractions of the whole competition, shown as percentages.

- **Rounds carry weights.** A round's contribution is the points earned divided by the points available, multiplied by its weight. Weights add up to at most 100%, so a round can never be worth more than its share.
- **A team scores its best result on each challenge.** If three teammates all attempt a problem, the team gets the highest of their scores, not the sum and not the average. This lets a team divide the work without being penalized for it.
- **Negative marking is optional.** Points lost for wrong answers can never take a round below zero.
- **Integrity penalties.** A participant who keeps leaving the page loses a percentage of the round's share per strike after the free warnings, and the total is capped at 10%.
- **Organizer adjustments.** A correction is stored as a separate record in percentage points of the final score, between -25 and +25, with a reason. Deleting the record puts the standing back exactly as it was.
- **Standings are calculated when they are read.** The leaderboard is a single SQL query over the stored results, so a correction, a waived strike or a reweighted round shows up on the board, the team page and the audience screen at the same time.

## How it works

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

The browser loads pages from Vercel and then talks directly to the API on EC2. The two are deployed separately. Only the API can reach Judge0, the component that runs untrusted code, and the database accepts connections only from the application server. The execution worker runs in the same process as the API and reads from the Redis queue.

### What happens when someone submits code

Submitting does not wait for grading. The API accepts the code, puts a job on a queue and answers at once, and the browser polls until a result is ready. Without that split, one slow or looping submission would hold a connection open and could tie up the server for everyone.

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

A few details matter here:

- The job id is the submission id, so submitting the same thing twice cannot produce two grading runs.
- A failed job retries three times with a growing delay. If all three fail, the submission is marked as a system error, which is kept distinct from "your code was wrong" and does not use up an attempt.
- Results and status are saved in one transaction, so a submission is never marked complete with no results attached.
- The sandbox enforces limits on CPU time, wall time, memory, process count and file size, and runs with no network access.

### Data model

```mermaid
erDiagram
    COMPETITION ||--o{ ROUND : has
    ROUND }o--o{ CHALLENGE : "includes"
    COMPETITION ||--o{ PARTICIPANT : enrols
    USER ||--o{ PARTICIPANT : is
    USER }o--|| TEAM : "member of"
    USER ||--o{ SUBMISSION : makes
    CHALLENGE ||--o{ SUBMISSION : receives
    SUBMISSION ||--o| SCORE_EVENT : produces
    TEAM ||--o{ SCORE_EVENT : earns
    TEAM ||--o{ SCORE_ADJUSTMENT : "corrected by"
    ROUND ||--o{ ROUND_ATTEMPT : "timed by"
    USER ||--o{ ROUND_ATTEMPT : starts
```

The full definition is in [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma).

## Running on AWS

Everything that serves the API runs on AWS. The pieces are small on purpose, and each has a stated reason.

| Service | What it does here |
| --- | --- |
| EC2 | One instance runs the API, the Redis queue, the Judge0 sandbox and the Caddy reverse proxy under Docker Compose |
| ECR | Stores the API's container images, tagged with the commit that built them |
| RDS for PostgreSQL | The production database. Private, encrypted at rest, daily backups kept for 7 days, deletion protection on |
| IAM with OIDC | GitHub Actions assumes a role through OpenID Connect. There are no long-lived AWS keys stored in GitHub |
| Systems Manager | Run Command carries out the deploy on the instance. Session Manager is the way in if the SSH key is ever lost |
| VPC and security groups | The database accepts connections only from the application server's security group, not from an address range |
| S3 and DynamoDB | Hold Terraform's remote state, with versioning, encryption and locking |

### From a merged pull request to a running release

```mermaid
flowchart LR
    PR["Pull request"] --> CI["CI: lint, typecheck, tests, build"]
    CI --> MERGE["Merge to main"]
    MERGE --> VERIFY["Verify job again"]
    VERIFY --> OIDC["Assume AWS role via OIDC"]
    OIDC --> BUILD["Build image, push to ECR"]
    BUILD --> SSM["SSM command to the instance"]
    SSM --> PULL["Pull new image"]
    PULL --> MIGRATE["Run database migrations"]
    MIGRATE --> UP["Replace the serving container"]
    UP --> HEALTH["Poll the health endpoint"]
```

The workflow lives in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Most of its structure comes from something that went wrong.

- **Migrations run before the serving container is replaced.** An earlier version ran them inside the new container as it started. When a migration could not apply, the container exited before it bound a port, and by then the old one was already gone, so the site was down until the image was rolled back by hand. Now a migration that cannot apply stops the deploy while the old container keeps answering. A failed deploy is annoying, but it is not an outage.
- **The migrate step checks which database it is about to change.** The deploy compares the database host seen by the one-off migration container with the host seen by the running service, and aborts if they differ. A deploy that migrated the wrong database and still turned green would be worse than one that failed.
- **The tests run again inside the deploy workflow.** A workflow cannot depend on another workflow, so the separate CI run did not stop a deploy. A merge commit that neither branch contained once reached `docker build` and broke it. The same lint, typecheck, test and build steps now run as a job the deploy needs. The build is included because it is the one command the image runs, and it uses a different TypeScript config than the typecheck.
- **Images are tagged with the commit SHA.** Rolling back means deploying an earlier tag, not rebuilding old code and hoping.
- **A concurrency group stops two deploys from racing.**
- **The deploy polls SSM instead of using its built-in waiter.** The waiter gives up after about 100 seconds, and a pull, a migration and a restart can take longer. A pipeline that reports failure while the release is succeeding sends the operator toward an unnecessary rollback.
- **The OIDC trust policy had to match GitHub's hardened subject claim.** With that option on, the `sub` claim carries the numeric owner and repository IDs alongside the names. A trust policy written from the documentation never matches, and AWS reports only that the role cannot be assumed, which looks identical to a missing provider or a wrong branch. The fix was to print the token's claims from a workflow step and write the policy against what GitHub actually sends.

### Infrastructure as code

The database and the state backend are managed with Terraform, under [`infra/`](infra/):

- `infra/bootstrap` creates the S3 bucket and DynamoDB table that hold Terraform's state. It was applied once and then imported into the remote state it created.
- `infra/modules/rds` is a reusable module for the security group, subnet group and database instance. It knows nothing about production.
- `infra/environments/production` calls that module with production values. Those values live in a `terraform.tfvars` file that is not committed. No `.tf` file contains a hardcoded value, and the master password is marked sensitive.

### A performance fix worth recording

Production first used a managed PostgreSQL service in another region, about 216 ms from the API. Recording one answer to a multiple choice question makes around eleven database queries in sequence, so each answer took roughly 2.4 seconds. The database moved to RDS in the same availability zone as the instance, the round trip fell below a millisecond, and the same request now takes about 55 ms. The full account, including the migration steps, is in [`infra/INFRASTRUCTURE.md`](infra/INFRASTRUCTURE.md).

## Security

- **Authentication.** Short-lived JWT access tokens plus a refresh token, both in `httpOnly`, `SameSite=Strict` cookies. Passwords are hashed with bcrypt. Account lockout is stored in PostgreSQL, so a deploy does not reset it.
- **Request pipeline.** Every request passes an origin check, then identity, then role, then rate limiting, in that order, so the rate limiter can key on the signed-in user.
- **Input.** Request bodies are validated at the edge with `class-validator` and Zod before any business logic runs.
- **Rate limiting.** Per-user and per-address limits, with tighter limits on the unauthenticated public routes. Streams on the audience page are limited per address.
- **Headers.** Helmet sets the standard protective headers.
- **Server-side authority.** Scores, clocks, attempt limits and round state are all enforced on the server. A closed part of a round refuses starts, submissions and challenge reads at the API, so hiding a button in the interface is never the only control.
- **Public data.** The audience view serves counts and shares only. It never reads source code, hidden tests, answers or a participant's identity.
- **Code execution.** Judge0 is reachable only from the API. Programs run with limits on CPU, time, memory, processes and file size and without network access. The project was tested against hostile programs: an infinite loop, a memory hog, a fork bomb, a long sleep and an outbound network call were each contained, and the runner recovered afterward. One further case, unbounded output, ran past the test harness's 16 second timeout, which is recorded under limits below.
- **Containers.** The API image runs as an unprivileged user and has a health check.
- **Secrets.** None are committed. Runtime secrets live in an environment file on the instance, deployment settings in GitHub repository variables, and Terraform values in an ignored file.
- **Audit.** Organizer actions are recorded with who did them and what changed.
- **Observability.** Traces, errors and logs from production go to NestJS Observe.

## Tech stack

**Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, CodeMirror 6, Framer Motion. Hosted on Vercel.

**Backend:** NestJS 11, TypeScript, Prisma 6 on PostgreSQL, BullMQ on Redis, Judge0 CE for execution, Passport and JWT for sign in, Google OAuth 2.0, Resend for email, Helmet, `@nestjs/throttler`, `@nestjs/terminus` for health checks.

**Tooling:** pnpm workspaces, Jest, ESLint, Docker and Docker Compose, GitHub Actions, Terraform.

## Repository layout

```text
devArena_FaceOff/
├── apps/
│   ├── api/                 NestJS backend
│   │   ├── prisma/          schema.prisma, ordered migrations, seed
│   │   └── src/
│   │       ├── auth/            sign up, sign in, tokens, Google sign in
│   │       ├── competitions/    competitions and their states
│   │       ├── rounds/          rounds, parts, clocks, previews
│   │       ├── challenges/      the question and problem bank, importers
│   │       ├── teams/           teams, join codes, requests, contribution
│   │       ├── submissions/     answers and code
│   │       ├── execution/       queue, worker, Judge0 client
│   │       ├── scoring/         results into points
│   │       ├── leaderboard/     standings, calculated in SQL
│   │       ├── integrity/       leaving-the-page strikes
│   │       ├── matchups/        head-to-head pairings
│   │       ├── public/          audience stage data and live stream
│   │       ├── admin/           organizer operations and system health
│   │       ├── notifications/   in-app notifications, announcements
│   │       ├── audit/           record of who changed what
│   │       └── ...              mail, health, config, common guards
│   └── web/                 Next.js frontend
│       ├── app/                 one folder per URL
│       ├── components/          shared interface pieces, audience stage scenes
│       └── lib/                 API client, helpers, unit tests
├── infra/                   Terraform, deploy runbook, infrastructure notes
├── .github/workflows/       ci.yml, deploy.yml
├── docker-compose.dev.yml   local PostgreSQL and Redis
└── ONBOARDING.md            long-form guide for new contributors
```

## Run it locally

You need Node 20.11 or newer, pnpm, and Docker.

```bash
pnpm install
pnpm infra:up                              # PostgreSQL on :5433 and Redis on :6380
cp apps/api/.env.example apps/api/.env     # fill in the values, see ONBOARDING.md section 9.4
cp apps/web/.env.example apps/web/.env.local
pnpm --filter api exec prisma generate
pnpm db:migrate && pnpm db:seed
pnpm dev                                   # web on :3000, API on :4000
```

Judge0 does not run in the local Compose file, so code submissions stay queued and end as system errors on a local machine. Questions, rounds, teams, scoring and the audience screen all work. [ONBOARDING.md](ONBOARDING.md) explains how to get access to a shared Judge0 instance when you need real code execution.

Useful commands:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter api build       # the command the production image runs
pnpm infra:down
```

## Testing and quality

- Jest unit tests in both apps: about 1,000 in the API and about 650 in the web app, covering scoring arithmetic, the round state machine, clock rules, the grading pipeline, permissions, the public data shapes and the stage director.
- Several tests exist to prove that something is absent. The public audience payload is checked to contain no source code, no person and no hidden test, and the database queries behind it are checked to ask for visible tests only.
- CI runs lint, typecheck, tests and the production build on every pull request. A failing check blocks the merge, and the deploy workflow repeats the same checks.
- Changes to the database are ordered migrations, never edits to an applied one. A migration is checked against the schema Prisma would generate.
- A load and correctness kit simulates dozens of bot participants. It includes a Judge0 throughput test, six k6 scenarios, a hostile-code test and a correctness verifier. Measured on a single instance, the sandbox graded roughly two simple submissions a second when saturated, and event day sizing follows from that number.

## Operating it

| Task | Where |
| --- | --- |
| Deploy the API | Automatic on a merge to `main` that changes `apps/api`, or run the Deploy API workflow by hand |
| Roll back | Deploy an earlier image tag. The runbook covers the limits of that once a migration has changed the schema |
| Read logs, restart, change environment variables | [`infra/INFRASTRUCTURE.md`](infra/INFRASTRUCTURE.md), section 8 |
| Apply infrastructure changes | `terraform plan`, then `terraform apply`, in `infra/environments/production` |
| Health | `/health/live` answers whether the process is running. `/health` also checks Redis and Judge0 |

[`infra/DEPLOY-RUNBOOK.md`](infra/DEPLOY-RUNBOOK.md) covers what to do when a migration fails during a deploy, including how to read the error, since the migrate container is removed after it runs.

## Limits and what comes next

Known gaps, listed so nobody has to find them by accident:

- **One application server.** The live stream's event bus, the per-address stream limiter and the rate-limit counters live in the memory of a single process. Running two API instances would need those moved to shared storage first. An API restart drops every open stream, and clients reconnect with backoff.
- **Some infrastructure is not yet in Terraform.** The database and state backend are. The EC2 instance, the ECR repository and the IAM role were created by hand and are documented but not imported.
- **No staging environment.** Production is where a release is first seen, which is why the deploy pipeline is cautious.
- **Challenges cannot be edited after creation.** Changing a problem or its test cases means creating a new one.
- **Unbounded program output.** In the hostile-code test, a program that prints without end ran past the harness's timeout. The runner recovered, but the output limit deserves a closer look.
- **Organizer limits still to build.** Extending one participant's clock after a dropped connection, removing a participant without going through the captain, and reweighting a finalized round are all done by hand today.

## Documentation

| Document | What it covers |
| --- | --- |
| [ONBOARDING.md](ONBOARDING.md) | Architecture, stack, layout, branching rules, and a full local setup guide for new developers |
| [infra/INFRASTRUCTURE.md](infra/INFRASTRUCTURE.md) | The AWS infrastructure, the Terraform layout, and the database migration |
| [infra/DEPLOY-RUNBOOK.md](infra/DEPLOY-RUNBOOK.md) | How a deploy runs, and what to do when one fails |
| [infra/bootstrap/README.md](infra/bootstrap/README.md) | Creating the Terraform state backend |

## Contributing

`main` changes only through a reviewed pull request. Branch as `feat/<short_description>`, and run `pnpm lint && pnpm typecheck && pnpm test` before opening one. Details are in [ONBOARDING.md](ONBOARDING.md), section 8.

## License

MIT. See [LICENSE](LICENSE).

Face-Off is an [Akwannya Hub](https://akwannya-hub.org) program.
