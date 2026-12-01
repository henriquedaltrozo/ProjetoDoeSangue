import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = ['domain', 'application', 'infrastructure', 'presentation'];
const importRe = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
const violations = [];

const ALLOWED = {
  domain: [/^@shared\/domain\//],
  application: [/^@shared\/domain\//, /^@shared\/application\//],
};
const FORBIDDEN = {
  domain: ['application', 'infrastructure', 'presentation'],
  application: ['infrastructure', 'presentation'],
  infrastructure: ['presentation'],
  presentation: ['infrastructure'],
};

const packages = [
  ...(existsSync(join(root, 'services'))
    ? readdirSync(join(root, 'services')).filter((n) => statSync(join(root, 'services', n)).isDirectory())
    : []
  ).map((n) => ({ name: n, dir: join('services', n) })),
  { name: 'shared', dir: 'shared' },
];

/** Áreas de um pacote: o código (src) e as pastas de teste dele em tests/<tipo>/<pacote>. */
const areasOf = (pkg) => [
  { area: 'src', dir: join(pkg.dir, 'src') },
  ...['unit', 'integration', 'support'].map((kind) => ({ area: 'test', dir: join('tests', kind, pkg.name) })),
];

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist') return [];
    const fullPath = join(dir, name);
    return statSync(fullPath).isDirectory() ? listFiles(fullPath) : fullPath.endsWith('.ts') ? [fullPath] : [];
  });
}

const posix = (p) => p.split(sep).join('/');

/** Descobre pacote e área (src|test) de um caminho absoluto dentro do backend. */
function locate(absPath) {
  const rel = posix(relative(root, absPath));
  for (const pkg of packages) {
    for (const { area, dir } of areasOf(pkg)) {
      const prefix = `${posix(dir)}/`;
      if (rel.startsWith(prefix)) return { pkg, area, rest: rel.slice(prefix.length).split('/') };
    }
  }
  return null;
}

for (const pkg of packages) {
  for (const { area, dir } of areasOf(pkg)) {
    for (const file of listFiles(join(root, dir))) {
      const name = posix(relative(root, file));
      const inSrc = area === 'src';
      const rest = posix(relative(join(root, dir), file)).split('/');
      const layer = inSrc && LAYERS.includes(rest[0]) ? rest[0] : null;
      const isCompositionRoot = inSrc && layer === null;
      const source = readFileSync(file, 'utf8');

      for (const [, specifier] of source.matchAll(importRe)) {
        let target = null;
        if (specifier.startsWith('.')) {
          const abs = resolve(dirname(file), specifier);
          const loc = locate(abs);
          if (!abs.startsWith(root + sep) || !loc) {
            violations.push(`${name}: import fora do backend ou de pasta desconhecida (${specifier})`);
            continue;
          }
          if (loc.pkg.name !== pkg.name) {
            violations.push(`${name}: import relativo cruza a fronteira do pacote (${specifier}); use o alias @shared/...`);
            continue;
          }
          target = {
            pkgName: loc.pkg.name,
            area: loc.area,
            layer: loc.area === 'src' && LAYERS.includes(loc.rest[0]) ? loc.rest[0] : null,
            path: loc.rest.join('/'),
          };
        } else if (specifier.startsWith('@shared/')) {
          const parts = specifier.split('/');
          const head = parts[1];
          if (head === 'contracts' || head === 'bootstrap') {
            if (inSrc && !isCompositionRoot) {
              violations.push(
                `${name}: o barrel ${specifier} é reservado à raiz de composição e aos testes; importe da camada de origem (ex.: @shared/domain/enums)`,
              );
            }
            target = { pkgName: 'shared', area: 'src', layer: null, path: parts.slice(1).join('/') };
          } else if (head === 'testing') {
            if (inSrc) violations.push(`${name}: código de produção não pode importar ${specifier} (só testes)`);
            target = { pkgName: 'shared', area: 'test', layer: null, path: parts.slice(2).join('/') };
          } else if (LAYERS.includes(head)) {
            target = { pkgName: 'shared', area: 'src', layer: head, path: parts.slice(1).join('/') };
          } else {
            violations.push(`${name}: alias desconhecido ${specifier}`);
            continue;
          }
        } else if (/^@(src|test)\//.test(specifier)) {
          if (inSrc) {
            violations.push(`${name}: o alias ${specifier} é só dos testes; em src/ use imports relativos`);
            continue;
          }
          const isSrc = specifier.startsWith('@src/');
          const sub = specifier.replace(/^@(src|test)\//, '');
          target = {
            pkgName: pkg.name,
            area: isSrc ? 'src' : 'test',
            layer: isSrc && LAYERS.includes(sub.split('/')[0]) ? sub.split('/')[0] : null,
            path: sub,
          };
        } else if (/^@doesangue\//.test(specifier)) {
          violations.push(`${name}: alias antigo/desconhecido ${specifier}`);
          continue;
        }

        if (target) {
          if (target.pkgName !== pkg.name && target.pkgName !== 'shared') {
            violations.push(`${name}: o pacote ${pkg.name} não pode importar do pacote ${target.pkgName} (${specifier})`);
          }
          if (inSrc && target.area === 'test') {
            violations.push(`${name}: código de produção não pode importar dos testes (${specifier})`);
          }
          if (layer === 'presentation' && target.area === 'src' && target.layer === 'domain') {
            if (!/^domain\/(enums|errors)(\/|$)/.test(target.path)) {
              violations.push(`${name}: a presentation só pode importar enums e errors do domain (${specifier})`);
            }
          }
          if (layer && target.area === 'src' && target.layer && FORBIDDEN[layer].includes(target.layer)) {
            violations.push(`${name}: a camada ${layer} não pode importar ${target.layer} (${specifier})`);
          }
        } else if (layer && ALLOWED[layer] && !ALLOWED[layer].some((re) => re.test(specifier))) {
          violations.push(`${name}: a camada ${layer} não pode depender de ${specifier}`);
        }
      }
    }
  }
}

if (violations.length) {
  console.error(`Violações de fronteira:\n${violations.map((v) => ` - ${v}`).join('\n')}`);
  process.exit(1);
}
console.log('Boundaries OK: pacotes isolados por serviço e camadas da Clean Architecture respeitadas.');
