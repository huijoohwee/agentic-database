---
title: "Agentic Database - Local Record Store"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.2.0"
revision: "0.2.0"
prd_revision: "0.2.0"
tad_revision: "0.2.0"
adr_revision: "0.2.0"
mvp_revision: "0.2.0"
gtm_revision: "0.2.0"
date: "2026-12-16"
updated_date: "2026-12-31"
lang: "en-US"
frontmatter_contract: "required"
owner: "Product function"
continuity_id: "agentic-database-local-record-store"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lane: "authoring"
universal_scope: false
parent: "PRD, TAD & ADR Guidelines"
parent_version: "3.5.5"
runtime_readiness_policy: "fail-closed"
lifecycle_status: "proposed"
---

# Agentic Database - Local Record Store

One product record joins the PRD, TAD, ADR, MVP and GTM roles at `agentic-database-local-record-store@0.2.0`. Local checks at `2e3e09ae0ae051a88f3da762d880df89e7852f92` satisfy VCC-01–04; the automated VCC-05 smoke does not establish human TTV. Buyer value, delivery and financial hypotheses stay labelled.

## Scope and Status

**State on 28 December 2026:** the repository is public on GitHub under the MIT `LICENSE`. Its `main` branch takes changes only through a pull request with a passing `check`. It is a registered source owner in Agentic OS. The package is not published to npm. Shared records, a reviewed directory import and three private-file helpers are built.

**0 — opportunity and uncertainty:** the inspected source already provides a single-host local SQLite adapter over Agentic Base. Whether host integrators have frequent, costly persistence work or will pay for this capability is unvalidated. No market size, customer count, savings, revenue or repeat use is asserted.

**1 — target outcome:** a Node host engineer can persist one Agentic Base dataset for two trusted clients on the same host, observe a stale-write conflict without losing the winner, and complete the first successful read within three manual steps and ten minutes from a clean Node 22.22+ environment. These are proposed acceptance bounds, not observed results.

The product is a headless library. The consuming host owns verified identity, authorization policy, user interface, private file placement and any network route. Browser, edge, device-sync and offline installation reach are future questions, not current capabilities.

### Decision Lenses

| Lens | Current application | Boundary |
|---|---|---|
| Min-viable-max-value | Retain the single-host record slice already implemented | Buyer impact and reach remain unmeasured; do not build a wider surface yet |
| TCO-zero | Set external spend to `$0` and reject unbounded paid effects | Host hardware and support labor are unmeasured |
| Token economics | No model call or agent loop in the product path | Future routes need typed harnesses, cost logs and a hard spend gate |
| Harness-first | No AI component exists to wrap | Do not add orchestration without a named agent use case |
| Concurrency-safe | Reuse transaction and expected-revision conflict behavior | Conflict checks pass locally; real host load is unmeasured |

## Source Grounding

All target claims below were inspected at `agentic-database` revision `2e3e09ae0ae051a88f3da762d880df89e7852f92`. `src/index.mjs` and `src/sqlite.mjs` are unchanged since revision `1f01f6d`, where they were first checked. The authoring contract is `huijoohwee.github.io/guidelines/prd-tad-adr-mvp-gtm-guidelines.md` version `3.5.5` at revision `0278b16ceca237aaf8265adadcf37174e7ad973e`; the one-row planning contract is its `prd-tad-adr-mvp-gtm-planning-record.md` companion.

| Claim | Exact source at the grounded revision | What it supports | Evidence boundary |
|---|---|---|---|
| Host-facing API and actor separation | `src/index.mjs`: `openDatabase`, `execute` | Requires an `authorize` callback; passes the host-supplied principal separately; rejects request-body `actorId` | `test/integration.test.mjs` passes at `2e3e09a` |
| Persistent storage and conflict behavior | `src/sqlite.mjs`: `openSqliteStore`, `transaction`, `commit` | Absolute path, schema/app IDs, transaction, expected-revision comparison, stale commit conflict | `test/sqlite.test.mjs` passes at `2e3e09a` |
| Intended host setup and recovery | `README.md` | Private local file, same-host clients, Base contract, stop/close/copy/reopen backup steps | Temporary-file copy/reopen check passed; operator recovery walkthrough remains unrun |
| Package and dependency boundary | `package.json`, `package-lock.json` | Private Node package; Node `>=22.22.0`; Base pin `2f123800661a9cf13c5c70339af0602a2eda0df8`; dev-only pin for Agentic Gateway `19dd6852c8728420d202faae1cc636360e75b3d4`; dev-only Agentic OS pin, one exact commit named in both `package.json` and `.github/workflows/ci.yml` | `npm ci --omit=peer` passes in the hosted check and in a clean clone; offline installation remains untested |
| Licenses | `LICENSE` and `package.json`; the `LICENSE` of each pinned dependency | MIT. `private: true` stays, so the package cannot be published to npm by accident | Dependencies at their pins: Agentic Base MIT, Agentic Gateway MIT, Agentic OS MIT |
| Preview boundary | `src/preview/*`, `README.md` | Separate browser preview uses sibling Geo and Design System checkouts | It is not the database API, a write UI, or evidence of mobile/offline database access |

The PASS results below are bound to the source revision above. No browser session, deployment, payment flow or customer experiment was run.

## PRD: One Host-Owned Local Record Store

### Problem Statement

**Hypothesis P-01, unvalidated:** teams integrating trusted product hosts may repeat local persistence, authorization and revision-handling work when they need a shared structured dataset. The existing code offers a near-built Node/SQLite/Base path. The frequency, cost and willingness to pay for this pain have not been measured. Static JSON remains a simpler alternative when a published read-only snapshot is sufficient.

### Personas

| Persona | Job and current option | Evidence status |
|---|---|---|
| Product-host engineer (user) | Persist and query structured records through an existing authenticated host; otherwise assemble a store and host policy | Target inferred from `README.md`; interviews not collected |
| Product owner (buyer/payer candidate) | Keep a dataset useful across trusted clients without buying a hosted database | Payer and budget unknown |
| Host operator (beneficiary) | Control file location, backups, access policy and recovery | Requirements described in README; operational run not observed |
| Dataset end user | Read or change records through the product host | No product UI or direct database access is provided here |

### User Journey Stage

The in-scope journey is local integration and operation: install pinned dependencies, choose a private absolute filename, provide a host-derived principal and policy, open the database, execute Base requests, handle revision conflicts, then close and back up the file. Publishing, remote synchronization and payment are separate stages and are out of scope.

| Stage | Action | Touchpoint | Pain / friction (hypothesis) | Opportunity / emotion (unvalidated) |
|---|---|---|---|---|
| Trigger | Host engineer needs records to persist across trusted local clients | Product requirement or host issue | Need frequency and workaround are unknown | Capture the last concrete incident before design |
| Discover | Engineer reviews package, Node prerequisite and license | Repository and package metadata | The package is not on npm, so it installs from a Git revision | State prerequisites and the install route clearly |
| Engage | Configure a private filename and host authorization, then execute a Base request | Consuming host API | Identity and file-placement steps may delay first use | Reach a first record within the estimated three steps and ten minutes |
| Complete | Read the persisted record and revision; handle a stale-write conflict if it occurs | Host response and revision | No measured conflict or success rate | Return an explicit result without hiding a stale write |
| Return | Close all clients, cold-copy, reopen and verify the saved revision | Operator recovery procedure | Manual procedure; recovery has not been run | Keep the prior file and configuration until verification passes |

### User Stories

