#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const SHA256_RE = /^[a-f0-9]{64}$/;
const SHA256SUM_LINE_RE = /^([a-fA-F0-9]{64})\s{2}(.+)$/;
const FORBIDDEN_DEPLOYED_SHIM_KEYS = ['patterns', 'paths', 'descriptorFile', 'selectableAs'];

const foldPosixKey = (p) =>
  p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.').join('/').normalize('NFC').toLowerCase();

export const hasPathOverlap = (a, b) => {
  const ka = foldPosixKey(a);
  const kb = foldPosixKey(b);
  if (ka.length === 0 || kb.length === 0) return false;
  return ka === kb || ka.startsWith(kb + '/') || kb.startsWith(ka + '/');
};

function arraysEqual(a, b) {
  return Array.isArray(a) && a.length === b.length && a.every((item, idx) => item === b[idx]);
}

export function verifyManifest(m, expectedVersion) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) {
    throw new Error('Invalid manifest object');
  }

  // 1. Core capability manifest metadata & version parity
  if (m.id !== 'xunity-autotranslator') {
    throw new Error(`Invalid manifest id: ${String(m.id)}`);
  }
  if (m.strategy !== undefined) {
    throw new Error(`Legacy strategy field must be omitted, got: ${String(m.strategy)}`);
  }
  if (m.minAppVersion !== '3.2.0') {
    throw new Error(`Invalid minAppVersion: expected "3.2.0", got ${JSON.stringify(m.minAppVersion)}`);
  }
  if (m.cleanOnExitDefault !== false) {
    throw new Error(`Invalid cleanOnExitDefault: expected false, got ${JSON.stringify(m.cleanOnExitDefault)}`);
  }
  if (m.version !== expectedVersion) {
    throw new Error(`Version mismatch: expected ${JSON.stringify(expectedVersion)}, got ${JSON.stringify(m.version)}`);
  }

  // 2. itemsSchema cardinality
  if (!Array.isArray(m.itemsSchema) || m.itemsSchema.length !== 3) {
    throw new Error(`Invalid itemsSchema: expected array of length 3`);
  }

  // 3. deployed-shims entry contract
  const deployedShims = m.itemsSchema.find((c) => c && c.id === 'deployed-shims');
  if (!deployedShims || deployedShims.kind !== 'deployed-shims' || deployedShims.root !== 'gameDir') {
    throw new Error('Missing or invalid deployed-shims category in itemsSchema');
  }
  for (const key of FORBIDDEN_DEPLOYED_SHIM_KEYS) {
    if (deployedShims[key] !== undefined) {
      throw new Error(`Forbidden property "${key}" on deployed-shims category`);
    }
  }

  // 4. Exact kind: 'path' allowlist entries
  const translations = m.itemsSchema.find((c) => c && c.id === 'translations');
  if (
    !translations ||
    translations.kind !== 'path' ||
    translations.root !== 'gameDir' ||
    !arraysEqual(translations.paths, ['BepInEx/Translation'])
  ) {
    throw new Error('Invalid translations category in itemsSchema');
  }
  const logsAndCache = m.itemsSchema.find((c) => c && c.id === 'logs-and-cache');
  if (
    !logsAndCache ||
    logsAndCache.kind !== 'path' ||
    logsAndCache.root !== 'gameDir' ||
    !arraysEqual(logsAndCache.paths, ['BepInEx/LogOutput.log', 'BepInEx/cache'])
  ) {
    throw new Error('Invalid logs-and-cache category in itemsSchema');
  }

  // 5. Variants cardinality, downloadUrl, sha256, and zero path overlap
  if (!Array.isArray(m.variants) || m.variants.length !== 4) {
    throw new Error('Invalid variants: expected array of length 4');
  }

  const expectedZipName = `addon-xunity-autotranslator-win32-v${m.version}.zip`;
  const expectedDownloadUrl = `https://github.com/yumeshelf/addon-xunity-autotranslator/releases/download/v${m.version}/${expectedZipName}`;
  const pathEntries = m.itemsSchema.filter((c) => c && c.kind === 'path');

  for (const variant of m.variants) {
    if (!variant || typeof variant !== 'object') {
      throw new Error('Invalid variant entry');
    }
    if (variant.downloadUrl !== expectedDownloadUrl) {
      throw new Error(
        `Invalid downloadUrl for variant ${String(variant.id)}: expected ${expectedDownloadUrl}, got ${String(variant.downloadUrl)}`
      );
    }
    if (typeof variant.sha256 !== 'string' || !SHA256_RE.test(variant.sha256)) {
      throw new Error(`Invalid sha256 for variant ${String(variant.id)}: ${String(variant.sha256)}`);
    }

    const shimTargets = [];
    for (const p of variant.shimFiles ?? []) {
      if (typeof p === 'string') {
        shimTargets.push(p, `${p}.yumeshelf-bak`);
      }
    }
    for (const tpl of variant.shimTemplates ?? []) {
      if (tpl && typeof tpl.target === 'string') {
        shimTargets.push(tpl.target, `${tpl.target}.yumeshelf-bak`);
      }
    }

    for (const cat of pathEntries) {
      for (const itemPath of cat.paths ?? []) {
        for (const shimTarget of shimTargets) {
          if (hasPathOverlap(itemPath, shimTarget)) {
            throw new Error(
              `Path overlap detected in variant ${String(variant.id)}: category "${cat.id}" path "${itemPath}" overlaps shim target "${shimTarget}"`
            );
          }
        }
      }
    }
  }
}

