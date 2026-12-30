/**
 * The privacy page names every server a visitor's browser loads from (#1177):
 * the web's own sources are read here, and a host in them is either on the
 * page's list or known to be only linked to. A host that is neither fails, so a
 * new one cannot arrive unnamed, and an entry nothing backs any more fails too.
 */
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { PICTURE_HOSTS } from '@tyr/shared/pictures';
import { chosenBasemap, THIRD_PARTIES } from './thirdPartyHosts';

const LISTED = THIRD_PARTIES.flatMap(({ hosts }) => hosts);

/**
 * Hosts the sources name and no browser loads from by itself: a link a person
 * follows, an address compared or stored, and the examples in a form's fields.
 */
const ONLY_LINKED = [
  'artlibre.org', 'cloudless.eox.at', 'creativecommons.org', 'data.unesco.org', 'en.wikipedia.org', 'en.wikivoyage.org',
  'github.com', 'maplibre.org', 'maps.apple.com', 'opendatacommons.org', 'openfreemap.org', 'whc.unesco.org', 'www.google.com', 'www.govdata.de', 'www.openmaptiles.org', 'www.openstreetmap.org', 'www.wikidata.org',
];

/**
 * Listed hosts the sources do not spell, each with the line of the web's code
 * that leads the browser there. A line that goes takes its host with it.
 */
const LED_TO: Record<string, { file: string; by: string; why: string }> = {
  'thumb.wikimedia.org': { file: 'utils/imageUrl.ts', by: '/wiki/Special:FilePath/${', why: 'Commons answers a sized picture with a redirect there' },
  'accounts.google.com': { file: 'components/auth/LoginDialog.tsx', by: 'getGoogleAuthUrl()', why: 'the server redirects the sign-in there' },
  '*.googleusercontent.com': { file: 'components/auth/UserMenu.tsx', by: 'src={avatarUrl', why: 'a Google account\'s picture is the address Google gave' },
  'appleid.apple.com': { file: 'components/auth/LoginDialog.tsx', by: 'getAppleAuthUrl()', why: 'the server redirects the sign-in there' },
};

/** What a value is given to when the browser fetches it unasked. */
const LOADS = new Set(['tiles', 'glyphs', 'sprite', 'src', 'srcSet', 'mapStyle', 'poster', 'data', 'url', 'fetch', 'apiFetch', 'Worker', 'EventSource', 'WebSocket', 'importScripts', 'sendBeacon', 'setRTLTextPlugin', 'addProtocol']);

/** `https://host`, `wss://host` or a bare `//host` that opens a string, a CSS `url()` or an attribute. */
const ADDRESS = /(?:(?:https?|wss?):|^|["'(\s])\/\/([a-z0-9*][a-z0-9*.-]*)/gi;
const OWN = /^(?:localhost|127\.0\.0\.1|same-origin\.invalid)$/;

interface Named { host: string; file: string; loads: boolean }

const hostsIn = (text: string) => [...text.matchAll(ADDRESS)].map(([, host]) => host.toLowerCase()).filter((host) => !OWN.test(host));

/** The text of a string or a template, each `${…}` in it a `*`; null for any other node, a comment among them. */
function textOf(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => `*${span.literal.text}`).join('');
  return null;
}

/** Helpers that hand back the address they are given: what loads is where their result stands. */
const HANDS_BACK = new Set(['safeHref', 'toThumbnailUrl']);

/** What a property, a call or the left of an assignment is called, in quotes or not: `tiles`, `"tiles"`, `img.src`, `img["src"]`. */
function nameOf(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return ts.isElementAccessExpression(node) ? nameOf(node.argumentExpression) : node.getText();
}

/** A CSS `url()` of another host, which loads whatever property it is the value of. */
const CSS_URL = /url\(\s*["']?(?:https?:)?\/\//i;

/** Whether a value stands where the browser loads it: `tiles: […]`, `<img src>`, `fetch(…)`, `img.src = …`. */
function standsWhereItLoads(node: ts.Node): boolean {
  for (let at = node.parent; at && !ts.isStatement(at); at = at.parent) {
    let name: string | undefined;
    if (ts.isPropertyAssignment(at) || ts.isJsxAttribute(at)) name = nameOf(at.name);
    else if (ts.isCallExpression(at) || ts.isNewExpression(at)) name = nameOf(at.expression);
    else if (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken) name = nameOf(at.left);
    if (name && !HANDS_BACK.has(name)) return LOADS.has(name);
  }
  return false;
}

const treeOf = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** Every host a module's strings name. A comment names none: it is no node of the tree. */
function hostsOfModule(file: string, text: string): Named[] {
  const found: Named[] = [];
  const visit = (node: ts.Node) => {
    const value = textOf(node);
    if (value !== null) for (const host of hostsIn(value)) found.push({ host, file, loads: CSS_URL.test(value) || standsWhereItLoads(node) });
    ts.forEachChild(node, visit);
  };
  visit(treeOf(file, text));
  return found;
}

/** A module's code without its comments, which back nothing. */
const codeOf = (file: string, text: string) => ts.createPrinter({ removeComments: true }).printFile(treeOf(file, text));

const read = (files: Record<string, string>, under: RegExp) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(under, ''), text]));
const MODULES = read({
  ...import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/test/**', '!/src/api/*.generated.ts'], { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>(['../../../packages/shared/src/**/*.ts', '!../../../packages/shared/src/**/*.test.ts'], { query: '?raw', import: 'default', eager: true }),
}, /^\/src\/|^(?:\.\.\/)+/);
/** What the page itself loads: its document and its stylesheets, where an address in a `url()` or a `src` is a load. */
const SHEETS = read(import.meta.glob<string>(['/index.html', '/src/**/*.css'], { query: '?raw', import: 'default', eager: true }), /^\/(?:src\/)?/);