- **As a** product-host engineer in the Engage stage, **I want** to call the existing Base contract over a private SQLite file, **so that** trusted clients on one host can share durable records without a hosted database dependency.
- **As a** host operator in the Complete stage, **I want** authorization to use a principal verified by my host and stale writes to conflict, **so that** clients cannot choose another actor or silently replace newer data.
- **As a** host operator in the Return stage, **I want** a documented cold-copy recovery path, **so that** I can verify a restored file before changing host configuration.

### Acceptance Criteria

| ID | Given / When / Then criterion | VCC translation | Candidate check; result |
|---|---|---|---|
| VCC-01 | Given a host has verified a principal, when it executes a request, then authorization receives that principal; a request containing its own `actorId` returns `INVALID_REQUEST` | Verify host identity remains outside the request body by running the integration check with authorized and spoofed requests | `npm run test:integration` at `2e3e09a`; PASS, 22/22 tests, Node 22.22.3 |
| VCC-02 | Given two clients open the same private filename, when one commits a Base record, then the other can load the committed record and revision | Verify the persisted record and revision are shared by two clients on one host | `npm run test:integration` at `2e3e09a`; PASS, 22/22 tests, Node 22.22.3 |
| VCC-03 | Given two writes use the same expected revision, when both attempt to commit, then exactly one succeeds and the other returns `CONFLICT`; the winner remains loadable | Verify one successful commit, one conflict, and no lost winning record | `npm run test:integration` at `2e3e09a`; PASS, 22/22 tests, Node 22.22.3 |
| VCC-04 | Given an unrelated or future SQLite schema, when the adapter opens it, then it refuses the file without changing its schema | Verify refusal and unchanged schema metadata | `npm run check` at `2e3e09a`; PASS, 5/5 tests, Node 22.22.3 |
| VCC-05 | Given Node 22.22+ and a clean checkout with dependencies available, when an engineer installs, configures the host and reads one record, then the first value arrives within three manual steps and ten minutes | Verify step count and elapsed time from zero configuration, recording prerequisites and output | Supporting smoke on clean archive at `1f01f6d`: install/configure/read in 3 commands, 0.76 s; helper authoring excluded, so human TTV is unproven and offline install unmeasured |

Evidence binding: source revision `2e3e09ae0ae051a88f3da762d880df89e7852f92`, Base lock pin `3fbde9cd40ada9f6bca9b0b3c12136a3f3b0ced5`, Node `v22.22.3`. VCC-01–04 have satisfying local Evidence References; VCC-05's fixture smoke is supporting evidence only and does not satisfy the manual TTV criterion.

### Success Metrics

| Metric | Baseline | Target | Timeline / validation |
|---|---|---|---|
| Host integration pain | No interview or measured-workaround baseline | Observe recent repeated work or failure in qualified host teams before expanding scope | Discovery record before the next product build |
| Shared persistence and conflict | `npm run test:integration` passes at `2e3e09a`; two tests cover shared writes and stale-write races | VCC-02 and VCC-03 pass on the exact source revision | Retain exact result; measure real workload separately |
| TTV steps | Human baseline unmeasured; fixture smoke used 3 commands with helper authoring excluded | `<=3` actions | Timed human walkthrough from a clean checkout |
| TTV elapsed | Human baseline unmeasured; fixture smoke took 0.76 s after its timer started | `<=10 min` | Timed human walkthrough; network availability or cached dependencies recorded |
| Authoring guideline token input | Guideline load is limited to modules in scope; exact token count and attributed cost are unmeasured | Record a token count and cost if available before automating repeated authoring | This document generation; no usage receipt captured |
| Token cost / month | No model invocation in the inspected product path; host-level model cost outside scope | `$0` product token cost until a model route is explicitly approved | Recheck if an AI component is proposed |
| Monthly TCO | Local hardware, labor, disk and support cost unknown; no external provider budget verified | `$0` external spend; stop if any required cost or headroom is unbounded | Cost review before delivery or paid effects |
| ROI score | Not scoreable: impact, reach, build hours and operating cost lack measured inputs | Compute `(impact x monthly reach) / (build hours + monthly TCO + token cost)` from sourced inputs | Before prioritizing another implementation increment |
| Readiness rung (local / delivered) | `dev-proven` / `undocumented`: VCC-01–04 pass; VCC-05 human TTV remains unproven | Reach `runtime-ready` only after every in-scope VCC has satisfying evidence; delivery still needs its own check and operator instruction | Re-derive at each evidence change |

The ten-minute TTV is a bounded hypothesis. It does not claim an offline first install; the package pins require dependencies to be present or available. Offline operation after installation and cached dependencies still needs a clean, timed check.

### Agent Experience Assessment

Unassessed. The package has no model call, agent loop, MCP/WebMCP server or tool invocation surface. Do not rate agent experience or claim agent readiness from the Base API or repository name.

### ROI and TCO by Feature

The listed Must behaviors already exist in source; this document proposes evidence work, not another runtime implementation. No per-feature impact, reach, build-hours or target-load cost input was found, so the ROI formula cannot produce a defensible score.

| Feature | User impact (1-5) | Monthly reach | Build hours | Monthly TCO | Token cost / month | ROI result |
|---|---|---|---|---|---|---|
| M-01 host identity | Unknown | Unknown | Existing source; new build hours not estimated | Unknown local cost; `$0` external target | `$0` product path | Not scoreable |
| M-02 shared persistence / conflict | Unknown | Unknown | Existing source; new build hours not estimated | Unknown local cost; `$0` external target | `$0` product path | Not scoreable |
| M-03 unknown-schema refusal | Unknown | Unknown | Existing source; new build hours not estimated | Unknown local cost; `$0` external target | `$0` product path | Not scoreable |
| M-04 first-value TTV | Unknown | Unknown | Fixture smoke only; human TTV not measured | Unknown local cost; `$0` external target | `$0` product path | Not scoreable |

### MoSCoW Priority

| Priority | Scope | ROI score and rationale |
|---|---|---|
| Must | Preserve host-supplied identity, Base operations, local persistence, revision conflict and unknown-schema refusal | Unscored: buyer impact/reach and measured cost are unknown. These behaviors define the existing narrow product contract; validate before expanding it. |
| Should | Measure human TTV and rehearse operator recovery in a clean environment | Local implementation checks pass; human setup time, operator recovery and buyer value remain unmeasured. This is evidence work, not permission for new runtime modules. |
| Could | Revision-bound CSV editing through Agentic Sheets | Future only: require named consumer pain. The Base-owned atomic batch and a Database pin that supports it now exist; no bridge exists today. |
| Won't in this increment | Hosted database, distributed SQLite, multi-device synchronization, built-in identity provider, direct browser file access, payment collection, paid plans/add-ons/overages, or product-owned AI calls | Outside the single-host source contract and free-spend boundary. Reopen through a successor ADR only on new evidence. |

### Pain-Point-to-Feature Mapping

