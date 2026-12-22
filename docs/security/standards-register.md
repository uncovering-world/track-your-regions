# Security standards register

Which OWASP standards and risk lists the product and its delivery are held to, beside
[ASVS 5.0 Level 2](SECURITY.md), and why each of the others is not (#1058, Epic #1057).
The editions and versions below were read from OWASP's own pages on 2026-12-13.

## The rule a verdict follows

- **Adopt** when what the standard checks exists in the product or its delivery today, or
  an open issue or [`docs/vision/vision.md`](../vision/vision.md) plans it. A planned
  surface's standard is adopted now, and its requirements are written onto that surface's
  Epic or first slice, so the surface is built to it rather than audited after.
- **Not adopted** when nothing exists or is planned that it checks, or when ASVS Level 2
  already checks the same thing. The row names the issue or the ASVS chapter that decides
  it.
- **The level**, where a standard has levels, is the one that matches ASVS Level 2's risk:
  a product that holds personal data (accounts, the places a traveller has been) and no
  payment or health data.
- **A gap** an adopted standard finds is filed as an issue at Low priority, and the
  maintainer orders them.

The maintainer set this rule on 2026-11-16, on #1058.

## The register

| Standard | Edition | Verdict | Surface | Level | Where it is held |
|---|---|---|---|---|---|
| [ASVS](https://asvs.owasp.org/) | 5.0.0 (2025-05-30) | adopted | the web application: backend, frontend, cv-python | Level 2 | [`asvs-checklist.yaml`](asvs-checklist.yaml), [SECURITY.md](SECURITY.md) |
| [Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/) | 2026 | adopted | the product's language-model calls in `backend/src/services/ai/` | none (a risk list) | [`llm-checklist.yaml`](llm-checklist.yaml), [`llm-threat-model.md`](llm-threat-model.md) (#1059) |
| [AISVS](https://owasp.org/www-project-artificial-intelligence-security-verification-standard-aisvs-docs/) | 1.0 | the maintainer's call, open | the same model calls | L1–L3, to be chosen | #2922 |
| [Top 10 for Agentic Applications](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/) | 2026 (2025-12-09) | adopted | the review bots in `.github/workflows/claude-*.yml`, the coding sessions and the skills in `.claude/skills/` | none (a risk list) | [`agentic-checklist.yaml`](agentic-checklist.yaml), [ADR-0249](../decisions/0249-the-agents-are-held-to-the-owasp-agentic-top-10-and-the-agent-control-standard-waits.md) (#1060) |
| [Agent Control Standard](https://github.com/GenAI-Security-Project/agent-control-standard) | 0.1.6 (announced 2026-09-01) | not now | the coding sessions | ACS-Core, when revisited | [ADR-0249](../decisions/0249-the-agents-are-held-to-the-owasp-agentic-top-10-and-the-agent-control-standard-waits.md) decision 4 |
| [API Security Top 10](https://owasp.org/www-project-api-security/) | 2023 | adopted | the REST API under `/api`, `/health` and `/images` beside it, the Martin tile server, the CV service, and the native apps' client (#1182) | none (a risk list) | [`api-checklist.yaml`](api-checklist.yaml) (#3011) |
| [Top 10 CI/CD Security Risks](https://owasp.org/www-project-top-10-ci-cd-security-risks/) | CICD-SEC-1 to 10 | adopted | `.github/workflows/`, the DCO check, CodeQL's default setup, the secrets CI holds, Dependabot, branch protection | none (a risk list) | [`cicd-checklist.yaml`](cicd-checklist.yaml) (#3012) |
| [Docker Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html), with the NodeJS Docker Cheat Sheet | current | adopted | every image `docker-compose.yml` builds or pulls | none (OWASP has no container verification standard) | [`container-checklist.yaml`](container-checklist.yaml) (#3013) |
| [SCVS](https://scvs.owasp.org/) | 1.0 (2020-06-25) | adopted | npm and pip dependencies, the lockfiles, the base images, the Actions | Level 2 | [`scvs-checklist.yaml`](scvs-checklist.yaml) (#3014) |
| [CycloneDX](https://owasp.org/www-project-cyclonedx/) | ECMA-424 | adopted as SCVS's SBOM format | what each image we build holds | — | CI's image scan for all five, `npm run security:sbom` for all but the database loader's (#3014) |
| [SAMM](https://owaspsamm.org/model/) | 2.0 | adopted | the development process | a target maturity per practice, set by the maintainer | #3015 |
| [MASVS](https://mas.owasp.org/MASVS/) | 2.1.0 | adopted for a planned surface | the native iOS and Android apps (#1182) | MAS-L1 with MASVS-PRIVACY | Written onto #1182: its first slice carries the checklist |
| [Top 10 Proactive Controls](https://top10proactive.owasp.org/) | 2024 | not adopted: ASVS L2 checks the same | developer guidance (C1–C10) | — | Each control is a chapter ASVS 5.0 verifies |
| [Cheat Sheet Series](https://cheatsheetseries.owasp.org/) (other sheets) | current | not adopted as a standard: ASVS L2 checks the same | references for how to meet a requirement | — | Read where an ASVS row or an adopted checklist points at a sheet |

## Why each verdict

- **ASVS 5.0 Level 2** is the application's standard since the project's first audit. Level 1
  is mandatory, Level 2 expected, Level 3 tracked.
- **Top 10 for LLM Applications 2026.** The product calls a language model to extract a region
  hierarchy, match images and geocode. Adopted by #1059 before this survey. The survey
  confirms it, at the 2026 edition, which is the current one.
- **AISVS 1.0** checks the same calls with levels. Whether to adopt it, and at which level, is
  #2922, the maintainer's call. AISVS's own page names L2 as the level for production systems
  that hold personal data.
- **Top 10 for Agentic Applications 2026.** Agents write and review this repository's code.
  Adopted by #1060 and ADR-0249. Confirmed here.
- **Agent Control Standard.** A wire specification for a guardian that inspects each of an
  agent's hooks, at release 0.1.6. ADR-0249 decision 4 already decided it is not adopted now
  (the maintainer, 2026-12-09), and this register follows it. **What changes it:** ACS leaving
  0.1, or #2898 and #2899 landing. It is then revisited for the coding sessions alone, at
  ACS-Core.
- **API Security Top 10 2023.** The API is the product's whole surface, it serves anonymous
  reads, and a native client is planned. ASVS L2 checks most of the list:
  - API1 and API5 are V8;
  - API6, unrestricted access to sensitive business flows, is V2, its business-logic and anti-automation requirements;
  - API2 is V6 and V7;
  - API3 is V8;
  - API7 is V1 and V15;
  - API8 is V13.

  ASVS is thin on three items, which are real here. API4 is resource consumption on the
  anonymous reads and tiles. API9 is the inventory beyond the OpenAPI document: Martin,
  cv-python, the development switches. API10 is the unsafe consumption of the outside services
  in [`docs/tech/external-services.md`](../tech/external-services.md). The checklist audits these
  three against the code and points at ASVS where ASVS already checks an item.
- **Top 10 CI/CD Security Risks.** The pipeline builds, reviews and merges every change,
  and ASVS checks none of it. The review bots' rows stay in the agentic checklist, and the
  CI/CD list refers to them.
- **Docker Security Cheat Sheet.** The stack is a set of images, and OWASP has no
  verification standard for containers, so the cheat sheet's rules are the checks, each audited
  per image.
- **SCVS 1.0 Level 2.** ASVS 5.0 V15.1.1, V15.1.2 and V15.2.1 ask for remediation time frames
  and an inventory. SCVS says what the inventory holds and how provenance is checked. Level 2
  matches ASVS L2.
- **SAMM 2.0.** It is the one OWASP model of the process rather than the product. The process
  here has many parts: gates, review bots, ADRs, threat models, queues. SAMM says where it is
  mature. The target maturity per practice is the maintainer's to set, which is why #3015 is a
  Pair issue.
- **MASVS 2.1.** The native apps are planned (#1182, `docs/vision/vision.md` § Mobile Apps).
  By the rule, their standard is adopted now and written onto their Epic. The profile is
  MAS-L1, the standard security baseline, plus the privacy controls of MASVS-PRIVACY, since
  an app would hold a traveller's visits and may read the phone's location (#1167). MAS-L2,
  defence in depth, is for apps that hold data whose loss does direct harm, such as banking or
  health apps, and that is not this product's data.
- **Top 10 Proactive Controls 2024 and the other cheat sheets** guide how to write secure code.
  Each proactive control is a chapter ASVS 5.0 verifies, so adopting them would check the same
  thing twice.

Noted for reference, not adopted: NIST AI RMF and MITRE ATLAS, which the GenAI Security
Project maps its lists to.

## How a checklist is read

Each adopted standard's checklist lives in this folder beside `asvs-checklist.yaml`. Its status
values are `pass | partial | fail | n/a | not-checked`, and a `fail` or `partial` names the
issue that owns it. [SECURITY.md § The checklists, and the paths each covers](SECURITY.md#the-checklists-and-the-paths-each-covers)
says which checklist a change reaches and which are still owed. `/security-audit`,
`/security-check` and `/security-review` read every checklist from that table (#1061).

A new edition of a standard, or a new standard OWASP publishes, is a new row here, with its
verdict under the same rule.