const NAMED: Named[] = [
  ...Object.entries(MODULES).filter(([file]) => file !== 'constants/thirdPartyHosts.ts').flatMap(([file, text]) => hostsOfModule(file, text)),
  ...Object.entries(SHEETS).flatMap(([file, text]) => hostsIn(text.replace(/\/\*[\s\S]*?\*\//g, '')).map((host) => ({ host, file, loads: true }))),
];

describe('the servers a browser contacts', () => {
  it('reads the web\'s sources and the shared package\'s', () => {
    expect(Object.keys(MODULES).length).toBeGreaterThan(300);
    expect(Object.keys(MODULES)).toContain('packages/shared/src/pictures.ts');
    expect(Object.keys(SHEETS)).toEqual(expect.arrayContaining(['index.html', 'fonts.css']));
  });

  it('are on the page\'s list, or known to be only linked to', () => {
    expect(NAMED.filter(({ host }) => !LISTED.includes(host) && !ONLY_LINKED.includes(host))).toEqual([]);
  });

  it('are on the page\'s list wherever an address stands where the browser loads it', () => {
    const loaded = NAMED.filter(({ loads }) => loads);
    expect(loaded.map(({ host }) => host)).toContain('tiles.openfreemap.org');
    expect(loaded.filter(({ host }) => !LISTED.includes(host))).toEqual([]);
  });

  it('are every host a stored picture may come from', () => {
    expect(LISTED).toEqual(expect.arrayContaining([...PICTURE_HOSTS]));
  });

  it('are contacted still: each is spelled in the sources, a picture\'s, or led to by a line that stands', () => {
    const spelled = new Set(NAMED.map(({ host }) => host));
    const ledTo = Object.entries(LED_TO).filter(([, { file, by }]) => codeOf(file, MODULES[file] ?? '').includes(by)).map(([host]) => host);
    const backed = new Set<string>([...spelled, ...PICTURE_HOSTS, ...ledTo]);
    expect(LISTED.filter((host) => !backed.has(host))).toEqual([]);
    expect(Object.keys(LED_TO).filter((host) => !LISTED.includes(host))).toEqual([]);
    expect(ONLY_LINKED.filter((host) => !spelled.has(host))).toEqual([]);
  });

  it('are named once', () => {
    expect(new Set(LISTED).size).toBe(LISTED.length);
    expect(ONLY_LINKED.filter((host) => LISTED.includes(host))).toEqual([]);
  });
});

describe('the server of a basemap the deployment chose', () => {
  it('is named by its host', () => {
    expect(chosenBasemap('https://maps.example.org/pale.json', 'https://site.example')).toMatchObject([{ name: 'maps.example.org', hosts: ['maps.example.org'] }]);
  });

  it('is not named again where it is the default\'s, nor where it is this site', () => {
    expect(chosenBasemap('https://tiles.openfreemap.org/styles/bright', 'https://site.example')).toEqual([]);
    expect(chosenBasemap('/basemap/style.json', 'https://site.example')).toEqual([]);
  });
});

describe('the reading of a module', () => {
  const inModule = (text: string) => hostsOfModule('Probe.tsx', text).map(({ host, loads }) => [host, loads]);

  it('takes an address the browser loads for one, however it is written', () => {
    for (const code of [
      'const s = { tiles: ["https://a.example/{z}.png"] };', 'const s = { glyphs: `https://a.example/${x}` };',
      'const i = <img src="https://a.example/p.jpg" />;', 'const i = <img src={`https://a.example/${id}.jpg`} />;',
      'void fetch("https://a.example/x");', 'void window.fetch("https://a.example/x");', 'img.src = "//a.example/p.jpg";',
      'new WebSocket("wss://a.example/x");',
      'const s = { "tiles": ["https://a.example/{z}.png"] };', 'img["src"] = "https://a.example/p.jpg";',
      'const d = <div style={{ backgroundImage: "url(https://a.example/p.jpg)" }} />;',
      'const i = <img src={safeHref("https://a.example/p.jpg") ?? undefined} />;',
    ]) expect(inModule(code), code).toEqual([['a.example', true]]);
  });

  it('takes a link, or a constant, for an address only named', () => {
    expect(inModule('const a = <a href="https://a.example/p">x</a>;')).toEqual([['a.example', false]]);
    expect(inModule('const a = <a href={safeHref("https://a.example/p")}>x</a>;')).toEqual([['a.example', false]]);
    expect(inModule('const STYLE = "https://a.example/style.json";')).toEqual([['a.example', false]]);
    expect(inModule('const c = "x"; const h = `<a href="https://a.example">x</a>`;')).toEqual([['a.example', false]]);
    expect(inModule('const u = `https://${lang}.a.example/wiki`;')).toEqual([['*.a.example', false]]);
  });

  it('keeps no comment where a line has to stand', () => {
    const code = codeOf('Probe.tsx', '/** Special:FilePath */\nconst i = <img src={avatarUrl} />; // getAppleAuthUrl()');
    expect(code).toContain('src={avatarUrl');
    expect(code).not.toMatch(/FilePath|getApple/);
    // A line that only asks about such an address builds none.
    expect(codeOf('Probe.ts', 'const sized = url.includes("Special:FilePath");')).not.toContain(LED_TO['thumb.wikimedia.org'].by);
  });

  it('passes over a comment, this machine and a path of our own', () => {
    expect(inModule('// https://a.example\n/* "https://b.example" */ const u = ["http://localhost:3001", "/images/p.jpg", "a // b"];')).toEqual([]);
  });
});