| Feature / VCC | Pain point and WTP rank | Hook | Break | Fix | Close | Reuse / build split | Minimum time, resource and maximum value |
|---|---|---|---|---|---|---|---|
| M-01 / VCC-01 | P-01 host identity/persistence; unvalidated, WTP rank unknown | Host supplies a verified principal | Request body can claim an actor or policy is absent | Require host identity and `authorize` | First authorized Base request | Reuse Database API and Agentic Base; no new component | Estimate 3 steps / 10 min; 0 external spend target; value unmeasured |
| M-02 / VCC-02, VCC-03 | P-01 shared records/conflicts; unvalidated, WTP rank unknown | Two clients use one local file | Stale writes can overwrite or force manual reconciliation | Reuse Base revision checks and SQLite transaction | Winner remains readable; stale writer gets `CONFLICT` | Reuse Agentic Base and SQLite adapter; no new component | Existing source modules; no new module; avoided loss not measured |
| M-03 / VCC-04 | P-01 unknown storage; unvalidated, WTP rank unknown | Open an unrelated or future database | Silent format adoption can corrupt data | Refuse unknown schema without mutation | Original schema remains unchanged | Reuse SQLite adapter; no migration component | Existing adapter; no migration; recovery value unmeasured |
| M-04 / VCC-05 | P-01 setup delay; unvalidated, WTP rank unknown | Start from clean Node environment | Dependency or configuration steps may exceed target | Measure the shortest host setup path | First record read within the proposed bound | Reuse current package; build no runtime component; measure only | 3 actions / 10 min target; no measured savings |

These mappings are hypotheses to test, not customer evidence. Buyer pain and willingness-to-pay remain unranked because no interviews, tickets, or payment evidence exist; the sequence above orders evidence by proximity to the existing source only.

### Min-Viable Scope

One Node host uses one private local SQLite file through the existing Agentic Base engine. The host provides verified identity and authorization; Base owns record operations, schemas, filters and revisions; the adapter owns the local snapshot transaction. The slice is not accepted until VCC-01 through VCC-05 have current, named results appropriate to each claim.

### Out of Scope

