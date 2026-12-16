// Nahraje pracovní složku (bez node_modules, dist, .git) jako jeden commit do větve main přes GitHub Git Data API.
// Použití: node gh-push.mjs <složka> <owner/repo> "<zpráva>"
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const [dir, repo, msg] = process.argv.slice(2);
const token = execSync('gh auth token').toString().trim();
const api = async (method, path, body) => {
  const r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'kytice-push' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  if (!r.ok && !(method === 'GET' && r.status === 409) && !(method === 'GET' && r.status === 404)) throw new Error(`${method} ${path}: ${r.status} ${t}`);
  return { status: r.status, json: t ? JSON.parse(t) : null };
};
const skip = new Set(['node_modules', 'dist', '.git']);
const files = [];
const walk = d => {
  for (const n of readdirSync(d)) {
    if (skip.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
};
walk(dir);

let ref = await api('GET', '/git/ref/heads/main');
if (ref.status !== 200) {
  // prázdný repozitář: Git Data API potřebuje aspoň jeden commit
  await api('PUT', '/contents/.gitignore', { message: 'Init', content: readFileSync(join(dir, '.gitignore')).toString('base64'), branch: 'main' });
  ref = await api('GET', '/git/ref/heads/main');
}
const parent = ref.json.object.sha;
const tree = [];
for (const f of files) {
  const b = await api('POST', '/git/blobs', { content: readFileSync(f).toString('base64'), encoding: 'base64' });
  tree.push({ path: relative(dir, f).replace(/\\/g, '/'), mode: '100644', type: 'blob', sha: b.json.sha });
}
const t = await api('POST', '/git/trees', { tree });
const c = await api('POST', '/git/commits', {
  message: msg, tree: t.json.sha, parents: parent ? [parent] : [],
});
if (parent) await api('PATCH', '/git/refs/heads/main', { sha: c.json.sha, force: false });
else await api('POST', '/git/refs', { ref: 'refs/heads/main', sha: c.json.sha });
console.log(`${files.length} souborů, commit ${c.json.sha.slice(0, 7)}`);
