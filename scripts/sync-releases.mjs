#!/usr/bin/env node
/**
 * Syncs root `releases.json` (single source of truth) into:
 *   1. Root `CHANGELOG.md`
 *   2. `frontend/src/app/core/config/release-notes.generated.ts`
 *   3. `frontend/src/app/core/config/latest-release.generated.ts`
 *   4. `frontend/ngsw-config.json` (`appData`)
 *
 * Run with `--check` in CI to verify generated files and versions are in sync.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASES_PATH = path.join(ROOT, 'releases.json');
const CHANGELOG_PATH = path.join(ROOT, 'CHANGELOG.md');
const NGSW_CONFIG_PATH = path.join(ROOT, 'frontend/ngsw-config.json');
const WEB_GENERATED_PATH = path.join(
  ROOT,
  'frontend/src/app/core/config/release-notes.generated.ts',
);
const WEB_LATEST_GENERATED_PATH = path.join(
  ROOT,
  'frontend/src/app/core/config/latest-release.generated.ts',
);

const checkMode = process.argv.includes('--check');

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function loadReleases() {
  const raw = fs.readFileSync(RELEASES_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('releases.json must be a non-empty array.');
  }
  for (const entry of parsed) {
    if (!entry.version || !entry.date || !entry.title?.['zh-TW'] || !entry.title?.en) {
      throw new Error(`Invalid release entry: ${JSON.stringify(entry)}`);
    }
    if (!Array.isArray(entry.changes?.['zh-TW']) || !Array.isArray(entry.changes?.en)) {
      throw new Error(`Missing bilingual changes for version ${entry.version}`);
    }
  }
  return parsed;
}

function renderChangelog(releases) {
  const lines = [
    '# Changelog',
    '',
    '<!-- Auto-generated from releases.json. Run `node scripts/sync-releases.mjs` after editing releases.json. -->',
    '',
  ];

  for (const r of releases) {
    lines.push(`## v${r.version} (${r.date}) — ${r.title['zh-TW']}`);
    lines.push(`*${r.title.en}*`);
    lines.push('');
    for (const item of r.changes['zh-TW']) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function renderWebTs(releases) {
  const jsonPayload = JSON.stringify(releases, null, 2);
  return [
    '// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.',
    '// Do not edit manually.',
    '',
    'export interface LocalizedText {',
    "  readonly 'zh-TW': string;",
    '  readonly en: string;',
    '}',
    '',
    'export interface LocalizedChanges {',
    "  readonly 'zh-TW': readonly string[];",
    '  readonly en: readonly string[];',
    '}',
    '',
    'export interface ReleaseNoteEntry {',
    '  readonly version: string;',
    '  readonly date: string;',
    '  readonly title: LocalizedText;',
    '  readonly changes: LocalizedChanges;',
    '}',
    '',
    `export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = ${jsonPayload};`,
    '',
  ].join('\n');
}

function renderWebLatestTs(latestRelease) {
  const jsonPayload = JSON.stringify(latestRelease, null, 2);
  return [
    '// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.',
    '// Keeps the initial bundle lean by importing only the newest release entry.',
    '// Do not edit manually.',
    '',
    "import { ReleaseNoteEntry } from './release-notes.generated';",
    '',
    `export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = ${jsonPayload};`,
    '',
  ].join('\n');
}

function renderNgswConfig(latestRelease) {
  const existing = JSON.parse(fs.readFileSync(NGSW_CONFIG_PATH, 'utf8'));
  const updated = {
    ...existing,
    appData: {
      version: latestRelease.version,
      date: latestRelease.date,
      title: latestRelease.title,
      changes: latestRelease.changes,
    },
  };
  return `${JSON.stringify(updated, null, 2)}\n`;
}

function readNormalized(filePath) {
  return fs.existsSync(filePath)
    ? fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n')
    : null;
}

function writeOrCheck(filePath, expected) {
  const actual = readNormalized(filePath);
  if (checkMode) {
    if (actual !== expected) {
      console.error(`Out of sync: ${path.relative(ROOT, filePath)}`);
      return false;
    }
    return true;
  }
  if (actual !== expected) {
    fs.writeFileSync(filePath, expected, 'utf8');
    console.log(`Updated ${path.relative(ROOT, filePath)}`);
  }
  return true;
}

function checkVersionConsistency(latestVersion) {
  const baseSemver = latestVersion.split('-')[0];
  const escapedLatest = escapeRegExp(latestVersion);
  const escapedSemver = escapeRegExp(baseSemver);
  const checks = [
    {
      file: 'frontend/src/app/core/config/app-version.ts',
      pattern: new RegExp(`APP_VERSION\\s*=\\s*'${escapedLatest}'`),
      expected: latestVersion,
    },
    {
      file: 'frontend/package.json',
      pattern: new RegExp(`"version":\\s*"${escapedLatest}"`),
      expected: latestVersion,
    },
    {
      file: 'backend/src/config/settings.py',
      pattern: new RegExp(`app_version:\\s*str\\s*=\\s*"${escapedLatest}"`),
      expected: latestVersion,
    },
    {
      file: 'backend/pyproject.toml',
      pattern: new RegExp(`^version\\s*=\\s*"${escapedSemver}"`, 'm'),
      expected: baseSemver,
    },
  ];

  let ok = true;
  for (const check of checks) {
    const content = readNormalized(path.join(ROOT, check.file));
    if (!content || !check.pattern.test(content)) {
      console.error(`Version mismatch in ${check.file}: expected ${check.expected}`);
      ok = false;
    }
  }
  return ok;
}

const releases = loadReleases();
const changelogOk = writeOrCheck(CHANGELOG_PATH, renderChangelog(releases));
const webTsOk = writeOrCheck(WEB_GENERATED_PATH, renderWebTs(releases));
const webLatestTsOk = writeOrCheck(WEB_LATEST_GENERATED_PATH, renderWebLatestTs(releases[0]));
const ngswOk = writeOrCheck(NGSW_CONFIG_PATH, renderNgswConfig(releases[0]));

if (checkMode) {
  const versionsOk = checkVersionConsistency(releases[0].version);
  if (!changelogOk || !webTsOk || !webLatestTsOk || !ngswOk || !versionsOk) {
    console.error(
      'Release notes or version strings are out of sync. Run: node scripts/sync-releases.mjs',
    );
    process.exit(1);
  }
  console.log(`Release notes & versions verified (${releases[0].version}).`);
}
