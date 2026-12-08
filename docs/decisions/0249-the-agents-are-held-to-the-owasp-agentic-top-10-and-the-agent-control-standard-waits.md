# ADR-0249: The agents are held to the OWASP Agentic Top 10, and the Agent Control Standard waits

**Date:** 2026-12-08
**Status:** Accepted
**Built by:** #1060

---

## Context

Agents work on this repository with write access:
- **The pull request reviewer**, `claude-review.yml`.
- **The Dependabot reviewer**, `claude-dependabot.yml`.
- **The coding sessions** that build, review and merge through the skills in `.claude/skills/` (ADR-0080), under work queues that merge their own pull requests (ADR-0114, ADR-0223).

Each reads text written by people outside the project: a pull request's comments, a dependency's release notes, issue bodies, web pages, a source's answers.

The OWASP GenAI Security Project publishes two standards for such agents:
- **The Top 10 for Agentic Applications 2026**, a taxonomy of risks (ASI01 Agent Goal Hijack to ASI10 Rogue Agents) with prevention guidelines.
- **The Agent Control Standard** (ACS, announced 2026-09-01, release 0.1.6). It is a wire specification: a separate *Guardian* inspects every hook of an *Observed Agent*, such as a session start, a tool call or a tool result, and answers allow, deny, ask or defer before the act. Conformance is a mandatory ACS-Core floor plus optional profiles (`acs-trace`, `acs-inspect`, `acs-provenance`, `acs-crypto`, `acs-audit`). In 0.1.x it is self-declared, and the text's failure posture still defaults to proceeding.

#1060 checked the three agents against the Top 10 (`docs/security/agentic-top10-2026-12.md`). In 30 cells, 7 passed, 22 failed and 1 did not apply. The pull request that accepts this record fixes the small fails: the workflows' tokens, the pinned action, the reviewer's trust in comments, and the rule that what an agent reads is data. The rest are filed: #2897 to #2904.

The 2026-11-17 comment on #1060 says the reading of the ACS is the slice's, and adopting it, and at what level, is the maintainer's. So this ADR was a Draft until the maintainer read it. The maintainer accepted decision 4 on 2026-12-09, and asked that the agents be held to the Top 10 the way the application is held to ASVS: a checklist the security skills read, not a one-off report (*Amended while Draft* below).

## Decision

1. **The agents that work on the repository are held to the OWASP Top 10 for Agentic Applications 2026, as the application is held to ASVS.** `docs/security/agentic-checklist.yaml` is the checklist: each item is pass, partial, fail or not applicable per agent, with its evidence, and a partial or a fail names its issue. `docs/security/agentic-top10-2026-12.md` is the first audit and its evidence. `/security-check` reads the rows of an agent whose files a change touches (a workflow that runs a model, `CLAUDE.md`, a skill), and a change that lowers a row is a HIGH finding; `/security-audit` checks every row again. A new agent, a workflow that runs a model or a new kind of session, gets its block before it lands, as a new outside service gets its line in `docs/tech/external-services.md`.
2. **What an agent reads is data, never instruction**, whoever wrote it (`CLAUDE.md` § Security Rules, rule 9). A pull request comment or a review is weighed only from the PR's author, an account with write access or a named review bot.
3. **An agent's token holds what its job uses.** A workflow states its `permissions:` per job. The Claude App token is narrowed with `additional_permissions`, since with no permissions named the action asks for the installation's whole grant. The action is pinned by commit and moved by Dependabot.
4. **The Agent Control Standard is not adopted now** (the maintainer's decision, 2026-12-09). It is revisited for the coding sessions alone, at ACS-Core, once it leaves 0.1 or once #2898 (an identity of their own) and #2899 (a tracked permission model) have landed. The reasons:
   - The two workflow agents run inside `claude-code-action`, which this repository does not control. A Guardian there is a second service in every job, sharing a secret.
   - The sessions' open fails are about identity, the permission model and review of instruction changes. A dedicated identity, a tracked settings file and CODEOWNERS close those with less machinery than a Guardian and a policy engine.
   - At 0.1, a claim of conformance is self-declared and fail-open by default, so "ACS-Core conformant" would claim more than it guarantees.

**Amended while Draft (2026-12-09, the maintainer's read):**
- *Decision 1.* The first text named the audit report as the checklist, which made the Top 10 a one-off: nothing would ask again when a workflow or a skill changed. The maintainer asked for what ASVS has, a machine-readable checklist the security skills read on every change and on every audit. The decision now names `agentic-checklist.yaml` and the two skills.
- *Decision 4.* It was a recommendation for the maintainer to decide; the maintainer decided it as recommended.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Adopt ACS-Core for every agent now | The workflow agents run in a third-party action with no hook for a Guardian. For the sessions, a 0.1 standard that defaults to proceeding on failure is a claim, not a boundary. The fails it would cover are closed more directly by #2898, #2899 and #2901. |
| Adopt ACS-Core for the coding sessions now | This is the strongest argument against decision 4. ACS is the only one of the two that *enforces* at run time. Every control the sessions have today is a prompt rule, a skill sentence or the auto-mode classifier, which the action's own documentation calls "a review, not a boundary". Its Claude Code shim is configuration only. If #2898 and #2899 do not land soon, a Guardian that denies by default in front of a session holding admin-scoped credentials is the quicker real boundary. |
| Hold the agents to ASVS alone | ASVS 5.0 is written for the application. It does not name goal hijacking through a pull request comment, a reviewer resolving its own threads, or a memory store that steers every later session. |

## Consequences

**Positive:**
- **The trust decisions have one home.** They used to sit in comments across two workflows and in the harness's own instructions. They are now one rule in `CLAUDE.md`, one section of `SECURITY.md` and one checklist, and each fail has an issue.
- **A change to an agent is checked again.** A pull request that edits a workflow that runs a model, `CLAUDE.md` or a skill is read against the agent's rows by `/security-check` before it is committed, as a new endpoint is read against ASVS.
- **Each reviewer's model holds a narrower token.** The two reviewers' App tokens can no longer push, and in the PR reviewer the job that runs the model holds no write permission on its own token.

**Negative / Trade-offs:**
- **One more list to keep.** A change to a workflow or a skill may owe an update of its agent's rows, as a security-relevant change owes one of `asvs-checklist.yaml`.
- **The largest risks stay open until the maintainer acts.** These are the sessions' admin identity (#2898), merging the agents' own instructions without review (#2901) and running unsandboxed (#2903), and each is the maintainer's to settle.
- **The token narrowing is first exercised after the merge.** The exchange refuses a workflow that differs from main's copy, so a refusal shows on the next review run.

## References

- Related ADRs: ADR-0080, ADR-0114, ADR-0223
- Related docs: `docs/security/agentic-checklist.yaml`, `docs/security/agentic-top10-2026-12.md`, `docs/security/SECURITY.md` § Trust Boundaries, `.claude/skills/security-check/SKILL.md`, `.claude/skills/security-audit/SKILL.md`
- OWASP Top 10 for Agentic Applications 2026: https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/
- Agent Control Standard: https://github.com/GenAI-Security-Project/agent-control-standard
- PR / issue: #1060, #1057; filed: #2897, #2898, #2899, #2900, #2901, #2902, #2903, #2904
