// Prepara la cartella da mettere online: node build.mjs
import { readFileSync, writeFileSync, rmSync, cpSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
const OUT = 'docs';
rmSync(OUT, { recursive: true, force: true });
for (const f of ['index.html', 'stile.css', 'manifest.webmanifest', 'app.js', 'budget.js', 'diario.js', 'store.js', 'ui.js', 'lib', 'icone']) cpSync(f, `${OUT}/${f}`, { recursive: true });
writeFileSync(`${OUT}/codice.js`, 'export default ' + JSON.stringify(readFileSync('google/Codice.gs', 'utf8')) + ';\n');
const walk = d => readdirSync(d).sort().flatMap(f => (statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));
const files = walk(OUT);
const h = createHash('sha256');
files.forEach(f => h.update(f).update(readFileSync(f)));
const v = '1.0.' + h.digest('hex').slice(0, 7);
writeFileSync(`${OUT}/app.js`, readFileSync(`${OUT}/app.js`, 'utf8').replace('__VERSIONE__', v));
writeFileSync(`${OUT}/sw.js`, readFileSync('sw.js', 'utf8').replace('__VERSIONE__', v).replace('__FILES__', JSON.stringify(['./', ...files.map(f => './' + f.slice(OUT.length + 1))])));
writeFileSync(`${OUT}/.nojekyll`, '');
console.log('Versione', v);