- Database hosting, network file sharing, cross-device replication, edge deployment or synchronization.
- Browser or mobile database runtime, database administration UI, or write access from the preview.
- Authentication provider, identity directory, role catalog or product-specific permission model.
- Schema migration, automatic recovery, distributed locking, encryption/key management or availability guarantees.
- MCP, WebMCP, `/`, `#`, `@` routes, model calls and agent loops. [ADR-003](#adr-003-answer-read-only-sql-over-local-tables) adds a module that a host can serve; this repository still runs no server.
- Pricing enforcement, paid feature tiers, add-ons, overages, payment processing, revenue forecasts or audience projections.

### Dependencies

- Node.js `>=22.22.0` and its `node:sqlite` API.
- `@agentic-base/views-react` pinned to `2f123800661a9cf13c5c70339af0602a2eda0df8`; Base owns its operation and revision semantics.
- A consuming host that verifies the principal, supplies the authorization callback and keeps the database file private.
- No runtime network provider or model is required by the inspected library path. The MIT license permits distribution of the source.

### Ecosystem Outcome and Evidence

The intended exchange is a reusable local record contract for host engineers and a private, recoverable dataset for the operator. No time saved, support reduction, adoption, payment or customer outcome has been measured. Exact local check results are recorded above; customer and operating outcomes remain open.

### Reuse Outcome

Reuse is direct: `src/index.mjs` calls the pinned Base engine and adapts its load/commit operations to `src/sqlite.mjs`. Do not create another record engine, query API or schema registry. [ADR-002](#adr-002-own-the-private-local-files-that-products-share) admits three private-file helpers that do none of these. MSME Launch is the one known consumer, and it uses only those helpers. Extraction savings and integration-time reduction remain unknown.

### Open Questions

1. Which host team has a recent, reproducible persistence or conflict-handling workaround, and what time or failure rate does it measure?
2. Answered on 28 December 2026: MIT.
3. Does a named consumer need CSV bulk editing in Agentic Sheets, now that Agentic Base owns an all-row validated, revision-fenced atomic operation?
4. What are representative record counts, write concurrency, p95 operation time, disk growth and backup duration? None has a target or measurement here.
5. Which jurisdiction, retention policy and incident owner apply to a real dataset? The library does not determine them.

## TAD: Single-Host Base and SQLite Boundary

### Overview

**From** a host-verified principal and typed Base request **to** a revision-bound result: consuming host → `openDatabase` → Agentic Base engine → SQLite adapter → private local file. The host owns authentication and route exposure. The database library owns only the Base-to-SQLite adapter.

### Journey to System Mapping and Flow Classification

| Journey stage | User flow | Workflow flow | Data flow | Orchestration / harness flow | Topology flow |
|---|---|---|---|---|---|
| Host setup | Engineer installs Node package, selects a private absolute filename and provides policy | Open database, initialize or validate schema, expose only through the host | Filename → SQLite schema check → Base adapter | Not applicable: no model or agent executor | Host process and file stay on one host |
| Record access | Product client calls its host's authenticated interface | Host verifies principal, calls `execute`, returns result | Request without `actorId` → Base authorization → adapter load/commit → SQLite snapshot | Not applicable: no agent route | Client-to-host route belongs to the consuming product; this repo does not expose it |
| Conflict / recovery | Operator reloads after conflict; closes clients before cold backup | Compare expected revision; stop and copy only after close; reopen and verify | Revisioned snapshot → closed file copy → verification at a new path | Not applicable | No synchronization or remote replica |

The five flow types are classified for the Must slice. User, workflow, data and topology views apply. Orchestration/harness is not applicable because no AI execution exists.

### Workflow: First Authorized Record Operation

**Trigger:** a trusted client asks its consuming host to read or write a Base record.  
**Actors:** client, consuming host, database API, Agentic Base engine, SQLite adapter and file.

**Happy path:** the host verifies the principal, calls `execute`, and Base validates the request and authorization. For a write, the adapter reads the current revision, starts a transaction, compares the expected revision and commits the updated snapshot. The host returns the typed result.

**Alternate path:** if the expected revision is stale, the adapter reports a conflict; Base returns `CONFLICT`; the client reloads the winner before retrying with a current revision.

**Error path:** missing host policy fails before storage opens. Unknown or future schema formats are refused. A storage read error returns `STORAGE_FAILURE`; the host retains the previous file and configuration.

**Postconditions:** a successful read reflects the persisted snapshot; a successful write has one new revision; a stale write does not silently replace the winning revision.

```mermaid
sequenceDiagram
  participant Client as Product client
  participant Host as Trusted host
  participant API as Database API
  participant Base as Agentic Base
  participant Adapter as SQLite adapter
  participant File as SQLite file
  Client->>Host: Authenticated request
  Host->>API: execute(principalId, request)
  API->>Base: execute(request with host actorId)
  Base->>Adapter: load / commit operation
  Adapter->>File: read or transaction with revision check
  File-->>Adapter: snapshot, commit result or conflict
  Adapter-->>Base: state or typed storage/conflict result
  Base-->>API: typed result
  API-->>Host: result
  Host-->>Client: response
```

### Data Flow: Local Base Request

This flow maps to the PRD **Engage** and **Complete** journey stages. Exact request and response schemas are owned by Agentic Base; this package does not define a second wire format.

| Stage | Component | Input format | Output format | Persistence / retention | Error handling |
|---|---|---|---|---|---|
| Ingest | Consuming host / Database API | Base request object; caller-supplied `actorId` is rejected | Request plus verified host principal | None | Reject invalid body or missing policy before effect |
| Transform | Agentic Base engine | Host principal and Base request | Authorized Base operation with expected revision | None | Base contract errors returned to host |
| Store | SQLite adapter / file | Base load or commit operation | Revisioned SQLite snapshot | Local file; retention is host-owned | Fail closed on unknown format; stale revision becomes `CONFLICT`; read failure becomes `STORAGE_FAILURE` |
| Serve | Database API / consuming host | Base result or typed error | Base result to the host-owned client | No product cache or remote replica | Host preserves its prior file/configuration on failure |
| Recover | Host operator | Closed database file | Cold copy opened at a new path and checked against expected records/revisions | Backup retention is host-defined | Do not switch paths until verification succeeds |


### Topology

**Version:** `0.1.0` — 2026-12-16  
**Trust boundary:** the consuming host verifies identity and owns the authenticated interface. The SQLite file remains on that host's local filesystem. The browser, if any, talks to the product host and never opens this file directly.  
**Residency:** local host for the database file; a consumer's network or mirror residency is outside this repository's contract.  
**Version notes:** initial source-grounded snapshot at `0.1.0`; no prior topology revision exists.

| Node | Role / type | Lane | Connects to | Connection | Data residency |
|---|---|---|---|---|---|
| Product client | Consumer / application | Delivery, consumer-owned | Trusted host | Authenticated request; sync; transport consumer-defined | Consumer-defined |
| Trusted host | Gateway / Node service | Delivery, consumer-owned | `openDatabase` | In-process synchronous call | Host environment |
| Database API | Adapter / Node module | Authoring source; runtime in host | Agentic Base | In-process synchronous call | Host environment |
| Agentic Base | Record engine / pinned library | Dependency, consumed in host | SQLite adapter | Synchronous adapter callbacks | Host environment |
| SQLite adapter | Persistence adapter / Node module | Authoring source; runtime in host | SQLite file | Synchronous local transaction and snapshot | Host environment |
| SQLite file | Store / local database | Consumer runtime | SQLite adapter | Local synchronous storage | Host disk |

```mermaid
flowchart TB
  client["Product client<br/>consumer-owned"] -->|"authenticated host request"| host["Trusted host<br/>verifies principal"]
  subgraph host_boundary["Trusted host boundary - local residency"]
    host -->|"openDatabase / execute"| api["Database API<br/>src/index.mjs"]
    api -->|"Base contract"| base["Agentic Base<br/>pinned engine"]
    base -->|"load / commit"| adapter["SQLite adapter<br/>src/sqlite.mjs"]
    adapter -->|"transaction / snapshot"| file["Private SQLite file<br/>local host"]
  end
```

### Orchestration and Harness Flows

Not applicable. No model, agent executor, token-bearing route, dispatcher or loop is present in the inspected product path. Product model-token cost is therefore targeted at `$0`; any future model route requires a typed harness, per-call cost log, fallback, maximum iteration count and circuit breaker before execution.

### Component Specifications

| Component | Single responsibility / interface | Owner and dependency | Readiness / evidence |
|---|---|---|---|
| Consuming host | Verifies principal, supplies `authorize`, owns network/API exposure and file placement | Product consumer | Outside repo; no host is known to use `openDatabase` yet |
| Database API (`src/index.mjs`) | `openDatabase({ filename, authorize, limits })`; exposes `contractVersion`, `limits`, `execute(principalId, request)` and `close` | Agentic Database | Integration VCC-01–03 pass at `2e3e09a`; VCC-05 human TTV remains open |
| Agentic Base engine | Applies existing request, schema, filter, revision and authorization behavior | `@agentic-base/views-react@2f123800661a9cf13c5c70339af0602a2eda0df8` | Integration VCC-01–03 passed against exact lock pin |
| SQLite adapter (`src/sqlite.mjs`) | Initializes schema v1 and persists one snapshot per Base dataset with revision checks | Agentic Database; Node `node:sqlite` | VCC-02–04 passed; tests used temporary files |
| Private files (`src/private-folder.mjs`, `src/revision-file.mjs`, `src/message-store.mjs`) | Private folder, one revisioned JSON document, and the Agentic Gateway message-channel store. Node only; no Base engine | Agentic Database; Gateway owns the message contract | `npm run test:integration`, including the Gateway's own test store at its pin. MSME Launch uses all three at `61ebd1d` |
| Directory import (`src/directory.mjs`, `scripts/import-directory.mjs`) | Turns one reviewed GeoJSON export, matched to its SHA-256, into a new Base file with optional units and transit links. Never replaces an existing file | Agentic Database; Agentic Geo owns the place format (`agentic-geo/place-records`); the producing host owns data rights and review | Five tests in `test/import-directory.test.mjs`, on fictional data |
| Browser preview (`src/preview/*`) | Renders a separate planning-area preview | Preview owner and sibling Geo/Design System sources | Not the database API, editor or mobile database surface |

New database files request mode `0600`; the host must still protect the containing directory and review permissions on pre-existing files. SQLite uses `BEGIN IMMEDIATE` and a 250 ms busy timeout. The timeout is not a latency or concurrency SLO.

### Integration Contracts

- `openDatabase` requires a string absolute filename and a function-valued `authorize` callback. Missing policy fails before opening storage.
- The host passes its verified principal as the first argument to `execute`. A caller cannot set `actorId` in the request body; that request returns `INVALID_REQUEST`.
- The request and response contract, schemas, filters and expected revisions belong to Agentic Base. A stale commit maps to Base `CONFLICT`; storage-read failure maps to `STORAGE_FAILURE`.
- The host is responsible for deriving identity from its verified binding, applying least privilege, and exposing the API only through its authenticated boundary. The library is not an authentication system.
- Unknown, unrelated or future SQLite formats fail closed. There is no automatic migration.

### Ecosystem Contract

| Participant / job | Value exchange / payer | Native owner / exact revision | Interface / authority | Evidence / gap | Cost, privacy and recovery |
|---|---|---|---|---|---|
| Host engineer / developer | Local record contract; no measured saving or price | Agentic Database `src/index.mjs` at `2e3e09a` | Node API; host verifies principal | VCC-01–04 pass; human TTV remains unmeasured | No hosted service required; host controls file |
| Product owner / buyer candidate | No validated offer, payer or budget | Product function; P-01 only | No collection route | Buyer and WTP unknown | No spend; no payment mechanism |
| Dataset operator | Local file and revision control; no SLA | Consuming host | Host-owned policy and backup | Temporary-file copy/reopen test passed; operator recovery walkthrough not run | Private directory, close before copy, verify before switch |
| Record end user | Product-specific record access | Consuming product | No direct library route | No product UI in this repo | Host defines retention and access |
| Record engine | Base semantics reused | Agentic Base pin `2f12380...` | In-process load/commit adapter | Pin and MIT `LICENSE` inspected at exact commit | No new provider; both repositories are MIT |
| Agent | Not applicable; no agent executor or tool route | None | None | No agent runtime evidence | Product model-token target `$0` |
| Runtime provider | None required by inspected product path | No external runtime provider | No provider route | No provider effect or receipt | Unknown provider not admitted |
| Assurance owner | Review identity, integrity and recovery evidence | Engineering function | VCC checks and independent review | VCC-01–04 passed locally; independent security review not run | No independent assurance receipt yet |

**Developer path:** discover the package and prerequisites → rehearse locally → invoke through the authenticated host → inspect Base result/revision → reconcile stale writes → host-owned support and backup → retain the old file until an owner approves any future version retirement.

No paid service, data sale or payment flow is part of the current contract. Record retention, deletion, jurisdiction and incident handling must be set by each host before it admits real user data.

### Shared Utility and Invocation Reuse

Agentic Sheets is the proposed CSV editing surface; Agentic Base owns record schema, validation and revision semantics, while the consuming host supplies identity and authorization; Agentic Database retains SQLite as the writable source of truth. Sheets' existing CSV exchange edits its own workbook and IndexedDB store, with no Database bridge. Never make that workbook a second record SSOT or write SQLite directly. There is no measured buyer need, so this cross-repository path is deferred and adds no current MVP component.

**Deferred interchange contract:** CSV is a derived edit surface, never the SSOT. A future export carries a JSON schema derived from Base's record schema, stable text IDs and base/record revision tokens, sorts by ID, uses UTF-8 without BOM, LF, RFC 4180 quoting and ISO 8601 dates, and keeps GeoJSON with its owner while rows reference Geo feature IDs. Import must dry-run, reject unknown columns, invalid rows and formula-leading text (`=`, `+`, `-`, `@`), report row numbers, and pass the entire batch through host-authorized Database `execute`; Base validates revisions and schema, and SQLite commits all rows or none. JSONL remains suitable for seed data and Git snapshots. If spreadsheet editing is not needed, edit JSONL directly. None of this interchange path exists today.

| Capability / pain-VCC | Source export / revision / consumers | Decision / smallest delta | Runtime boundary | Check / result |
|---|---|---|---|---|
| Base record and revision semantics / VCC-02, VCC-03 | Database runtime pin and Base owner source `2f123800661a9cf13c5c70339af0602a2eda0df8` | Reuse current single-record operations and the atomic `record.batch` | In-process Node; local SQLite; not browser or edge | `npm run test:integration` on this pin; PASS, 26/26 |
| Future CSV editing surface | Agentic Sheets `63307eb7bf170b7dc0a4debb61ae90ac5`; current workbook CSV exchange and IndexedDB only | Proposed UI/draft surface; no Base-backed bridge or new module exists | Future host-mediated Database `execute` → Base atomic batch → SQLite | Not implemented; no VCC or result |

The Node module exports are application APIs, not agent routes. No `/` command, `#` semantic tag, `@` binding, MCP tool, WebMCP endpoint, tool identity or Invocation Register entry is implemented. Any future route belongs to the host that exposes it, must be registered exactly once, carry typed inputs and trust boundaries, and keep discovery/read cost at `$0`. Do not infer cross-device or offline browser access from the local file API.

### Value-Moving Flow and Policy Evidence

Not applicable: the library persists generic records and does not initiate payment, settlement, asset transfer or fulfillment. Product function owns this disposition; revisit if a consumer assigns value-moving meaning to stored records.

### Compatibility, Migration and Recovery

- Keep Base contract version, request errors and expected-revision semantics as the compatibility authority; test valid, malformed, spoofed, forbidden, stale and concurrent requests.
- Schema v1 uses the SQLite application ID and `user_version`; opening an unrelated or future format must leave it unchanged. No migration path is implemented.
- Cold backup: stop clients, close every connection, copy the database file, open the copy at its own path, then verify expected revisions and records before changing host configuration. Keep the old executable and original file until the owner approves migration.
- A failed recovery leaves the prior file/configuration in place. No remote reconciliation or automatic rollback is claimed.

### Quality Attributes

| Attribute | Scenario / constraint | Pattern | Validation / current result |
|---|---|---|---|
| Identity and privacy | Malicious request supplies `actorId`; host policy is absent; file directory is exposed | Require host-derived identity and an authorization callback; keep database private | Integration check PASS at `2e3e09a`; directory ownership is host responsibility |
| Integrity | Two writes race on one expected revision | Transaction and compare-before-commit; one winner, loser receives conflict | Integration check PASS: one winner and one `CONFLICT` at `2e3e09a` |
| Recovery | Host must restore a cold copy | Stop, close, copy, open at a new path, verify revisions and records | SQLite temporary-file copy/reopen check passed; operator walkthrough not run |
| Compatibility | Existing or future schema is unknown | Refuse unknown format without mutation | `npm run check` PASS at `2e3e09a`; foreign and future formats unchanged |
| Performance / scale | Dataset size and concurrent load grow | No SLO or scale claim; measure representative read/write and file growth before setting one | No benchmark or baseline |
| Offline | Network is absent after install | Local host and file can operate without a remote database; dependency installation and browser route are not proven offline | Clean offline test absent |
| TCO / token | Any paid provider or model route is proposed | `$0` external spend target; deny if cost/headroom is unknown; no product model route | No provider proof or token ledger; no paid effect authorized |
| Device reach | Mobile browser needs to reach records | Browser calls the consuming authenticated host; no direct browser SQLite access | No mobile/browser acceptance check |

### Architectural Decisions

See ADR-001 for the local SQLite plus Agentic Base boundary. The choice records the current implementation and is proposed for the scoped MVP; it does not authorize a hosted service, distribution or migration.

### Deployment Strategy

The source is public, and other repositories pin it by commit. Nothing is deployed, and this document does not publish a mirror, install a consumer, deploy a service, migrate data or run a rollback. A later source release or delivery requires its own evidence, operator instruction and rollback check.

### Architecture Diagrams and Diagram Register

The topology diagram above is Mermaid `flowchart TB`, source-only, version `0.1.0`. It has six nodes, five edges and one named cluster. No render or canvas projection check was run.

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---:|---:|---:|---:|---|
| D-001 | Topology | Mermaid `flowchart TB` | TAD / Topology | no | 6 | 5 | 1 | 0.1.0 |
| D-002 | Workflow | Mermaid `sequenceDiagram` | TAD / Workflow: First Authorized Record Operation | no | 6 | 10 | 0 | 0.1.0 |

### Component Inventory

| Layer | Component | File / module | Local rung | Delivered rung |
|---|---|---|---|---|
| Host boundary | Consuming host | Consumer-owned | undocumented | undocumented |
| API | Database API | `src/index.mjs` | dev-proven | undocumented |
| Record engine | Agentic Base | Exact Git pin above | dev-proven | undocumented |
| Persistence | SQLite adapter | `src/sqlite.mjs` | dev-proven | undocumented |
| Preview | Read-only browser preview | `src/preview/*` | undocumented | undocumented |

### Division of Work

| Capability | Single owner | Component origin / decision | Exact owning artifact or revision |
|---|---|---|---|
| Host identity, authorization policy and route exposure | Consuming host operator | Reuse the host's existing identity and policy; build no product identity component | Consumer-owned host contract; no consumer revision supplied |
| Base request, schema, query and revision semantics | Agentic Base owner | Reuse pinned single-record and atomic batch operations; a future CSV import can use the batch once a consumer needs it | Database pin and Base owner source `2f123800661a9cf13c5c70339af0602a2eda0df8` |
| Future CSV editing UI and draft | Agentic Sheets owner | Proposed reuse of Sheets as an editor only; current CSV exchange and workbook IndexedDB are separate from Base records | Agentic Sheets source `63307eb7bf170b7dc0a4debb61ae90ac5` |
| Node API and identity separation | Agentic Database engineering | Reuse current API; no new runtime component in this document | `src/index.mjs` at `2e3e09ae0ae051a88f3da762d880df89e7852f92` |
| SQLite persistence and format checks | Agentic Database engineering | Reuse current adapter; do not add a second store | `src/sqlite.mjs` at `2e3e09ae0ae051a88f3da762d880df89e7852f92` |
| License and distribution decision | Product function | MIT, decided 28 December 2026. `private: true` blocks npm publication until the owner decides otherwise | `LICENSE` at `2e3e09ae0ae051a88f3da762d880df89e7852f92` |

VCC-01–04 have satisfying local Evidence References at `2e3e09ae0ae051a88f3da762d880df89e7852f92`; VCC-05 has only a supporting automation smoke and remains unsatisfied as a human TTV claim. Product local readiness is therefore `dev-proven`, not `runtime-ready`; delivered readiness remains `undocumented`.

### Deploy Boundary Register

Boundaries use the neutral Authoring → Mirror → Delivery lane sequence. Each remains closed until its exact check, explicit operator instruction and rollback proof exist.

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| B-A: authoring to mirror | Authoring | Mirror | Required: exact reviewed source revision and applicable check result; none recorded | None | Restore the prior approved mirror revision and verify its served identity; no current mirror binding | closed |
| B-B: mirror to delivery | Mirror | Delivery | Required: exact mirror/runtime result and approved release record; none recorded | None | Restore the prior delivery revision and verify it; no current delivery binding | closed |

## ADR-001: Keep the MVP at the Trusted Single-Host SQLite Boundary

**Status:** Proposed; records the implementation inspected at the source revision above.  
**Date:** 2026-12-16

### Context

The current package already adapts Agentic Base to Node SQLite. Adding a remote store or a second record engine would expand data ownership, deployment cost, migration and support before the pain, reach or willingness to pay is known.

### Decision

For the scoped MVP, retain one host-owned local SQLite file and reuse the pinned Agentic Base engine. Keep authentication, authorization policy, route exposure, file placement and backup operation with the consuming host. Do not add a provider, second store, sync protocol, new package or AI loop in this increment.

### Alternatives Considered

1. **Static JSON snapshots:** lowest complexity and suitable for published read-only data; rejected for concurrent structured writes.
2. **Direct Node SQLite without Agentic Base:** no additional package is needed, but it would duplicate request, schema, query and revision semantics.
3. **Hosted or serverless database:** could serve multiple devices, but no free hard-cap evidence, deployment need, license comparison or demand evidence exists; blocked by the `$0` boundary.
4. **Provisioned self-managed database:** adds operations, backup and availability duties without proven value; deferred.

### Rationale

The selected boundary is the smallest change from existing source and keeps one owner for record semantics. It makes local persistence and conflict behavior explicit while leaving cross-device transport to a validated consumer need. The decision is reversible before any data migration because no new schema or provider is introduced here.

### Reuse Compatibility Decision

Reuse Base directly through `src/index.mjs` and `src/sqlite.mjs`; do not extract or fork. Base owns operation and revision meaning; the local adapter owns persistence. Integration and SQLite checks passed at `2e3e09ae0ae051a88f3da762d880df89e7852f92`; VCC-05's automated fixture smoke does not establish human TTV. No parity claim is made for browser, edge, remote or multi-device transports. A future Sheets CSV round trip must return through host-authorized Database `execute`; Base must validate the full batch against base and record revisions and commit it atomically through one SQLite adapter transaction. Do not loop single-record writes: partial imports would violate all-or-nothing behavior. The current pin lacks that batch contract, so this remains deferred.

### TCO Impact

| Dimension | Chosen: local Node host | FOSS: provisioned / self-managed | Managed / serverless | Hybrid / consolidated | 12-month delta |
|---|---|---|---|---|---|
| Infrastructure | `$0` external-spend target; host, disk and labor cost unknown | Host and labor cost unknown | Not evaluated; paid effects blocked | Not evaluated; paid effects blocked | Unknown |
| Egress | No product egress in the library path | None for local records | Unknown; no provider selected | Unknown; no provider selected | Unknown |
| Token | No product model call in the inspected path | None | None unless a model is added; not in scope | None unless a model is added; not in scope | `$0` target for this product path |
| Operations | Host owns patching, backup and recovery; effort unmeasured | Operator owns patching, backup and failover | Provider may run infrastructure; service terms unknown | Shared operations remain self-managed; allocation unknown | Unknown |
| License / vendor risk | This repository and its pinned dependencies are MIT | Runtime and target product license need owner review | Provider terms and free cap unknown | Provider terms and free cap unknown | Unknown |

All values are estimates or bounds, not invoices. No monthly TCO or savings claim is made. A hard `$0` external spend cap is the decision constraint; if cost cannot be bounded, the effect does not run.

### Consequences

- **Positive:** reuses existing code and Base contracts; no new runtime module, provider or data owner.
- **Negative:** single-host only; manual backup; no built-in identity; no schema migration; app and host remain responsible for user experience.
- **Neutral:** the source is public under MIT, as is the pinned Base package. The package is not on npm.
- **Recovery:** stop clients, close connections, cold-copy, open at a new path and verify expected revisions/records before switching. Revisit only when a named consumer demonstrates cross-device need and an acceptable zero-cost architecture.

## ADR-002: Own the Private Local Files That Products Share

**Status:** Accepted by the product owner, 2026-12-28. **Context:** MSME Launch keeps chat records and one acquisition deal on the user's computer. The code had no product meaning, and this repository already owns local persistence. The owner asked for one reusable home. **Decision:** Hold the private folder, the revisioned JSON file and the message-channel SQLite store here as separate files with no runtime dependency. Move the store unchanged, so existing files keep their format and identity. Products keep record meaning, retention and wording. Agentic Gateway keeps the message contract. **Alternatives:** Agentic Data holds reviewed datasets and excludes private notes. Putting these records in Base snapshots would rewrite a whole snapshot for each message and cannot hold one process's lock. Agentic Graph's Source Files store lives in the browser, which a local server cannot read. **Consequences:** One consumer exists today, so reuse savings stay unmeasured. A format change here needs a migration for files already on users' computers.

## ADR-003: Answer Read-Only SQL over Local Tables

**Status:** Proposed, 2026-12-31. The product owner asked for local data to work with general data-analysis tools. **Context:** Those tools look for a source with schema discovery and read-only SQL. Each base is stored as one JSON value, so no SQL tool can read its tables. **Decision:** Add `agentic-database/table-source`. It copies tables into memory from a Data Package folder or, through the Base read contract, from a database file. It answers list, describe, profile and query. The caller's SQL runs only as a subquery on the copy, in a child process that is stopped at a time limit. Agentic Data owns its table descriptions and Agentic Gateway owns the MCP tools. No repository imports another at run time. **Alternatives:** SQL on the original file, even opened read-only, still allows `ATTACH`, which can create files. SQL inside Gateway would add a second query owner. A hosted warehouse adds cost and a second copy of the data. **Consequences:** Every table is loaded into memory: about 0.8 s for 174,000 rows on the owner's Mac. A caller can read every table in the source, so the host decides which paths to name. Base stays the only way to write. **Evidence:** `test/table-source.test.mjs`.

## MVP: Shared Local Base Records

**Projects:** PRD Must items and VCC-01 through VCC-05 · TAD components Database API, Base engine and SQLite adapter · ADR-001 at `agentic-database-local-record-store@0.2.0`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| M-01 Host-derived identity | VCC-01 | `npm run test:integration` at `2e3e09a`; PASS, 22/22 | runtime-ready | undocumented |
| M-02 Shared persistence and conflict | VCC-02, VCC-03 | `npm run test:integration` at `2e3e09a`; PASS, 22/22 | runtime-ready | undocumented |
| M-03 Unknown-schema refusal | VCC-04 | `npm run check` at `2e3e09a`; PASS, 5/5 | runtime-ready | undocumented |
| M-04 First-value TTV | VCC-05 | 3-command fixture smoke, 0.76 s; human TTV unproven | spec-complete | undocumented |

**Demo Skeleton:** Hook (20s: state the unvalidated host pain) / Probe (50s: open a private file with host policy) / Reveal = VCC-03 (90s: two clients race on the same revision; show one `CONFLICT`) / domain action (100s: reload the winner and list records) / Close (40s: close clients and explain cold-copy recovery) — **total 300s**. This is a proposed script; it has not been built or run.

**Domain-object rubric:** unassessed; the bounded object is one Base dataset snapshot. The next blocker is exact local evidence plus buyer-pain evidence, not another abstraction.

**Min-viable scope:** one local Node host and one SQLite file with existing Base semantics. **Won't:** remote services, a UI, sync, direct browser storage, provider spend or product-owned AI.

## Roadmap

**Owner and join:** Product function owns this one roadmap at `agentic-database-local-record-store@0.2.0`. Consumer roadmaps reference it rather than creating a second database roadmap.

| Phase / outcome | Pain evidence / rank | Reuse / delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| 0. Validate the host pain; estimate TTV | P-01 unvalidated; WTP rank unknown; near-built learning hypothesis only; TTV estimate is 3 steps / 10 minutes, unmeasured | Reuse current package; no code delta; Product function | License settled 28 December 2026. Collect recent workaround evidence; exit when one segment and job are named with evidence | 60 active minutes; 1 interview note; 0 new modules; 0 product model tokens; no token usage receipt for authoring; 0 paid effects | Stop build if no recurring pain; preserve current source and return to static JSON when read-only suffices |
| 1. Earn local MVP evidence | Pain evidence required before new feature work | Reuse current tests and storage; 0 new runtime modules; Engineering function | VCC-01–04 pass at `2e3e09a`; SQLite copy/reopen check passed; human VCC-05 TTV remains open | 2 active hours; 1 temporary test database; 0 production files; 0 product model tokens; 0 provider spend; run only affected checks | Stop on identity, conflict or schema failure; preserve original database; repair owner code then rerun bound checks |
| 2. Test first-value and offer | Named host segment and first-value path | Reuse Node package; no payment or route implementation; Product function | VCC-05 timed on clean environment; learning hypothesis recorded before observation; success requires measured pain in at least 3 of 5 qualified teams and one actual voluntary `$1` contribution before any demand claim | 1 discovery session, 5 qualified conversations maximum; 0 product model tokens; 0 paid effects without separate authority; 0 new modules; 0 external spend | If threshold fails, pivot or stop; no payment collection is authorized by this document; recheck after each completed conversation |
| 3. Consider revision-bound Sheets CSV editing or a host route | Spreadsheet / cross-device pain remains hypothetical | Reuse Sheets UI and the pinned Base atomic batch; no second store; named owners | Named consumer and approved typed contract; batch VCC proves full validation, stale-revision conflict and no partial commit | Discovery cap: 60 active minutes, 1 note under 8 KiB, 0 modules, 0 product model tokens, 0 spend; wait for consumer evidence and Base contract, recheck on receipt | Stop if no owner/pain signal or atomicity proof; keep routes closed and record a successor trigger |

The active-time and artifact limits are proposed per increment; they are not a completion-time promise. The authoring task itself is capped at one Markdown file, zero runtime modules, `$0` spend, at most 600 lines and under 500,000 bytes, as `npm run budgets:check` enforces. Load additional guideline modules only when their decision is in scope.

**Deferred ideas:** mobile UI, remote sync, MCP/WebMCP, gateway federation, hosted operation, model calls, paid features and forecasts. Each needs a named pain, owner, exact dependency, free/FOSS decision and revisit trigger.

**Milestones remain separate:** document completion, local proof, protected source release, mirror publication, delivery, first collected contribution and repeat demand each require their own result. None follows from this document or another rung.

## GTM: Local-First Product-Host Integrators

**Projects:** MVP slice above · pain hypothesis P-01 · offer/WTP evidence is unvalidated at `agentic-database-local-record-store@0.2.0`.

### Venture Snapshot

| As of · stage | Customer / payer · offer / channel | Last outcome · evidence | Delivery owner · next business outcome | Riskiest hypothesis · threshold / window | Cash / time bound · source | Next decision · trigger |
|---|---|---|---|---|---|---|
| 2026-12-28 · discover | Host integrators / payer unknown · free local library; optional US$1 contribution hypothesis / channel unknown | Source public and local checks pass; no customer or payment evidenced | Product function · qualify pain | P-01 unvalidated · test five qualified teams; require recurring workaround in three and actual voluntary contribution before any demand claim | `$0` external spend target · repository source only; actual local costs unknown | Continue, pivot or stop after evidence; recheck when five interviews complete |

| Stream | Segment exists now | Distance to first dollar | Mechanism | Demand | Collected revenue |
|---|---|---|---|---|---|
| Free, local MIT library | Target segment is a hypothesis | Nearest usable path; still no collection mechanism | Public source, installed from a Git revision | Unvalidated | None evidenced |
| Optional one-time US$1 voluntary sponsorship, with no feature gate | No payer or willingness evidence | Rank 1 test only after an owner-authorized collection route | Not implemented or authorized | Unvalidated; never call accepted intent demand | None evidenced |
| Paid plan, add-on, overage or hosted service | Prohibited for this increment | Not ranked as an offer | Not implemented | Not applicable | None evidenced |

**Buyer and alternatives:** product-platform teams are the initial segment hypothesis; geography, buying role and budget are unknown. Alternatives are static JSON for read-only publishing, bespoke host persistence, or a hosted data service. No competitor or market-size claim was researched.

**Market sizing:** TAM/SAM/SOM remain unknown. Future bottom-up method: count verified reachable host teams and multiply by observed eligible use and a tested voluntary offer. Independent top-down method: source the relevant organization counts, filter to the local Node/SQLite use case, then show uncertainty. No values are populated until both sources are reviewed.

**Acquisition and retention:** no channel, sales cycle, activation, conversion, support capacity or repeat-use result is established. Proposed next evidence is a short local integration walkthrough with qualified host teams; measure completion, failures, repeat use and support time. Do not send outreach or accept payment without separate authorization.

**Learn loop:** record completed outcome, any paid conversion and operating cost in the owning Lean Startup Hypothesis Register and experiment record before observing. No H/E record or experiment result is present here. Feed results to a successor Context; do not rewrite this revision. Mechanism proof and demand validation are separate. Demand is not `demand-proven` or `demand-validated` without actual collected payment evidence and repeat-use evidence as required by the owner contract.

**Reuse outcome measurement:** compare clean-environment integration time, repeated actions, failures and support effort against the current host workaround. Baseline and savings are unknown; a code reuse claim alone does not establish value.

**Capital and financial viability:** no capital request, financial model, cash forecast, margin or runway is asserted. Keep external spend at `$0`; device, labor and support costs are unknown. C13 is not applicable to this no-funding MVP and must be revisited if a capital decision is proposed. C15 audience projections are deferred until an evidence-backed audience decision exists.

## Agent-Platform Readiness and Invocation Surface

| Dimension / surface | Current state | Boundary and next check |
|---|---|---|
| OS Status Surface | Not provided by this package | Agentic OS owns its lifecycle status; no product status route here |
| Agent Discovery Surface | No MCP/WebMCP metadata or tools | Defer until a host owner and typed discovery contract exist; discovery must remain `$0` token cost |
| Gateway Federation Contract | No gateway or federated tool surface | Not applicable to the current single-host library; reconsider only with multiple owned transports |
| `/` command route | Not implemented | No route owner or typed command contract |
| `#` semantic tag | Not implemented | No product semantic catalog |
| `@` binding | Not implemented | No binding target or principal contract |
| Browser / mobile | No database UI; preview is separate | Consumer host owns authenticated browser flow; no direct file access |
| Edge / multi-device | Not implemented | Requires separate data-residency, identity, conflict and zero-cost architecture decision |

The current Node module API is not a route register entry. No invocation route is declared or runtime-ready. If a route is added, its owner must place it in exactly one Invocation Register and include typed arguments, trust boundary, token cost and evidence.

### Readiness Gap Matrix

| Workstream | Local rung | Delivered rung | Gap | Priority | Exit criteria (VCC) |
|---|---|---|---|---|---|
| OS Status Surface | undocumented | undocumented | No product status route | none | Out of scope; reopen only for a named operator need |
| Agent Discovery Surface | undocumented | undocumented | No MCP/WebMCP metadata or tools | none | Typed, `$0` discovery VCC owned by the host |
| Gateway Federation Contract | undocumented | undocumented | No federated transport | none | Multiple owned transports and a route-compatibility VCC |
| Control-plane orchestration | undocumented | undocumented | No agent or spend-bearing route | none | Not applicable until an agent route is approved |
| Spend safety (tokens) | undocumented | undocumented | No product model call; no token ledger | none | `$0` runtime path or a hard-cap VCC before model use |
| Live harness proof | undocumented | undocumented | No harness exists | none | Not applicable until a typed AI component is scoped |
| Operator UI projection | undocumented | undocumented | Preview is not an administration UI; Sheets CSV exchange is workbook-only, with no Base-backed editor | none | Future host-mediated Sheets draft VCC after Base atomic batch and consumer evidence |

## C01-C16 Coverage Record

**Join:** `agentic-database-local-record-store@0.2.0` · **As of:** 2026-12-16 · **Owner:** Product function  
**0:** a near-built local database implementation exists; buyer pain, market, licensing of this repository, cost and distribution are uncertain.  
**1:** one same-host Base dataset is shared with revision conflict; VCC-01–04 pass locally, while human first-value TTV and buyer evidence remain open.

| Domain ID | Decision | Source section@revision | Evidence / gap | Owner | Next check / trigger |
|---|---|---|---|---|---|
| C01 Purpose, customer and pain | covered | PRD@0.2.0 | P-01 is explicitly unvalidated; target persona and workaround hypothesis recorded | Product function | Interview qualified host teams; record recent behavior and impact |
| C02 Market and timing | covered | GTM@0.2.0 | Segment/geography/timing stated as hypotheses; TAM/SAM/SOM unknown | Product function | Use independent bottom-up and top-down sources before any size claim |
| C03 Offer and alternatives | covered | GTM, ADR@0.2.0 | Free library is nearest path; `$1` voluntary sponsorship is hypothetical; alternatives listed | Product function | Owner-authorize an offer test |
| C04 Product and experience | covered | PRD, MVP@0.2.0 | Three-step/ten-minute target; mobile, browser and offline claims remain open | Product function | Timed clean-environment walkthrough and consumer UX check |
| C05 Architecture and data | covered | TAD, ADR@0.2.0 | Base/SQLite ownership, contracts, flows and local residency grounded at source revision | Engineering function | Recheck contracts on source change; run affected VCCs |
| C06 Quality, security and AI | covered | TAD@0.2.0 | Identity, conflict, recovery and unknown-schema cases stated; no AI component exists | Engineering function | Run local checks; obtain real host threat and recovery review |
| C07 Decisions and tradeoffs | covered | ADR-001@0.2.0 | Local SQLite/Base decision and alternatives, consequences and revisit trigger recorded | Product and engineering functions | Owner ratifies before expanding data topology |
| C08 Smallest validated slice | covered | MVP@0.2.0 | VCC-01–04 pass at `2e3e09a`; VCC-05 human TTV remains unproven | Product function | Measure the manual first-value path before claiming `runtime-ready` |
| C09 Acquisition through retention | covered | GTM@0.2.0 | Channel, sales, conversion and repeat use are unknown; free-first test proposed | Product function | Record a pre-registered experiment and results in its owner |
| C10 Business operations | covered | TAD, GTM@0.2.0 | Host owns support, backups, incidents and retention; capacity/SLA unknown | Operations function | Name operator, support window and incident path for a real host |
| C11 Organization and obligations | covered | Source Grounding, ADR@0.2.0 | This repository and its pins are MIT; jurisdiction, staffing and hiring triggers are unknown | Product/legal owner | Review obligations for a real dataset; name capacity/hiring trigger before support commitments |
| C12 Financial viability | covered | PRD, ADR, GTM@0.2.0 | No TCO, cash, margin or revenue value invented; local cost unknown; external spend target `$0` | Finance function | Source cost inputs before any projection or paid effect |
| C13 Capital and milestones | not-applicable | GTM@0.2.0 | No external capital ask or funding event is in scope; this is not a funding-readiness claim | Product owner | Review applicability when a funding decision is proposed |
| C14 ADLC execution | covered | Scope and Status, Roadmap@0.2.0 | Changes land through a pull request, a passing `check` and the shared release check; nothing is deployed | Delivery owner | Run only scoped document check; any source release follows its own exact gates |
| C15 Audience projections | deferred | GTM@0.2.0 | No deck, business plan or financial model; no audience decision or sourced claims | Product function | Revisit after customer, offer and cost evidence supports an audience decision |
| C16 Learning and next increment | covered | Roadmap, GTM@0.2.0 | Stop thresholds and successor triggers proposed; no experiment result observed | Product function | Register the hypothesis and experiment before the next observation |

**Coverage:** 16/16 domains dispositioned; 14/15 applicable domains covered; 1 deferred; 1 not applicable. Coverage is not readiness.  
**Local / delivered readiness:** `dev-proven` / `undocumented`; VCC-01–04 have satisfying local Evidence References, VCC-05 human TTV remains open, and no delivery proof exists.

## Planning Record

### 2026-12-28

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `agentic-database-local-record-store@0.2.0` | C: source at `2e3e09ae0ae051a88f3da762d880df89e7852f92`, public under MIT; VCC-01–04 pass, VCC-05 human TTV open; MSME Launch uses the private-file helpers · I: bring licence, publication, evidence, pins and the directory import up to date · D: Keep SQLite as SSOT and ADR-001's single-host boundary; hold private files under ADR-002. | R: Product Manager function · A: Product Manager function maintains the five-role record · O: MVP is locally `dev-proven`; source published, nothing deployed · check: 27 local tests, repository budgets and the hosted `check` | 2026-12-28 |

### 2026-12-16

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `agentic-database-local-record-store@0.1.0` | C: `agentic-database` source at `1f01f6d023f783e86300082f8147c4f4016169c9`; VCC-01–04 passed, VCC-05 human TTV open; Sheets remains workbook-only and Base `7a54ded04623886965d23806dfbe004c78456b04` lacks atomic batch · I: document the local record-store outcome and deferred CSV boundary · D: Keep SQLite as SSOT; require a future Sheets bridge to use host-authorized execute and a Base-owned atomic batch after evidence. | R: Product Manager function · A: Product Manager function maintains the five-role record · O: MVP is locally `dev-proven`; no source promotion or delivery proof · check: VCC-01–04 results, timed fixture note, C01-C16 and document budget | 2026-12-16 |
