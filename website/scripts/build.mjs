import { copyFile, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { redirects } from '../src/navigation.mjs';

const root = new URL('../', import.meta.url);
const output = new URL('dist/', root);
const review = process.argv.includes('--review');
execFileSync('npm', ['exec', '--', 'astro', 'build'], { cwd: root, stdio: 'inherit' });
// Astro's meta refresh drops queries and fragments. Keep its ordinary fallback.
for (const [from, to] of Object.entries(redirects)) {
  const file = new URL(`${from.replace(/^\//, '').replace(/\/$/, '')}/index.html`, output);
  const redirect = await readFile(file, 'utf8');
  await writeFile(file, redirect.replace('<meta http-equiv=', `<script>location.replace(${JSON.stringify(to)} + location.search + location.hash)</script><meta http-equiv=`));
}

// The UI demo at /demo/: the package's UI, built to answer its API from recorded responses. Each
// recorded page gets its own copy of the app shell, so a reload or shared link opens that page.
const ui = new URL('../ui/', root);
if (!existsSync(new URL('node_modules/', ui))) {
  // The UI's lockfile needs the npm it pins, as `make ui-install` uses.
  const { packageManager } = JSON.parse(await readFile(new URL('package.json', ui), 'utf8'));
  execFileSync('npx', ['--yes', packageManager, 'ci'], { cwd: ui, stdio: 'inherit' });
}
execFileSync('npm', ['run', 'build'], {
  cwd: ui,
  stdio: 'inherit',
  env: { ...process.env, SQLTIDE_UI_BASE: '/demo', VITE_SQLTIDE_DEMO: '1' },
});
const demo = new URL('demo/', output);
await cp(new URL('build/', ui), demo, { recursive: true });
const { pages } = JSON.parse(await readFile(new URL('src/lib/demo/recordings.json', ui), 'utf8'));
for (const path of new Set(pages.map((page) => new URL(page, 'http://demo').pathname))) {
  if (path === '/') continue;
  const directory = new URL(`${path.slice(1)}/`, demo);
  await mkdir(directory, { recursive: true });
  await copyFile(new URL('index.html', demo), new URL('index.html', directory));
}

// The homepage's own stylesheet and script keep their names, so their links get a version from
// their content and browsers fetch them again whenever they change.
const homepage = new URL('index.html', output);
let home = await readFile(homepage, 'utf8');
for (const [attribute, asset] of [['href', 'styles.css'], ['src', 'site.js']]) {
  const link = `${attribute}="/${asset}"`;
  if (!home.includes(link)) throw new Error(`index.html no longer links ${link}`);
  const version = createHash('sha256').update(await readFile(new URL(asset, output))).digest('hex').slice(0, 8);
  home = home.replace(link, `${attribute}="/${asset}?v=${version}"`);
}
await writeFile(homepage, home);

if (review) {
  for (const file of await readdir(output, { recursive: true })) {
    if (!file.endsWith('.html')) continue;
    const path = new URL(file, output);
    const html = await readFile(path, 'utf8');
    await writeFile(path, html.replace('</head>', '<meta name="robots" content="noindex, nofollow"></head>'));
  }
  await writeFile(new URL('robots.txt', output), 'User-agent: *\nDisallow: /\n');
}
