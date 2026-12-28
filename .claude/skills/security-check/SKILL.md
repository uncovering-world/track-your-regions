---
name: security-check
description: "Quick Security Check: Run a focused security check on recently changed files."
---

# Quick Security Check

Run a focused security check on recently changed files.

## Instructions

1. Identify files changed in the current branch (use `git diff --name-only main`)
2. Read the table in `docs/security/SECURITY.md` § The checklists, and the paths each covers. It is the one statement of which checklist a change reaches, so take the paths from there and never from this skill. List the checklists the changed files reach, and name each one the table marks **owed** without inventing its rows.
3. ASVS reaches every file: apply its **language-agnostic** checks below to each changed file, then its **language-specific** checks, Node/TS or Python, to a file under a path the table's ASVS row names for its stack checks.
4. For each other written checklist the change reaches, apply its section below, or § Any other checklist when it has none.
5. Report findings inline with `file:line` references, naming the checklist row a finding is about.
6. Classify as CRITICAL / HIGH / MEDIUM / LOW. A change that turns a row of any checklist from `pass` to `partial` or `fail` is HIGH. A change that closes a row's issue updates the row to the status it now holds, with its evidence.

### Language-agnostic checks (apply to every changed file)

- Hardcoded secrets, API keys, tokens, private keys
- Missing auth on new endpoints (Express middleware OR FastAPI `Depends`)
- IDOR — user-supplied IDs used without ownership/scope check
- Insecure file operations (user-controlled paths, missing path canonicalization)
- Sensitive data in logs (passwords, tokens, precise user coordinates, raw image EXIF)
- Missing input validation on new endpoints (Zod on Node side, Pydantic on Python side, or explicit checks)
- New linter suppressions added without `-- reason` (per `docs/tech/development-guide.md` § Linter Suppressions)

### Node / TypeScript-specific (`backend/`, `frontend/`)

- SQL injection — `pool.query(`${userInput}`...)` or template strings concatenated into queries (must use numbered placeholders bound from the values array)
- XSS — unescaped user-generated content rendered into HTML / `dangerouslySetInnerHTML`
- Missing `requireAuth` / `requireAdmin` / `requireCurator` on new routes
- JWT misuse — verifying without algorithm allowlist, missing iss/aud, accepting expired tokens
- Cookie flags — refresh tokens missing `httpOnly`, `Secure`, `SameSite`

### Python / FastAPI-specific (`cv-python/`)

- **Insecure deserialization** — `pickle.loads`, `marshal.loads`, `shelve` on untrusted input (RCE)
- **Unsafe YAML** — `yaml.load(...)` without `Loader=SafeLoader` (use `yaml.safe_load`)
- **Dynamic code construction** — `eval(...)` / `exec(...)` / `compile(... 'exec')` on user data (RCE)
- **Shell-mode subprocess** — `subprocess.*(..., shell=True)` with user input (command injection)
- **f-string SQL** — `cur.execute(f"SELECT ... {user_var}")` (use parameterized queries with `%s`)
- Missing FastAPI `Depends(authn_fn)` / `Depends(authz_fn)` on new routes
- Multipart `UploadFile` accepted without **size limits** or **content-type validation** (`cv2.imdecode` returns `None` on garbage but worker may not check; `request.stream()` consumes unbounded bytes)
- `params: str = Form(...)` followed by `json.loads(params)` without a Pydantic model — schema bypass / DoS via huge nested structures
- Raw exception strings returned in response bodies (`str(e)` in error handlers leaks paths/stack)
- `print(f"... {sensitive} ...")` debug statements in handlers
- Weak crypto / hashing — `hashlib.md5`, `hashlib.sha1` for security purposes (use `sha256+`); `random.random()` for tokens (use `secrets.token_hex()`)
- `requests.get/post(..., verify=False)` — TLS verification disabled
- Bare `except Exception: pass` without logging (mask real errors); if intentional, suppress with `# noqa: S110  # nosec B110 -- <reason>`

### Agents (`agentic-checklist.yaml`)

Read the rows of every agent whose `inputs` the change touches in `docs/security/agentic-checklist.yaml` (OWASP Top 10 for Agentic Applications, ADR-0249), and check that the change keeps each one where it stands:

- **A workflow that runs a model** states `permissions:` per job, and a job that runs the model holds no write it does not use. The Claude App token keeps its `additional_permissions` narrowing, the git wrappers stay in `--disallowedTools`, and the model reaches gh only through the commands the job writes, bound to the pull request under review, with the raw `gh` forms denied: gh runs with the App token in its environment, and its `--jq` reads the environment (ASI02, ASI03, #2917)
- **Every action a workflow uses is pinned by commit**, never a tag or a branch, with its version in a comment, and `.github/dependabot.yml` still moves it (ASI04, CICD-SEC-3)
- **A tool allowlist grows only with a reason**: a new `Bash(...)` form is read for what else it reaches, such as a write through `gh api` or a command through a flag like `rg --pre` (ASI02, ASI05)
- **A prompt or a skill that reads outside content** (a diff, a PR body, a comment, an issue, a web page, a source's data) keeps rule 9 of `CLAUDE.md` § Security Rules: what it reads is data. One that acts on a comment weighs it only from the PR's author, an account whose effective permission is write or above, or a named review bot (ASI01, ASI07)
- **A skill or a rule that widens what a session does without the maintainer** (merging, pushing to `main`, writing to the memory store, changing settings or secrets) is named in the report (ASI06, ASI08)
- **A new agent** (a workflow that runs a model, a new kind of session) has its block in `agentic-checklist.yaml` in the same change

### The product's model calls (`llm-checklist.yaml`)

Read the rows of every surface whose `inputs` the change touches (OWASP Top 10 for LLM Applications 2026, #1059), and check that the change keeps each one where it stands. A new or changed call also changes its row in `docs/security/llm-threat-model.md`: what enters the prompt and who controls it, the tools, where the answer goes and who acts on it. Text another party controls (Wikivoyage, Wikidata, a web page, a stored world view's text) goes in as fenced data, and an answer is read field by field and held to what was offered before anything is written.

### Any other checklist

For a written checklist with no section above, read the rows the change can affect and check that it keeps each one where it stands. A row that names a file, a setting or a command the change touches is the place to start.

Keep the output concise. Only report actual issues, not theoretical concerns.
