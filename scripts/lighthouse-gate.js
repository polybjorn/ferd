'use strict';
// Grades a site-audit --json report: accessibility, best practices and SEO at
// 100 on phone and desktop for every page named, and no other finding on any
// page in the report. An exception belongs in site-audit.json, which
// site-audit reads before it reports. Its "check by eye" lines are not findings
// to site-audit either, so they are printed and do not fail the job.
// A failed request to a map tile host is a note too, one per page: the audit
// loads the live tiles, so an outage or a throttle there would otherwise fail
// the job on a page ferd did not change. The e2e suite stubs the tiles
// (tests/e2e/helpers.js), so that is where the map is tested.
// On a published map, a best-practices score short only for low-resolution
// images is a note as well: the tile hosts serve one size, below what a phone's
// screen asks for.
// The scores are read from the report rather than from its findings, so a
// renamed finding kind cannot turn this into a check that always passes, and a
// page or a form with no scores at all fails.
//
// Usage: node scripts/lighthouse-gate.js <report.json> <page url>...
const { readFileSync } = require('node:fs');

const FLOORS = { accessibility: 100, 'best-practices': 100, seo: 100 };
const FORMS = ['mobile', 'desktop'];
const SCORES = 'lighthouse scores';
const NOTE = 'check by eye';
const TILE_HOST = /(^|\.)tile\.(openstreetmap|opentopomap)\.org$/;

const LOW_RES = 'Serves images with low resolution';
const LOW_RES_FINDING = new RegExp(`^best-practices \\d+ on \\w+, needs 100: ${LOW_RES}$`);

/** @param {string} url */
const isMap = url => new URL(url).pathname.startsWith('/u/');

/** @param {string} detail a request finding, "<url> <why>" */
function tileRequest(detail) {
  try {
    return TILE_HOST.test(new URL(detail.split(' ')[0]).hostname);
  } catch {
    return false;
  }
}

/**
 * @param {any} report site-audit's --json output
 * @param {string[]} pages the page URLs that must carry scores
 * @returns {{ failures: string[], notes: string[] }}
 */
function grade(report, pages) {
  const failures = [];
  const notes = [];
  const byUrl = (report && report.pages) || {};
  for (const url of pages) {
    const page = byUrl[url];
    if (!page) {
      failures.push(`${url}: not in the report`);
      continue;
    }
    for (const form of FORMS) {
      const result = page.lighthouse && page.lighthouse[form];
      if (!result || !result.scores) {
        failures.push(`${url}: no Lighthouse result on ${form}`);
        continue;
      }
      for (const [category, floor] of Object.entries(FLOORS)) {
        const score = result.scores[category];
        if (typeof score !== 'number') failures.push(`${url}: no ${category} score on ${form}`);
        else if (score < floor) {
          const why = (result.failed || []).filter((/** @type {string} */ f) => f.startsWith(`${category}: `))
            .map((/** @type {string} */ f) => f.slice(category.length + 2));
          if (isMap(url) && category === 'best-practices' && why.length === 1 && why[0] === LOW_RES) {
            notes.push(`${url}: ${category} ${score} on ${form}: ${LOW_RES}`);
            continue;
          }
          failures.push(`${url}: ${category} ${score} on ${form}, needs ${floor}${why.length ? `: ${why.join('; ')}` : ''}`);
        }
      }
    }
  }
  for (const [url, page] of Object.entries(byUrl)) {
    const tiles = /** @type {string[]} */ ([]);
    for (const f of (/** @type {any} */ (page)).findings || []) {
      if (f.kind === SCORES) continue;
      if (f.kind === NOTE) notes.push(`${url}: ${f.detail}`);
      else if (f.kind === 'request' && tileRequest(f.detail)) tiles.push(f.detail);
      // A run that failed outright is already a missing score above, but its
      // message says why.
      else if (f.kind === 'lighthouse' && isMap(url) && LOW_RES_FINDING.test(f.detail)) continue;
      else if (f.kind === 'lighthouse') failures.push(`${url}: ${f.detail}`);
      else failures.push(`${url}: ${f.kind}: ${f.detail}`);
    }
    if (tiles.length) notes.push(`${url}: ${tiles.length} map tile requests failed, first ${tiles[0]}`);
  }
  return { failures: [...new Set(failures)], notes };
}

function main() {
  const [path, ...pages] = process.argv.slice(2);
  if (!path || !pages.length) {
    console.error('usage: node scripts/lighthouse-gate.js <report.json> <page url>...');
    process.exit(2);
  }
  const { failures, notes } = grade(JSON.parse(readFileSync(path, 'utf8')), pages);
  if (notes.length) {
    console.log(`To check by eye (${notes.length}):`);
    for (const n of notes) console.log(`  ${n}`);
  }
  if (failures.length) {
    console.log(`Site audit failed (${failures.length}):`);
    for (const f of failures) console.log(`  ${f}`);
    process.exit(1);
  }
  console.log(`Lighthouse at 100 for accessibility, best practices and SEO on ${pages.length} pages, phone and desktop, and no other findings.`);
}

if (require.main === module) main();
module.exports = { grade };
