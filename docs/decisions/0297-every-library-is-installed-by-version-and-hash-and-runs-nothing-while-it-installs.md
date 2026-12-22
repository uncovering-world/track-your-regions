# ADR-0297: Every library is installed by version and hash, and runs nothing while it installs

**Date:** 2026-12-23
**Status:** Accepted

---

## Context

The project holds its third-party components to OWASP SCVS 1.0, Level 2 (#1058), and the audit of #3014 found what is left open. On 2026-12-22:

- **cv-python named 12 of the 47 libraries in its image.** The other 35 were whatever PyPI served on the day of the build, and no hash was written down for any. Of its tools' packages it named 7 of 43.
- **npm ran a package's install script by default.** Two packages have one, `esbuild` and `fsevents`, both for development. A dependency that gained one would run it unseen on every machine that installs, which is how the npm worms of 2025 spread.
- **Nobody asked npm for its signatures**, and nothing noticed a licence the project cannot live with. Five packages state none, or a misspelt one.
- **The tools were never audited.** The first audit of them found an advisory against `uv` 0.13.1, fixed in 0.13.4.
- **Nothing said that a library is merely old**, or that its publisher stops fixing it.
- **apt read Debian's and Ubuntu's archives over HTTP.** It checks their signature, so a changed package is refused, and what is installed could be seen on the way.

## Decision

1. **cv-python installs from a lockfile.** `requirements.in` and `requirements-dev.in` hold what the project asks for, each at one version with the reason beside it. `npm run py:lock` writes `requirements.txt` and `requirements-dev.txt`, which name every library with its hashes, and every install reads those with `--require-hashes`. uv writes them, pinned among the dev tools, because it resolves for every platform at once: torch is the CPU build on Linux and PyPI's own on macOS, in one file.
2. **Only wheels are installed** (`--only-binary :all:`). A source package is built on the machine that installs it, by code and tools no lockfile names.
3. **npm runs no install script.** `ignore-scripts=true` stands in the `.npmrc` of the backend, the web and the shared package, and the images copy it. The root holds no package with a script, and keeps its own `prepare`, which installs the commit hook. `scripts/audit-npm.mjs` names the packages that have a script and why they work without it, and stops one that is not named.
4. **`security:deps` and `security:py:deps` ask the rest.** A known vulnerability of moderate severity in what the app runs, or a critical one in a tool, fails. In Python any known vulnerability fails, in the app and in a tool alike, since pip-audit names no severity. So does an npm package that is not from npm's registry or lacks its signature, a lockfile that does not answer its source, and an npm licence that is not on the list. The list holds licences that let the app be used and changed under its own.
5. **A malicious release is caught by the advisory about it**, which both audits read, and by the lockfile: a new version arrives only when a person or Dependabot asks for it. npm also takes no version younger than seven days (`min-release-age=7` in all four `.npmrc` files), since a poisoned release is mostly found within days. npm 10, which the images and CI run, does not know the setting, and installs from the lockfile alone. A security fix that cannot wait is installed with `--min-release-age=0`, and the lockfile that names it then installs as any other. uv has no such limit set: `py:lock` resolves again at every check, and would refuse a fix it had just locked.
6. **What is old is a report and no gate.** `npm run deps:age` lists what is behind and until when each runtime is supported. `docs/security/SECURITY.md` § How soon a component is fixed says who reads it and when.
7. **The images read Debian's and Ubuntu's archives over HTTPS.** Both serve it; a base image's own setting is what names HTTP. One step is left on HTTP: the dump worker's base has no certificates, so it installs those first and switches then.
8. **Three gaps are accepted.** The checklist's rows say so in `accepted`:
   - no static analysis reads a dependency's code: in a library in wide use it finds what the library's own project has already answered;
   - a package without an attestation is matched to its source by name and version: attesting is its publisher's choice;
   - a system package runs its own scripts inside the image's build: that is how apt and apk install, and their archives are signed.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| pip-tools (`pip-compile`) | It resolves for the machine it runs on, so the lockfile would name `torch+cpu` alone and a Mac could not install from it. Dependabot is known to run it, and is not known to run uv for a `requirements.txt`. That is the argument for it, and the cost is under Consequences. |
| A uv project (`uv.lock`) | Dependabot updates it. The image, CI and every contributor would then install with uv, for a service that is one Dockerfile and three commands. |
| `allowScripts` in `package.json` | npm 11 reads it and only warns; npm 10, which the images and CI run, does not know it. |
| GitHub's dependency review action for licences | It reads a pull request alone, so it needs GitHub to answer before a push, and says nothing about what is already installed. |
| Fail on any vulnerability in an npm development tool | Three moderate or high ones stood in the tools on 2026-12-22. None runs in the app, and SECURITY.md gives them 30 to 90 days. |

## Consequences

**Positive:**
- **Two builds of one commit install the same Python libraries**, and a changed file is refused.
- **A pull request that adds a library shows everything it brings**, with its hash, its script and its licence.

**Negative / Trade-offs:**
- **A security update of a Python library may need a hand.** Dependabot may edit `requirements.txt` alone. The gate then fails where the lockfile no longer answers its source. The version named in the `.in` file is raised first, then `npm run py:lock` writes both lockfiles.
- **A new library with an unknown licence or a script stops the gate** until a person has read it. That is the point, and it costs a line in `scripts/audit-npm.mjs`.
- **A cv-python environment built before this lacks uv**, so the audit asks for `npm run setup:py:dev` once.

## References

- Issue: #3391; found by #3014, part of #1057
- `scripts/lock-python.sh`, `scripts/audit-python.sh`, `scripts/audit-npm.mjs`, `scripts/deps-age.mjs`
- ADR-0062: a gate runs when its inputs changed; ADR-0091: an audit is never answered from the cache
- [npm: ignore-scripts](https://docs.npmjs.com/cli/v11/using-npm/config#ignore-scripts), [pip: secure installs](https://pip.pypa.io/en/stable/topics/secure-installs/)
