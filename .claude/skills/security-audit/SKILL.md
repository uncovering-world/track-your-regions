---
name: security-audit
description: "Security Audit (OWASP ASVS 5.0): Run a security audit of the codebase against OWASP ASVS 5.0 requirements, and of the agents that work on it against the OWASP Top 10 for Agentic Applications."
---

# Security Audit (OWASP ASVS 5.0)

Run a security audit of the codebase against OWASP ASVS 5.0 requirements, and of the agents that work on it against the OWASP Top 10 for Agentic Applications (ADR-0249).

## Instructions

1. Read `/docs/security/SECURITY.md` for the application security profile
2. Read `/docs/security/asvs-checklist.yaml` for current verification status
3. Scan the codebase systematically by ASVS chapter (focus on chapters listed in SECURITY.md)
4. For each requirement, check if the codebase satisfies it
5. Update `asvs-checklist.yaml` with findings
6. Read `/docs/security/agentic-checklist.yaml` and check every row again: each of the three agents against each item of the OWASP Top 10 for Agentic Applications (ADR-0249), as § Agents below says
7. Update `agentic-checklist.yaml` with findings, its `meta` with the date and the counts
8. Read `/docs/security/llm-checklist.yaml` and check every row again against the model calls in `llm-threat-model.md` (OWASP Top 10 for LLM Applications 2026, #1059); a model call the code makes with no row there is a finding. Update its rows and its `meta` as step 7 does
9. Generate a report at `/docs/security/audit-YYYY-MM-DD.md`, with the agents' results as a chapter of their own

## Audit Focus Areas

### Authentication (V6)
- Check password handling: hashing algorithm, min length enforcement, common password check
- Check OAuth/OIDC implementation: token validation, state parameter
- Check rate limiting on login/registration endpoints
- Check for credential exposure in logs or error messages

### Authorization (V8)
- Check every API endpoint for auth middleware
- Look for IDOR vulnerabilities (user A accessing user B's data)
- Check role-based access: regular user vs curator vs admin
- Verify curator scope enforcement (global, source, region)

### Self-contained Tokens / JWT (V9)
- Verify JWT algorithm allowlist (no 'None' algorithm accepted)
- Check token expiration validation (exp, nbf claims)
- Verify key material comes from trusted source (not token headers)
- Check if token type (access vs refresh) is validated

### Web Frontend Security (V3)
- Check HSTS configuration and max-age
- Verify CSP headers (Helmet defaults)
- Check CSRF protection strategy (JWT in Auth header vs cookies)
- Verify content rendering safety (React auto-escaping)

### Input Handling (V1 + V2)
- Check all database queries for parameterization (no string concatenation)
- Check experience data pipeline (external API data rendered in UI)
- Check URL construction (especially for external API calls to Wikidata, Wikimedia)
- Check for XSS in rendered experience names, descriptions, user names

### Data Protection (V14)
- Check what's stored in localStorage/sessionStorage
- Check API responses for over-exposure of user data
- Check if travel/visit data is properly access-controlled

### Configuration (V13)
- Scan for hardcoded secrets, API keys, database credentials
- Check .env handling and .gitignore
- Check error handling doesn't leak stack traces

### File Handling (V5)
- Check image download validation (content-type, path sanitization) — Node side
- Check file storage path construction
- Check that downloaded files aren't in executable paths
- **cv-python multipart uploads**: each `UploadFile` parameter (`/pipeline/phase1`, `/pipeline/phase2`, `/pipeline/match`) must enforce: (1) max body size via the ASGI `BodySizeLimitMiddleware` in `cv-python/app/middleware.py` (`CV_MAX_BODY_BYTES`, default 100 MB) — uvicorn has no equivalent CLI flag; deployment may add a reverse-proxy `client_max_body_size` cap in front, (2) image-format allowlist before `cv2.imdecode`, (3) null-check on `cv2.imdecode` return (handled by `decode_image()` raising `InvalidImageBytes`), (4) bounded width/height after decode

### API Security (V4)
- Check CORS configuration
- Check rate limiting (if present)
- Check request size limits
- Verify Content-Type header matches response body
- **cv-python**: verify the service is reachable only from the Node backend (Docker network isolation alone is defence-in-depth, not zero-trust); check whether a shared-secret header or mTLS is needed; check uvicorn's `--limit-concurrency` and request timeout

### cv-python service (FastAPI, internal)

- **V8 (Authorization)** — service has no auth currently; verify the deployment relies on Docker network isolation and `--host` binding is justified. If the service is ever moved out of the internal network, add a bearer/shared-secret check via `Depends`
- **V13 (Configuration)** — Dockerfile must run as non-root (currently `appuser`), pin the base image, no secrets baked in, no debug routes exposed
- **V16.5 (Error handling)** — workers stream errors via NDJSON (`{"type":"error","message":...}`). Verify the message is sanitised; raw `str(exception)` leaks paths and stack info. Add an exception handler that strips internals
- **V2.2 (Input validation)** — `params: str = Form(...)` + `json.loads()` is unvalidated. Wrap in a Pydantic model so schema violations return 422 instead of crashing the worker
- **V5 (File uploads)** — see "File Handling" above
- **V11/V12** — N/A (no crypto or external traffic from cv-python)
- **V16 (Logging)** — the service logs through stdlib `logging` to stdout, collected by Docker (`app/logging_config.py`, level from `CV_LOG_LEVEL`). Verify that no log line carries an uploaded image's contents or a caller's precise coordinates. Structured fields and a per-upload request id are not there yet

### Agents (OWASP Top 10 for Agentic Applications)

The agents that work on the repository are held to it (ADR-0249); `agentic-checklist.yaml` has their rows and `agentic-top10-2026-12.md` the first audit's evidence. For each agent:
- **Find every agent first**: a workflow under `.github/workflows/` that runs a model, and every kind of session. One with no block in the checklist is a finding
- **Tokens and identity (ASI03)**: each job's `permissions:`, the Claude App token's `additional_permissions`, the identity and scopes a session acts under (`gh auth status`), and whether branch protection binds it (`enforce_admins`)
- **Tools (ASI02, ASI05)**: the effective tool list of a run, read from its log, and what each `Bash(...)` form reaches beyond its purpose
- **Inputs and trust (ASI01, ASI07)**: what each agent reads, who can write it, and whether a prompt or skill weighs a comment only from the PR's author, a write-access account or a named bot
- **Supply chain (ASI04)**: every action that runs a model pinned by commit and moved by Dependabot; the harness, plugins and MCP servers a session loads
- **Memory and instructions (ASI06, ASI08)**: what persists between runs or sessions, and whether a change to `CLAUDE.md`, a skill or a workflow merges with a review
- **Record and stop (ASI10)**: what each run leaves in a log, and how each agent is stopped and its credential revoked (`SECURITY.md` § Trust Boundaries)
- **Each `partial` or `fail` names its issue**: a row whose issue closed is checked against what it delivered

### Python tooling expectations

The Python toolchain must be wired up in CI on par with the Node side:
- **Lint + format** — Ruff, with the rules `[tool.ruff.lint]` in `cv-python/pyproject.toml` selects (the bandit set `S` and the McCabe complexity ceiling among them)
- **Type check** — mypy (permissive defaults, tighten over time)
- **Tests** — pytest with coverage
- **SAST** — Bandit (idiom-aware) + Semgrep `p/default` + `p/python` + `p/owasp-top-ten` + `p/secrets`
- **Dependency vulns** — pip-audit on `cv-python/requirements.txt`
- **Container CVEs** — Trivy scanning the cv-python Docker image (fixable HIGH/CRITICAL fail; unfixable ones are reported but do not block, matching CI)
- **CodeQL** — JS+Python via GitHub default-setup code scanning

## Report Format

```markdown
# Security Audit Report — [DATE]

## Summary
- Total requirements checked: X
- Pass: X | Fail: X | Partial: X | N/A: X
- Critical findings: X
- Level 1 compliance: X%
- Level 2 compliance: X%

## Critical Findings
[List with code references, severity, and remediation]

## Chapter Results
[Per-chapter breakdown]

## Agents
[OWASP Top 10 for Agentic Applications: each agent's pass / partial / fail / n/a counts, and every row that changed since the last audit]

## Recommendations
[Prioritized action items]
```
