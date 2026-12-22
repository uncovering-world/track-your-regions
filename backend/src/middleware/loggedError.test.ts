import { readdirSync, readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { loggedError } from './loggedError.js';

/** What `pg` throws where a second account takes an email. */
function uniqueViolation(): Error {
  return Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
    code: '23505', severity: 'ERROR', table: 'users', constraint: 'users_email_key',
    detail: 'Key (email)=(ana.reis+trips@example.org) already exists.',
    where: 'SQL statement "INSERT INTO users"', parameters: ['a note of a trip'],
  });
}

/** What `nodemailer` throws where the mail server takes no letter for an address. */
function refusedLetter(): Error {
  const refusal = 'Recipient command failed: 550 5.1.1 <ana@mail.example.org>: Recipient address rejected';
  const fields = { code: 'EENVELOPE', responseCode: 550, response: '550 5.1.1 <ana@mail.example.org>: rejected', command: 'RCPT TO' };
  return Object.assign(new Error(`Can't send mail - all recipients were rejected: ${refusal}`), fields, {
    rejected: ['ana@mail.example.org'],
    rejectedErrors: [Object.assign(new Error(refusal), fields, { recipient: 'ana@mail.example.org' })],
  });
}

describe('loggedError', () => {
  it('keeps the row out of a unique violation, and what the fault is found by in', () => {
    const text = loggedError(uniqueViolation());
    expect(text).not.toMatch(/ana\.reis|example\.org|Key \(email\)|INSERT INTO|a note of a trip/);
    expect(text).toContain('Error: duplicate key value violates unique constraint "users_email_key"');
    expect(text).toContain("code: '23505'");
    expect(text).toContain('loggedError.test.ts');
  });

  it.each([
    ['a cause', new Error('Registration failed', { cause: uniqueViolation() })],
    ['a gathered error', new AggregateError([uniqueViolation()], 'both failed')],
  ])('keeps out the row %s quotes', (_which, wrapped) => {
    const text = loggedError(wrapped);
    expect(text).toContain('users_email_key');
    expect(text).not.toMatch(/Key \(email\)|a note of a trip/);
  });

  it('masks the address wherever a mail server\'s refusal repeats it', () => {
    const text = loggedError(refusedLetter());
    expect(text).not.toContain('example.org');
    expect(text).toContain('550 5.1.1 <<email>>: Recipient address rejected');
    expect(text).toContain("rejected: [ '<email>' ]");
    expect(text).toContain("code: 'EENVELOPE'");
  });

  it.each(['O\'Brien_1@example.co.uk', 'josé@exämple.org', `${'long'.repeat(16)}@example.org`, 'a@xn--exmple-cua.xn--p1ai',
    'ana@[192.0.2.1]', 'ana@[IPv6:2001:db8::1]', `${'long.'.repeat(40)}name@example.org`, '𝒜na@example.org'])('masks %s', (address) => {
    expect(loggedError(`no letter for (${address}).`)).toMatch(/^["'`]no letter for \(<email>\)\.["'`]$/);
  });

  it('masks each of several addresses, the text between them left', () => {
    expect(loggedError("to 'ana@example.org', <rui@example.org>;eva@example.org")).toBe(`"to '<email>', <<email>>;<email>"`);
  });

  it.each([
    'at run (/app/node_modules/@scope/file.js)',
    'at run (/app/node_modules/@socket.io/component-emitter/index.js)',
    'at run (file:///app/node_modules/.pnpm/pkg@1.2.3/index.js)',
  ])('leaves a stack line as it is: %s', (line) => {
    const error = new Error('boom');
    error.stack = `Error: boom\n    ${line}`;
    expect(loggedError(error)).toBe(`Error: boom\n    ${line}`);
  });

  it('prints an error that holds nothing of the kind as Node does, itself included', () => {
    const error = Object.assign(new TypeError('fetch failed'), { statusCode: 502 });
    expect(loggedError(error)).toBe(inspect(error));
    Object.assign(error, { self: error });
    expect(loggedError(error)).toBe(inspect(error));
  });

  it.each([
    ['itself', new DOMException('no answer', 'TimeoutError')],
    ['as a cause', new Error('fetch failed', { cause: new DOMException('no answer', 'TimeoutError') })],
  ])('prints a timeout, whose name is read through a getter: %s', (_where, error) => {
    expect(loggedError(error)).toContain('TimeoutError: no answer');
  });

  it('leaves the error itself whole, for the answer that is built from it', () => {
    const error = uniqueViolation();
    loggedError(error);
    expect(error).toHaveProperty('detail');
  });

  it('reads a long text without an address quickly', () => {
    const started = performance.now();
    loggedError(new Error("a'".repeat(100_000) + '@' + 'b.'.repeat(50_000)));
    loggedError(new Error(`${'a'.repeat(100_000)}@b.1 `.repeat(5) + '@b.example'.repeat(20_000)));
    expect(performance.now() - started).toBeLessThan(200);
  });
});

/** The files whose statements write or read an account by its email, or a person's own notes. */
const HOLD_A_PERSON = [
  ...['controllers/auth', 'controllers/user', 'auth/strategies'].flatMap(dir => readdirSync(new URL(`../${dir}/`, import.meta.url)).map(file => `${dir}/${file}`)),
  'services/authService.ts', 'services/accountDeletion.ts', 'middleware/errorHandler.ts',
].filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts'));

/** The calls of `console` that are given a caught error anywhere but inside `loggedError(…)`. */
function printedAsItIs(source: string): string[] {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const named = (node: ts.Node, name: RegExp) => ts.isIdentifier(node) && name.test(node.text);
  const holdsAnError = (node: ts.Node): boolean => named(node, /^(?:e|err|error)$/)
    || (!(ts.isCallExpression(node) && named(node.expression, /^loggedError$/)) && (ts.forEachChild(node, child => holdsAnError(child) || undefined) ?? false));
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && named(node.expression.expression, /^console$/)
      && node.arguments.some(holdsAnError)) found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('the log lines about an account', () => {
  it.each([
    "console.error('Login error:', error)", 'console.error(err)', "console.error('failed: %s', error.message)",
    "console.error('failed:', { error })", "console.error('failed:', error, user.id)", 'console.error(`failed: ${error}`)',
    "ask().catch((error: unknown) => console.warn('failed:', String(error)))", "console.error('failed; retry:', error.message)",
    "console.error(loggedError(error), error.message)",
  ])('the check finds %s', (line) => {
    expect(printedAsItIs(`start();\n${line};\nend();`)).toHaveLength(1);
  });

  it.each([
    "console.error('Login error:', loggedError(error))", "if (err) console.error('%s failed:', label, loggedError(err))",
    "ask().catch((error: unknown) => console.warn('An error of user id=%d:', user.id, loggedError(error)))",
  ])('the check lets %s pass', (line) => {
    expect(printedAsItIs(`start();\n${line};\nend();`)).toEqual([]);
  });

  it.each(HOLD_A_PERSON)('%s prints no error as it is', (file) => {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    expect(printedAsItIs(source)).toEqual([]);
  });
});
