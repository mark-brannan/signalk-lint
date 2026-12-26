# signalk-lint

A linter for Signal K server installations. It captures a snapshot of a boat's
configuration and checks it against deterministic rules.

The first part of this file is what the codebase *is*;
[Conventions](#conventions) is how to work in it.

## Architecture

Two stages, and the boundary between them is the whole design:

```text
collect(...)            -> Snapshot     // the only code that performs I/O
lint(snapshot, config)  -> LintResult   // pure, offline, deterministic
```

`LintResult` carries the `findings`, the `snapshot` they were derived from, and
the ids of rules `skipped` because they were configured `off` — a finding is
never handed over without the evidence base it came from. Individual rules
return `RuleFinding[]`; `lint()` stamps on the rule id, provenance, schema
version and resolved severity.

**A rule is a pure function of a `Snapshot`.** No I/O, no clock, no randomness,
no network, no live server. If a rule needs to know something, that something
must first be captured into the snapshot by a collector. This is what makes
rules testable against JSON fixtures, and what makes the whole tool work at
anchor with no internet — which is where boat problems actually get debugged.
Break it once and none of the rest holds.

```text
src/
  types.ts            Snapshot, Finding, Rule, Provenance -- the contracts
  collect/index.ts    the ONLY module that performs I/O; produces a Snapshot
                      (config files, plugin-config-data/, system + disk facts)
  lint.ts             pure: (Snapshot, LintConfig) -> LintResult; presets, severity
  rules/              one file per rule; rules/index.ts is the registry
  data/advisories.ts  GENERATED -- GitHub Advisory Database, bundled for offline use
  index.ts            Signal K plugin entry point: scheduling, HTTP routes
  cli.ts              standalone CLI
public/index.html     webapp: plain HTML/JS, no build step, no bundler
test/fixtures/        snapshots as JSON -- a rule's test data is a file
```

**To add a rule: write `src/rules/<name>.ts` exporting a `Rule`, add it to the
array in `rules/index.ts`, and add fixtures under `test/fixtures/`.** Nothing
else. That is deliberately the smallest possible unit of contribution, because
rules are where community knowledge about boats comes from.

### Surfaces

The plugin, the CLI and the webapp are surfaces over the same engine; none of
them contain judgement.

- **Plugin** (`src/index.ts`) — runs in-process, which is the reason it can see
  what it sees: the REST API shows the data model, but `settings.json`,
  `security.json` and `priorities.json` are only visible from inside. Exposes
  `/plugins/signalk-lint/{findings,snapshot,rules}`.
- **CLI** (`src/cli.ts`) — `--config-dir` captures and lints; `--snapshot` lints
  a snapshot captured elsewhere. The second mode is the point of the
  architecture: someone can send you a snapshot of a boat you have never seen
  and you can run the full rule set against it on your laptop. Exit codes: 0 no
  error findings, 1 at least one, 2 the check could not run at all — bad
  arguments, or a config directory that isn't there. **1 and 2 must stay
  distinct**: 1 is a verdict, 2 is the absence of one, and anything scripting
  this tool has to be able to tell "your boat has a problem" from "I never
  looked." CI pins the exact code for the missing-directory case.
- **Webapp** (`public/index.html`) — reads `/findings` and `/snapshot`. Not
  covered by any build, test or format step in this repo.
- **Library** — `src/index.ts` re-exports `collect`, `lint`, `hasErrors`,
  `PRESETS`, `rules` and the types, so other packages can consume the engine
  without going through the plugin. `package.json` also publishes `./rules` and
  `./types` as subpath exports.

## Non-obvious constraints

**A snapshot must stay safe to paste into a bug report, and two different
mechanisms keep it that way.** People will paste them into bug reports, so this
is the design's most load-bearing promise.

For the server's own files, the collector never carries the secret at all:
`securityFactsFrom` reduces `security.json` to counts and booleans, and
deliberately does not carry `secretKey`, user password hashes or device tokens
across. `SecurityFacts` in `types.ts` says so and means it.

For plugin config it cannot work that way — `plugin-config-data/*.json` is read
generically, because plugin-specific knowledge belongs in rules — so
`redactSecrets` replaces credential-shaped **values** on the way in, keeping
keys and structure. Both are pinned by tests that serialize a snapshot and
assert the secrets are absent.

**The second mechanism is a denylist, and that is a real limit, not a
formality**: plugin configs are third-party schemas nobody here controls, so no
list of key names can be complete, and a credential stored under an innocuous
key still gets through. Redaction shrinks the blast radius; it does not make a
snapshot provably clean. Say that to users rather than promising more.

Keys survive redaction on purpose: a rule may need to know a password *is set*
without knowing what it is — "MQTT configured with no TLS" is a finding someone
will want. The promise constrains rules either way: a rule that needs a
credential to reason is a rule that does not get written.
`plugin/venus-raw-device-instance` reads `useDeviceNames` and
`instanceMappings`, never a password, which is why redaction landed without
narrowing what any rule can see.

**A snapshot loaded from disk is reconciled at the boundary, not by rules.**
`--snapshot` is the mode the architecture exists for, and it is the one input
whose shape is not ours: it may predate a field the current rules read, or come
from a newer release. `parseSnapshot` in `src/snapshot.ts` fills fields added
since a capture was taken with `null` — which is already what "could not
determine" means everywhere else, and an old capture is exactly one that could
not determine them. This is not defensive decoration: `pluginConfig` arriving as
`undefined` rather than `null` crashed `plugin/venus-raw-device-instance`, which
guards correctly against `null`. A rule defending itself against malformed input
is a rule doing the loader's job. A snapshot from a *newer* schema is refused
outright rather than normalized, on the same grounds as everything else here —
a verdict reached without seeing what the capture recorded is worse than no
verdict.

**Every finding carries `Evidence`: a dotted path into the snapshot and the
value observed there.** Evidence is what separates a linter from a horoscope —
every finding must be able to show its work. A finding with no evidence, or
with a path that does not resolve in the snapshot it was produced from, is not
a finding.

**Provenance is where a rule's authority comes from, and there are four
values, not two.** `advisory` (a published CVE — not our judgement),
`documented` (stated in the Signal K specification or official docs),
`convention` (widespread community practice, not formally written down), and
`opinion` (ours, arguable in good faith). The distinction is surfaced to users
because the findings are argued differently. **A rule that asserts community
practice as though it were the specification is a defect**, not a wording
choice: `config/allow-readonly-non-loopback` is `convention` precisely because
nothing in the spec says it. Conflating the two is how a linter loses trust.

**`null` is a meaningful state, and what a rule owes it depends on what the
absence means.** Collectors are forgiving by design — a missing or unreadable
file yields `null`, never an exception, because half a snapshot is useful and a
crash is not. That pushes a judgement onto every rule, and the two answers are
both live in the current rule set:

- **Report it** when `null` means "something that could be dangerous is
  invisible to me". `server/known-vulnerability` emits a `warn` on an unknown
  server version, and `config/allow-readonly-non-loopback` emits one when
  `settings.json` is unreadable while `allow_readonly` is on — a security rule
  that goes quiet when it cannot see looks clean on a server that may be wide
  open, which is the worst failure mode available to it.
- **Stay silent** when `null` means "there is nothing here to evaluate".
  `hardware/unstable-serial-device-path` returns `[]` with no `settings.json`
  because absent settings are no evidence a serial connection exists at all;
  `plugin/venus-raw-device-instance` returns `[]` with no `pluginConfig`
  because the plugin is then not configured; `hardware/no-realtime-clock`
  returns `[]` when `hasRTC` is `null`, which means "not Linux, or could not
  determine" rather than "confirmed absent".

The test is whether the absence is itself suspicious, not whether the rule
happens to be about security. Note also that `{}` and `null` are different
facts for `sourcePriorities`: the file existing with nothing configured is a
real finding, absence is not.

**Rule ids are namespaced `<area>/<name>`, and the area names the part of the
installation the rule reasons about** — not the rule's severity, subject matter
or provenance. It is what a user disables by, and it maps onto the part of the
snapshot the rule reads. The four in use:

- `server/` — the signalk-server package itself (`server.version`)
- `config/` — the server's own config files (`server.settings`, `server.security`)
- `hardware/` — the machine and what is plugged into it (`server.system`, and
  the serial devices named in `settings.pipedProviders`)
- `plugin/` — a third-party plugin's saved config (`server.pluginConfig`)

New areas are fine when a rule genuinely reads a new part of the snapshot;
inventing one for a rule that reads `server.settings` is not.

**A plugin's id is the JSON filename under `plugin-config-data/`, which is not
always the npm package name.** `server.pluginConfig` is keyed by that filename —
`venus.json` is the id `venus`, though the package is `signalk-venus-plugin`.
Verify the id per plugin rather than deriving it from the package name; this has
already bitten. The collector reads the directory generically and keeps
plugin-specific knowledge in the rules, the same way `sourcePriorities` works, so
a rule that understands one plugin's config shape reaches in by id.

That kind of rule also carries a maintenance surface the others do not: it is
pinned to a third party's config schema, which can change in a release we do not
control, unlike our own reading of `settings.json`.
`plugin/venus-raw-device-instance` says so in its own header, and a new
`plugin/` rule should cite where in that plugin's source the behaviour was
verified.

**`SnapshotSource.kind` is `config-dir`, `plugin-runtime` or `fixture`, and
exists so a rule can tell.** Not every fact is capturable from every source —
the config directory does not contain the server version, so the CLI probes for
it or takes `--server-version` while the plugin reads `app.config.version`. No
rule reads `snapshot.source` today: every fact the current rules need is either
present under all three kinds or already nullable in a way the rule handles. A
rule that depends on something only one collector can supply must check the kind
and report that it could not evaluate, rather than firing on the absence.

**Advisory data ships with the code rather than being fetched at runtime.** A
boat at anchor has no internet, and a security rule that silently passes when
offline is worse than no rule at all. The cost is staleness, made visible by
`GENERATED_AT` and restated in every finding the rule emits.
`src/data/advisories.ts` is generated by `scripts/update-advisories.mjs` (which
needs `gh` authenticated) — never hand-edit it.

**`semver.satisfies` needs `includePrerelease` here.** Several Signal K
advisories were patched in betas (`< 2.24.0-beta.4`), and without the flag
semver refuses to match prerelease versions at all — the rule silently becomes a
no-op for anyone running one. `prerelease-server.json` exists to pin this.

**An explicit user severity override flattens a rule's own per-finding
weighting.** `lint()` resolves severity as `overrides[ruleId] ?? raw.severity ??
configured`, so `server/known-vulnerability` weights a critical CVE `error` and
a low one `info` by default, but a user who sets that rule to `info` gets every
finding at `info`. That is intentional — an explicit override wins — but it
means a rule cannot rely on its own weighting surviving configuration.

**Remediation is data that nothing executes.** The tool is read-only by design.
`Remediation` exists as a descriptor from day one so that an eventual write path
consumes something that has already shipped, been reviewed and been argued about
for a long time, rather than being invented late. In read-only mode it renders
as instructions a human follows. Do not add code that applies one.

**A linter that takes the server down has failed at its actual job.** The
plugin's `run()` catches everything and reports through `setPluginError`. Keep
it that way.

**Scheduling is provisional and the code says so.** The plugin runs once on
`start()` and then every `intervalMinutes` (default 60) on a plain
`setInterval` that resets on every plugin start or server restart; the webapp
renders the last completed run, and returns 503 until there has been one.
That is adequate only because every shipped rule reads static config files, or
host facts, that are complete at t=0. The `requiresLiveData` flag on `Rule` is declared and unset
on every shipped rule — it exists so a future scheduler has something to key
off. The open questions (boot-time false positives on paths that have not
arrived yet; findings that flap as the NMEA bus warms up) are written out in
full in the comment above the plugin factory in `src/index.ts`. Read it before
changing scheduling, and do not solve it speculatively.

## Formatting

No semicolons, two-space indent, single quotes — run `npm run format`
(prettier, configured in `.prettierrc`); `npm run format:check` verifies, and CI
runs it. Comments explain *why*, not what.

## Local development

```shell
npm ci && npm run format:check && npm run build && npm test
```

That is every CI check that can fail on your code, in CI's order — run it before
pushing and a red build is a surprise rather than the norm. CI then adds one
step this does not: an end-to-end smoke test of the built CLI, covered below.
Fast and fully offline: the whole suite
runs in well under a second, and nothing here needs a running Signal K server, a
network, or a boat. (No test count here on purpose — it went stale twice in this
file's first day, once when rules landed on main and once from a test added
three commits later. A number nobody can keep current is worse than the shape of
the claim, which is what actually matters: if the suite ever needs a server or a
minute, something has gone wrong.)

There is no ESLint in this repo. "Lint the code" means `npm run format:check`
plus `npm run build` (`tsc`) — the same two commands, which CI runs on both Node
22 and 24. `npm run format` fixes what `format:check` reports.

Four things that are easy to get wrong:

- **`tsc` typechecks `src/` only.** `tsconfig.json` sets `include:
  ["src/**/*.ts"]`, and vitest does not typecheck either, so a type error in
  `test/` is caught by neither `npm run build` nor `npm test`. Tests are
  strict-mode TypeScript by convention here, not by enforcement.
- **Prettier's globs cover `src/**/*.ts` and `test/**/*.ts` only.**
  `public/index.html` is neither formatted nor checked; match the surrounding
  style by hand.
- **`npm run lint:local` is not a code linter.** It builds and runs the CLI
  against a real Signal K installation — `$SIGNALK_NODE_CONFIG_DIR` if set,
  otherwise `~/.signalk`. Both halves match signalk-server's own resolution in
  `getConfigDirectory` (`src/config/config.ts`), which reads that variable and
  falls back to `$HOME/.signalk`. Worth knowing if a config directory ever turns
  up somewhere unexpected: upstream checks the **misspelled**
  `SIGNALK_NODE_CONDFIG_DIR` first, ahead of the correctly spelled one, and it is
  still there. It fails loudly if the path is missing:
  `assertConfigDir` in `src/config-dir.ts` validates the directory before
  anything reads it, because the collector's forgiving nulls would otherwise turn
  a wrong path into a clean run that exits 0. To point it at a config directory
  that mirrors a real boat, set the variable rather than editing the script.
- **The fastest way to exercise a change end to end is a fixture, not a
  server:** `node dist/cli.js --snapshot test/fixtures/vulnerable-server.json`.
  CI does exactly this as a smoke test, asserting a non-zero exit, to catch the
  case where a rule stops matching but the unit tests still pass because the CLI
  wiring is what broke.

To capture a snapshot from a real installation for later analysis:

```shell
node dist/cli.js --config-dir ~/.signalk --save-snapshot snap.json
```

`snapshot*.json` is gitignored. A snapshot carries a boat's configuration —
treat one from someone else's vessel as theirs. Credential-shaped values are
redacted on capture, but that is a denylist (see above), so skim one before
sharing rather than assuming it is clean.

## Releasing

`release-please` owns the version, the tag, and `CHANGELOG.md` — no one
edits `package.json`'s `version` by hand any more. A merge to `main` updates
a standing "chore: release" pull request; merging THAT pull request is the
release. `versioning: always-bump-patch` in `release-please-config.json`
pins every release to a patch bump of the current 0.x line regardless of
commit type, deliberate until Mark decides otherwise — same convention as
the other vended repos.

SQUASH-MERGE the release pull request: `main` requires linear history and
release-please's commits are unsigned. On merge, `release-please.yml` tags
and dispatches `publish.yml`, which verifies the tag matches
`package.json`, builds, tests, and publishes via npm OIDC trusted
publishing — no npm token exists on any developer machine or in CI.
`publish.yml` only runs via `workflow_dispatch`; there is no tag-push
trigger to race it.

This replaces the old `auto-version.yml` (hand-edit `package.json`'s
version, push to `main`, auto-tag-and-publish) — removed as part of
standardizing release tooling across the vended repos.

# Conventions

How to work in this repo.

## Scope

Follow YAGNI, DRY and KISS. Only make changes that were asked for or are clearly
necessary. A bug fix does not need the surrounding code cleaned up. A new rule
does not need a configuration knob.

Validate at the boundaries — a config file read off disk, a snapshot loaded from
JSON, a CLI argument — and trust internal code in between. Do not add error
handling for cases that cannot happen. Note that "the file is missing or
malformed" is a case that happens constantly and is already handled: collectors
return `null`. Do not add throws to that path.

**Verify before asserting.** Check the source, the running server, or the
project's own docs. Never infer behaviour from a config field name, a plugin's
title, or a type's shape and write it up as fact — this is a tool whose entire
value is being right about other people's configuration, and a rule built on a
guess about what a Signal K field means is worse than no rule. When a claim
cannot be verified, leave it out or raise it in conversation. A gap beats a
confident guess.

## The bar a new rule has to clear

**False positives are the failure mode for a linter.** A noisy linter gets
ignored entirely, and once ignored it costs more than the rule was ever worth —
including for the rules that were right. Every new rule is spending trust that
the whole tool shares.

So, before adding one:

- **Name the configuration that legitimately looks like this and must not
  fire.** If you cannot, you do not yet understand the rule. Frequently the
  answer is that neither half of the condition is a problem alone, which is why
  a real rule ends up a conjunction: `config/allow-readonly-non-loopback` fires
  on `allow_readonly` **and** a non-loopback binding, because unauthenticated
  read access is entirely reasonable alone at anchor, and a network binding is
  the normal case on every boat with a chartplotter.
- **Prefer a check that can only fail in the safe direction.**
  `hardware/no-realtime-clock` compares the captured clock against
  `GENERATED_AT` — a moment this build provably post-dates — so it can miss a
  wrong clock but can never accuse a correct one. Where a threshold has to be
  picked, pick the one whose errors are silence rather than noise.
- **Check the outcome, not the mechanism.** The same rule deliberately does not
  look for an RTC plugin: NTP, a GPS-time plugin, or something we have never
  heard of all fix the clock, and flagging someone who fixed it a different way
  is worse than saying nothing.
- **Write the fixture that must stay clean** before the one that must fire.
  Both belong in the rule's tests.
- **Set `provenance` honestly**, per the four values above. Claiming
  `documented` for something the spec does not say is a defect, not a wording
  choice.
- **Decide what the rule does when it cannot see.** Silently returning `[]` on a
  `null` is only correct when absence genuinely means "fine" — as it does when
  `security.json` is missing, since the server defaults do not include
  `allow_readonly`. Everywhere else, report that the check did not run.
- **Say why it matters on a boat.** `detail` is read by someone standing in an
  engine room, not by a security auditor. The finding has to be actionable
  there.

A rule that is right but unactionable is still a bad rule. If the answer to
"what do I do about this" is nothing, do not ship it.

Presets are how people who disagree with our defaults — a charter operation and
a solo cruiser have genuinely different obligations, and both are arguing in
good faith — encode that as configuration rather than as an argument in the
issue tracker. Reach for a preset before reaching for a softer default.

## Comments and docs

Comments explain **why**, never what. No echo comments restating the line below
them. The existing comments in `src/types.ts`, `src/lint.ts` and the rules carry
the reasoning behind the design; when you change one of those decisions, change
the comment in the same commit rather than leaving it to contradict the code.

Documentation describes the current state, not how it got there. No version
archaeology in source, in the README, or in these two files.

An open design question is worth writing down where the decision will be made —
the scheduling comment in `src/index.ts` is the model. Write out what is
unresolved and why solving it now would be premature, not a `TODO`.

## Type safety

`tsconfig.json` sets `strict: true`. Keep it there. No `any` in new code; prefer
narrowing to casting.

Where a cast is genuinely unavoidable — the Signal K `app` object carries more
than `@signalk/server-api` types admit — reach for it narrowly and say why.
`ServerInternals` in `src/index.ts` is the pattern: declare the one property you
need, not the whole untyped surface.

Note that `tsc` does not typecheck `test/` (see
[Local development](#local-development)). Write tests as if it did.
it did.

## Tests

All new code needs tests. Assert behaviour — findings, severities, evidence
paths, evidence values, exit codes, error codes — never prose. A finding's
`title` and `detail`, and the text of an error message, all get rewritten; a
test that pins their wording breaks for a reason that is not a regression.

The corollary is a design obligation, not just a testing one: **when code has
two failure modes a caller should be able to tell apart, the distinction has to
live somewhere other than the message.** `ConfigDirError` in
`src/config-dir.ts` carries a `code` for exactly this reason, so its tests
assert `'missing'` versus `'not-a-directory'` rather than matching English.

- **A rule's test data is a fixture file**, a whole `Snapshot` under
  `test/fixtures/`, not an object built inline. Fixtures are readable by someone
  who wants to know what configuration this rule cares about, and they are what
  a bug report can be turned into.
- **Every rule gets a purity test.** `expect(rule.evaluate(s)).toEqual(
  rule.evaluate(s))` — cheap, and it catches a rule that has quietly acquired
  state or a clock.
- **Every rule gets a must-not-fire test**, not just a must-fire one.
- **Test the cannot-evaluate path.** A rule that silently passes on a `null` is
  the specific bug this project cares most about not shipping.
- Tests run with no network and no server. Keep it that way; a rule that needs
  either is a rule whose facts belong in a collector.

## Generated files

`src/data/advisories.ts` is generated by `npm run update-advisories`. Never
hand-edit it, and do not commit a regeneration alongside unrelated work — the
diff is large and buries everything else. It is its own commit.

## Commits

Conventional format: `<type>(<scope>): <subject>`, where type is one of
`feat|fix|docs|style|refactor|test|chore|perf`. Subject in the imperative, 50
characters or fewer, no trailing period. Body wrapped at 72, explaining what and
why. One-liners are fine for small changes.

One logical change per commit. Split unrelated work. Amend a correction into the
commit it belongs to rather than stacking "fix typo" on top — history should
read as intentional steps.

**Always commit with an explicit pathspec: `git commit -m "..." -- path1
path2`.** Plain `git commit` commits the whole index, not the files you meant
to stage, so anything another session staged in between rides along under your
message. Checking `git status` first does not close this — it is an observation,
not a constraint. The pathspec form removes the race instead of watching for it.

Never `git add -A` or `git add .`.

## Pull requests

- Branch from latest `main`
- `npm run format:check`, `npm run build` and `npm test` must pass
- One logical change per PR. A refactor and a behaviour change are two PRs.
- Title as if it were the release note, because it becomes one
- Description: motivation and approach, not mechanics — the diff shows what
  changed. For a new rule, state what it fires on and what it deliberately does
  not.
- Call out breaking changes to `Snapshot` or `Finding` explicitly, and bump the
  corresponding `SCHEMA_VERSION` in `src/types.ts` in the same PR. Consumers
  check those before trusting fields.
- Reference issues with `closes` / `fixes` / `resolves`
- Rebase onto `main`; never merge `main` into the branch

If a request arrives that is outside the current PR's topic, say so and propose
a separate PR rather than quietly folding it in.
