#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSIONS_PATH = path.join(ROOT_DIR, 'upstream-versions.json');
const TEMPLATES_DIR = path.join(ROOT_DIR, 'templates');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const TMP_DIR = path.join(ROOT_DIR, '.tmp');

function stripLeadingV(tag) {
  return tag.startsWith('v') ? tag.slice(1) : tag;
}

async function downloadFile(url, destPath) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'yumeshelf-addon-xunity-bundler' },
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`Failed downloading ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
}

function extractZip(zipPath, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath}' -DestinationPath '${outDir}' -Force`],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('unzip', ['-q', '-o', zipPath, '-d', outDir], { stdio: 'inherit' });
    execFileSync('chmod', ['-R', 'u+rwX', outDir], { stdio: 'inherit' });
  }
}

function createZip(sourceDir, outZipPath) {
  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  if (fs.existsSync(outZipPath)) {
    fs.unlinkSync(outZipPath);
  }
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Compress-Archive -Path '${path.join(sourceDir, '*')}' -DestinationPath '${outZipPath}' -Force`],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('zip', ['-r', '-q', outZipPath, '.'], { cwd: sourceDir, stdio: 'inherit' });
  }
}

function collectFilesRecursively(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(fullPath, baseDir));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, fullPath).replace(/\\/g, '/'));
    }
  }
  return results.sort();
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toLowerCase();
}

async function main() {
  const versions = JSON.parse(fs.readFileSync(VERSIONS_PATH, 'utf8'));
  const addonVersion = process.argv.includes('--version')
    ? process.argv[process.argv.indexOf('--version') + 1]
    : versions.addonVersion;

  const ADDON_VER_RE = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)?$/;
  const TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+(?:\.[0-9]+)?(?:-[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)?$/;
  if (typeof addonVersion !== 'string' || !ADDON_VER_RE.test(addonVersion)) {
    throw new Error(`Invalid addonVersion: ${String(addonVersion)}`);
  }
  for (const [label, tag] of [
    ['bepinexMonoTag', versions.bepinexMonoTag],
    ['bepinexIl2cppTag', versions.bepinexIl2cppTag],
    ['xunityTag', versions.xunityTag],
  ]) {
    if (typeof tag !== 'string' || !TAG_RE.test(tag)) {
      throw new Error(`Invalid upstream tag for ${label}: ${String(tag)}`);
    }
  }

  const monoVer = stripLeadingV(versions.bepinexMonoTag);
  const il2cppVer = stripLeadingV(versions.bepinexIl2cppTag);
  const xunityVer = stripLeadingV(versions.xunityTag);

  const downloads = {
    bepinexMonoX64: `https://github.com/BepInEx/BepInEx/releases/download/${versions.bepinexMonoTag}/BepInEx_win_x64_${monoVer}.zip`,
    bepinexMonoX86: `https://github.com/BepInEx/BepInEx/releases/download/${versions.bepinexMonoTag}/BepInEx_win_x86_${monoVer}.zip`,
    bepinexIl2cppX64: `https://github.com/BepInEx/BepInEx/releases/download/${versions.bepinexIl2cppTag}/BepInEx-Unity.IL2CPP-win-x64-${il2cppVer}.zip`,
    bepinexIl2cppX86: `https://github.com/BepInEx/BepInEx/releases/download/${versions.bepinexIl2cppTag}/BepInEx-Unity.IL2CPP-win-x86-${il2cppVer}.zip`,
    xunityMono: `https://github.com/bbepis/XUnity.AutoTranslator/releases/download/${versions.xunityTag}/XUnity.AutoTranslator-BepInEx-${xunityVer}.zip`,
    xunityIl2cpp: `https://github.com/bbepis/XUnity.AutoTranslator/releases/download/${versions.xunityTag}/XUnity.AutoTranslator-BepInEx-IL2CPP-${xunityVer}.zip`,
  };

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  const dlDir = path.join(TMP_DIR, 'downloads');
  const stageDir = path.join(TMP_DIR, 'stage');

  const localZips = {};
  for (const [key, url] of Object.entries(downloads)) {
    const dest = path.join(dlDir, `${key}.zip`);
    console.log(`Downloading ${url}...`);
    await downloadFile(url, dest);
    localZips[key] = dest;
  }

  const variantSpecs = [
    {
      id: 'mono-x64',
      arch: 'x64',
      engineVariant: 'mono',
      bepinexZip: localZips.bepinexMonoX64,
      xunityZip: localZips.xunityMono,
      doorstopTemplate: path.join(TEMPLATES_DIR, 'doorstop_config.mono.ini'),
    },
    {
      id: 'mono-x86',
      arch: 'x86',
      engineVariant: 'mono',
      bepinexZip: localZips.bepinexMonoX86,
      xunityZip: localZips.xunityMono,
      doorstopTemplate: path.join(TEMPLATES_DIR, 'doorstop_config.mono.ini'),
    },
    {
      id: 'il2cpp-x64',
      arch: 'x64',
      engineVariant: 'il2cpp',
      bepinexZip: localZips.bepinexIl2cppX64,
      xunityZip: localZips.xunityIl2cpp,
      doorstopTemplate: path.join(TEMPLATES_DIR, 'doorstop_config.il2cpp.ini'),
    },
    {
      id: 'il2cpp-x86',
      arch: 'x86',
      engineVariant: 'il2cpp',
      bepinexZip: localZips.bepinexIl2cppX86,
      xunityZip: localZips.xunityIl2cpp,
      doorstopTemplate: path.join(TEMPLATES_DIR, 'doorstop_config.il2cpp.ini'),
    },
  ];

  const variantShimFiles = new Map();
  for (const spec of variantSpecs) {
    const varDir = path.join(stageDir, spec.id);
    extractZip(spec.bepinexZip, varDir);
    extractZip(spec.xunityZip, varDir);

    // Ensure deterministic doorstop_config.ini and BepInEx.cfg
    fs.copyFileSync(spec.doorstopTemplate, path.join(varDir, 'doorstop_config.ini'));
    const configDir = path.join(varDir, 'BepInEx', 'config');
    fs.mkdirSync(configDir, { recursive: true });
    const bepCfg = path.join(configDir, 'BepInEx.cfg');
    if (!fs.existsSync(bepCfg)) {
      fs.writeFileSync(bepCfg, '[Logging.Console]\nEnabled = true\n[Logging.Disk]\nEnabled = true\n');
    }

    // Remove any upstream AutoTranslatorConfig.ini so shimTemplates target has zero overlap with shimFiles
    const existingAtConfig = path.join(configDir, 'AutoTranslatorConfig.ini');
    if (fs.existsSync(existingAtConfig)) {
      fs.unlinkSync(existingAtConfig);
    }

    // Enumerate shimFiles BEFORE copying the template into templates/
    const shimFiles = collectFilesRecursively(varDir);
    variantShimFiles.set(spec.id, shimFiles);

    const tplDir = path.join(varDir, 'templates');
    fs.mkdirSync(tplDir, { recursive: true });
    fs.copyFileSync(
      path.join(TEMPLATES_DIR, 'AutoTranslatorConfig.ini.template'),
      path.join(tplDir, 'AutoTranslatorConfig.ini.template')
    );
  }

  const zipName = `addon-xunity-autotranslator-win32-v${addonVersion}.zip`;
  const zipPath = path.join(DIST_DIR, zipName);
  fs.copyFileSync(path.join(ROOT_DIR, 'LICENSE'), path.join(stageDir, 'LICENSE'));
  fs.copyFileSync(path.join(ROOT_DIR, 'README.md'), path.join(stageDir, 'README.md'));
  createZip(stageDir, zipPath);
  const sha256 = sha256File(zipPath);
  fs.writeFileSync(path.join(DIST_DIR, 'SHA256SUMS.txt'), `${sha256}  ${zipName}\n`);

  const downloadUrl = `https://github.com/yumeshelf/addon-xunity-autotranslator/releases/download/v${addonVersion}/${zipName}`;
  const manifest = {
    manifestVersion: 1,
    id: 'xunity-autotranslator',
    name: 'XUnity.AutoTranslator Wrapper',
    version: addonVersion,
    author: 'loerei',
    authorUrl: 'https://github.com/loerei',
    repositoryUrl: 'https://github.com/yumeshelf/addon-xunity-autotranslator',
    description:
      'Translates Unity (Mono and IL2CPP, x86 and x64) game text at runtime using BepInEx and XUnity.AutoTranslator.',
    category: 'translation',
    engineCompatibility: ['Unity'],
    minAppVersion: '3.2.0',
    cleanOnExitDefault: false,
    itemsSchema: [
      {
        id: 'translations',
        label: 'Cached Translations',
        description: 'Auto-generated and manually edited XUnity translation dictionaries.',
        kind: 'path',
        root: 'gameDir',
        paths: ['BepInEx/Translation'],
      },
      {
        id: 'logs-and-cache',
        label: 'Logs & Cache',
        description: 'BepInEx runtime log output and disk cache.',
        kind: 'path',
        root: 'gameDir',
        paths: ['BepInEx/LogOutput.log', 'BepInEx/cache'],
      },
      {
        id: 'deployed-shims',
        label: 'Deployed BepInEx Files',
        description: 'BepInEx and XUnity.AutoTranslator shim files deployed into the game directory.',
        kind: 'deployed-shims',
        root: 'gameDir',
      },
    ],
    configSchema: [
      {
        key: 'endpoint',
        type: 'select',
        label: 'Translation Endpoint',
        default: 'GoogleTranslateV2',
        options: [
          'GoogleTranslateV2',
          'BingTranslate',
          'DeepLTranslate',
          'GoogleTranslateLegitimate',
          'DeepLTranslateLegitimate',
          'BaiduTranslate',
          'YandexTranslate',
          'PapagoTranslate',
          'Passthrough',
        ],
      },
      {
        key: 'targetLanguage',
        type: 'string',
        label: 'Target Language',
        default: 'en',
      },
      {
        key: 'fromLanguage',
        type: 'string',
        label: 'Source Language',
        default: 'ja',
      },
    ],
    variants: variantSpecs.map((spec) => ({
      id: spec.id,
      os: ['win32'],
      arch: [spec.arch],
      engineVariant: spec.engineVariant,
      downloadUrl,
      sha256,
      shimRoot: spec.id,
      shimFiles: variantShimFiles.get(spec.id),
      shimTemplates: [
        {
          source: 'templates/AutoTranslatorConfig.ini.template',
          target: 'BepInEx/config/AutoTranslatorConfig.ini',
        },
      ],
    })),
    readmeUrl: 'https://raw.githubusercontent.com/yumeshelf/addon-xunity-autotranslator/main/README.md',
    licenseUrl: 'https://raw.githubusercontent.com/yumeshelf/addon-xunity-autotranslator/main/LICENSE',
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  fs.writeFileSync(path.join(ROOT_DIR, 'manifest.json'), manifestJson);
  fs.writeFileSync(path.join(DIST_DIR, 'xunity-autotranslator.json'), manifestJson);
  console.log(`Built ${zipName} (sha256: ${sha256})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