function runCli() {
  const requireDist = process.argv.includes('--require-dist');
  const expectedVersion =
    (process.env.EXPECTED_VERSION || '').replace(/^v/, '') ||
    JSON.parse(fs.readFileSync('upstream-versions.json', 'utf8')).addonVersion;

  const manifestBytes = fs.readFileSync('manifest.json');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  verifyManifest(manifest, expectedVersion);

  const distManifestPath = path.join('dist', 'xunity-autotranslator.json');
  const distSumsPath = path.join('dist', 'SHA256SUMS.txt');

  if (requireDist && !fs.existsSync(distManifestPath)) {
    throw new Error('Missing required dist/xunity-autotranslator.json');
  }
  if (requireDist || fs.existsSync(distManifestPath)) {
    const distBytes = fs.readFileSync(distManifestPath);
    const normalizeEol = (buf) => buf.toString('utf8').replace(/\r\n/g, '\n');
    if (normalizeEol(manifestBytes) !== normalizeEol(distBytes)) {
      throw new Error('manifest.json and dist/xunity-autotranslator.json byte mismatch');
    }
  }

  if (requireDist) {
    if (!fs.existsSync(distSumsPath)) {
      throw new Error('Missing required dist/SHA256SUMS.txt');
    }
    const rawSums = fs.readFileSync(distSumsPath, 'utf8');
    const lines = rawSums.split(/\r?\n/);
    while (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop();
    }
    if (lines.length !== 1) {
      throw new Error(`Invalid dist/SHA256SUMS.txt: expected 1 line, got ${lines.length}`);
    }
    const match = lines[0].match(SHA256SUM_LINE_RE);
    const expectedZipName = `addon-xunity-autotranslator-win32-v${manifest.version}.zip`;
    if (!match || match[2] !== expectedZipName) {
      throw new Error(`Invalid dist/SHA256SUMS.txt entry: ${lines[0]}`);
    }
    const expectedDigest = match[1].toLowerCase();
    for (const variant of manifest.variants) {
      if (variant.sha256 !== expectedDigest) {
        throw new Error(
          `sha256 mismatch for variant ${String(variant.id)}: manifest has ${variant.sha256}, SHA256SUMS.txt has ${expectedDigest}`
        );
      }
    }
  }

  console.log(`Verified manifest.json for ${manifest.id} ${manifest.version}`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    runCli();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
