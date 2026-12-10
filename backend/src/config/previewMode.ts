/**
 * A read-only preview (#2966): a branch's backend serving its screens against
 * the dev stack's database, beside the stack's own backend
 * (`docs/tech/development-guide.md` § Looking at a branch's screens). It starts
 * none of the boot's writers (`startBootWriters`), a request does not mark its
 * account seen (`updateUserLastSeen`), and its pool cannot write
 * (`poolConfig`), so it never closes the stack's runs, builds or computations
 * nor drains the stack's pairing with the branch's code.
 */
export function isReadOnlyPreview(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PREVIEW_READ_ONLY === '1';
}
