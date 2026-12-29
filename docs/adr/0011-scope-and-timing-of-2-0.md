# ADR 0011: Support drizzle-orm 1.x in 2.0, with Node.js 24 and cubrid-client 2

- **Status:** Accepted
- **Date:** 2026-12-28 (proposed)
- **Accepted:** 2026-12-29 by maintainer yeongseon, recorded in PR #352
- **Decision scope:** the breaking changes of `drizzle-cubrid` 2.0, when the work starts, and its release order with cubrid-client 2.0
- **Issue:** [#342](https://github.com/cubrid-lab/drizzle-cubrid/issues/342)
- **Prerequisites:** [ADR 0001](0001-release-governance.md) (SemVer), [ADR 0006](0006-node-18-support-through-1x.md) (Node 18 stays through 1.x), [ADR 0007](0007-drizzle-extension-boundary.md) (Drizzle modules and version range)

## Context

The 1.x line keeps `drizzle-orm >=0.44.1 <0.46.0`, `cubrid-client >=1.7.1 <2.0.0`
and `engines.node >=18`. 1.0.0 itself is not released yet: on 2026-12-28 npm
`latest` of `drizzle-cubrid` is 0.4.0 and
[Release PR #322](https://github.com/cubrid-lab/drizzle-cubrid/pull/322) is open.

**drizzle-orm 1.0 is a release candidate.** On 2026-12-28 npm `latest` of
`drizzle-orm` is 0.45.4 and the newest 1.0 version is `1.0.0-rc.6` of 2026-11-20.

**The port is a rewrite of three layers, not a wider peer range.**
[#341](https://github.com/cubrid-lab/drizzle-cubrid/issues/341) measured `main`
on `1.0.0-rc.6`:

- `npm run typecheck` fails with 260 errors in `src/native/`.
- The live CUBRID 11.4 suite does not load. With three load errors patched in a
  scratch clone, 49 of 171 tests fail; on 0.45.4 all 171 pass.
- The candidate sets `mapFromDriverValue` and `mapToDriverValue` as instance
  fields on `Column`. They hide the methods that our column classes override, so
  values pass without their codecs and no error is raised.
- Column, table and relational code all need rework.

**Node 18 and drizzle-orm 1.x do not go together.** `1.0.0-rc.6` declares
`engines.node` `^20.19.0 || >=22.12.0`. ADR 0006 allows a higher minimum no
earlier than 2.0.0 and only with a reviewed ADR; this is that ADR. In the
[Node.js release schedule](https://github.com/nodejs/Release/blob/main/schedule.json),
Node 20 reached its end of life on 2026-04-30, Node 22 reaches it on 2027-04-30
and Node 24 on 2028-04-30.

**cubrid-client plans the same step.** Its
[2.0 plan](https://github.com/cubrid-lab/cubrid-client/blob/main/ROADMAP.md#20-plan)
([cubrid-client#390](https://github.com/cubrid-lab/cubrid-client/issues/390))
proposes Node 24 as the minimum and UTC as the default for DATE, TIME, TIMESTAMP
and DATETIME
([cubrid-client ADR 0010](https://github.com/cubrid-lab/cubrid-client/blob/main/docs/adr/0010-utc-temporal-default-in-2-0.md)).
The native date and time columns here already read the stored value as UTC and
refuse a client that decodes in a local zone other than UTC
([Date and time](../NATIVE_API.md#date-and-time), `src/native/timezone.ts`).

## Decision

1. **2.0 has three breaking changes:**
   - it supports drizzle-orm 1.x;
   - it requires Node.js 24 or later (`engines.node >=24`);
   - it requires `cubrid-client ^2`, including the UTC default.

   Any other breaking change needs its own accepted ADR before it joins 2.0.
2. **1.x does not change.** Every 1.x release keeps Node 18 (ADR 0006), the
   drizzle-orm range `>=0.44.1 <0.46.0` and `cubrid-client <2.0.0`.
3. **Work starts when drizzle-orm 1.0 is stable**, that is, when npm `latest` of
   `drizzle-orm` is a 1.x version. The first step is to repeat the measurement
   of #341 on that version. drizzle-cubrid 1.0.0 is released before that.
4. **Release order:** cubrid-client 2.0.0 is published first. drizzle-cubrid 2.0.0
   follows and is tested against the published version. One migration guide
   covers both packages.
5. **The peer range of drizzle-orm stays bounded.** The exact range is set from
   the versions that pass the type, unit and live tests, as ADR 0007 decision 5
   asks for each new minor.

Not decided here, because the stable 1.0 can still differ from the candidate:

- whether 2.x also keeps drizzle-orm 0.45.x. The size of the port makes one
  source for both unlikely;
- which Drizzle internals the port needs. ADR 0007 decision 2 lists the allowed
  ones, so a change needs a new ADR that amends it;
- how long 1.x gets fixes after 2.0.0.

## Alternatives considered

- **Start now, on the release candidate.** The work could be ready on the day of
  the stable release. Not chosen: the final API can still change, and then parts
  of the port would be done twice.
- **Widen the 1.x peer range to drizzle-orm 1.x.** Rejected: the measurement
  shows breaks in columns, tables and relational queries, and the candidate does
  not support Node 18, which 1.x promises.
- **Minimum Node 22.** `1.0.0-rc.6` allows it from 22.12. Not recommended: Node 22 reaches its end of life on 2027-04-30, and the minimum
  would differ from cubrid-client 2.x.
- **Keep `cubrid-client >=1.7.1` and add 2.x.** Rejected: both temporal defaults
  and both Node.js minimums would need live tests for one release line.
- **Release before cubrid-client 2.0.** Rejected: 2.0 could then not require
  `cubrid-client ^2`, and requiring it later is another breaking change.

## Consequences and trade-offs

- Users who need drizzle-orm 1.x wait for its stable release and for the port.
  Users on Node 18, 20 or 22 stay on 1.x.
- With cubrid-client 2, a client that sets no `timezone` decodes in UTC, so date
  and time columns work on every host without the `timezone: 'utc'` option. A
  client with `timezone: 'local'` is still refused on a host that is not on UTC.
  The adapter needs a change for this: `src/native/timezone.ts` takes a
  `CubridClient` or `CubridPool` without `timezone` for a local-zone client, the
  default of cubrid-client 1.x, and would refuse the client on such a host.
- The date of 2.0 depends on two other packages.
- The Node 18 consumer lane stays for 1.x only.

## Verification / acceptance criteria

- [x] A maintainer accepts this ADR explicitly, recorded in this file. (2026-12-29, PR #352.)
- [ ] npm `latest` of `drizzle-orm` is a 1.x version, and the measurement of #341
  is repeated on it before the port starts.
- [ ] A test fails when a column codec is skipped, in both directions, so that a
  bypass such as the one in `1.0.0-rc.6` cannot pass unnoticed.
- [ ] The full live suite passes on CUBRID 11.4 and 11.2 with drizzle-orm 1.x and
  the published cubrid-client 2.0.0.
- [ ] A live test reads date and time columns with a client that sets no `timezone`,
  in a process whose zone is not UTC.
- [ ] The packed ESM and CommonJS files pass the consumer tests on Node 24.
- [ ] The migration guide covers both packages, and
  [COMPATIBILITY.md](../COMPATIBILITY.md) has the new ranges.

## References

- [Roadmap: 2.0 plan](../../ROADMAP.md#20-plan-not-started)
- [#341](https://github.com/cubrid-lab/drizzle-cubrid/issues/341) (measurement on `1.0.0-rc.6`), [#342](https://github.com/cubrid-lab/drizzle-cubrid/issues/342) (this decision)
- [cubrid-client#390](https://github.com/cubrid-lab/cubrid-client/issues/390) (scope and timing of cubrid-client 2.0)
