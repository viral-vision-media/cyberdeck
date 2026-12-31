// Writes dist/version.json so the bundled server can report its version without
// relying on npm_* environment variables (absent when started by the launcher).
import fs from 'fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
fs.writeFileSync(new URL('../dist/version.json', import.meta.url), JSON.stringify({ version: String(pkg.version) }) + '\n');
console.log(`dist/version.json → ${pkg.version}`);
