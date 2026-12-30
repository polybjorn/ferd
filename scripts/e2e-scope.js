'use strict';
// What the browser-test job has to test. Everything, meaning every language,
// theme and browser, runs on a release commit (one that changes VERSION) and
// on a stable tag. A push or a pull request leaves out the tests tagged
// @release and the browsers in BETA_BROWSERS, and a beta tag adds those
// browsers. Catalog data runs the catalog tests, and Markdown and unit tests
// run nothing. Merges here are fast-forwards, so a commit that passed on its
// pull request is not run again on main, nor on a tag that asks for no more.
// Every doubt runs everything: a range git cannot read, a forge that does not
// answer.
//
// The lighthouse job asks here too, through its own job name. It has no such
// split: it audits the pages when a change can reach them, and a commit it has
// passed on is not audited again.
const { execFileSync } = require('node:child_process');
const { appendFileSync } = require('node:fs');

const UNTESTED = /\.md$|^tests\/js\/|^tests\/test_[^/]+\.py$/;
const CATALOG = /^catalog(-areas|-routes)?\.json$/;
// What the audited pages never load, on top of the two above. server.py starts
// the site the audit reads.
const OFF_PAGE = /^(android|\.github)\/|^tests\/e2e\/(?!server\.py$)|^playwright\.config\.js$/;
// The tests tagged @release and the parts every test stands on, so a change to
// one is tried in full before a release depends on it.
const FULL = /^(VERSION|package(-lock)?\.json|playwright\.config\.js|scripts\/e2e-scope\.js|vendor\/.+)$|^tests\/e2e\/((a11y|layout)\.spec|helpers)\.js$|^tests\/e2e\/server\.py$/;

// Playwright matches these against the file name, the title and the tags.
const CATALOG_TESTS = 'browse-|catalog|smoke';
const RELEASE_TESTS = '@release';
// One desktop and one phone, on two engines.
const PUSH_BROWSERS = 'chromium iphone';
const BETA_BROWSERS = 'firefox android';

/** @typedef {{ run: boolean, why: string, grep?: string, skip?: string, projects?: string }} Scope */

/**
 * @param {string[] | null} changed null when unreadable
 * @returns {Scope} grep: run only the tests matching it; skip: leave out the
 *   ones matching it; projects: run only these browsers
 */
function scopeOf(changed) {
  if (changed === null) return { run: true, why: 'everything, as the changed files could not be read' };
  if (changed.length === 0) return { run: true, why: 'everything, as the range holds no changed files' };
  const tested = changed.filter(f => !UNTESTED.test(f));
  if (tested.length === 0) return { run: false, why: 'only Markdown and unit tests changed' };
  const full = tested.find(f => FULL.test(f));
  if (full) return { run: true, why: `everything, as ${full} changed` };
  const some = { run: true, skip: RELEASE_TESTS, projects: PUSH_BROWSERS };
  if (tested.every(f => CATALOG.test(f))) return { ...some, why: 'the catalog tests, as only catalog data changed', grep: CATALOG_TESTS };
  return { ...some, why: 'two browsers, in English and the default theme' };
}

/**
 * @param {{ event: string, ref: string, changed: string[] | null, commit: string[] | null, prPassed: boolean, pushPassed: boolean }} s
 *   changed: the files the run covers; commit: the files the tagged commit
 *   itself changed; prPassed, pushPassed: whether this job has passed on the
 *   commit in a pull request, or in a push
 * @returns {Scope}
 */
function decide({ event, ref, changed, commit, prPassed, pushPassed }) {
  if (ref.startsWith('refs/tags/')) {
    // The push that passed held at least this commit, so it ran at least this.
    const ran = pushPassed && commit?.length ? scopeOf(commit) : null;
    if (ran?.run && !ran.projects) return { run: false, why: 'this commit passed everything on main' };
    if (!ref.includes('-beta.')) return { run: true, why: 'everything, for a stable release' };
    if (ran?.run && !ran.grep) {
      return { run: true, why: 'the browsers main leaves out, for a beta', skip: RELEASE_TESTS, projects: BETA_BROWSERS };
    }
    return { run: true, why: 'every browser, for a beta', skip: RELEASE_TESTS };
  }
  if (event === 'push' && prPassed) return { run: false, why: 'this commit passed on its pull request' };
  return scopeOf(changed);
}

/**
 * @param {Parameters<typeof decide>[0]} s
 * @returns {Scope}
 */
function decideAudit({ ref, event, changed, prPassed, pushPassed }) {
  if (ref.startsWith('refs/tags/')) {
    return pushPassed ? { run: false, why: 'this commit passed on main' } : { run: true, why: 'main has no pass for this commit' };
  }
  if (event === 'push' && prPassed) return { run: false, why: 'this commit passed on its pull request' };
  if (!changed?.length) return { run: true, why: 'the changed files could not be read' };
  const page = changed.find(f => ![UNTESTED, CATALOG, OFF_PAGE].some(re => re.test(f)));
  return page ? { run: true, why: `${page} changed` } : { run: false, why: 'nothing the audited pages load changed' };
}

/** @param {NodeJS.ProcessEnv} env @returns {string[] | null} */
function changedFiles(env) {
  const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  try {
    let from;
    if (env.EVENT_NAME === 'pull_request') from = git('merge-base', `origin/${env.BASE_REF}`, 'HEAD');
    else if (env.EVENT_NAME === 'push' && env.BEFORE && !/^0+$/.test(env.BEFORE)) from = env.BEFORE;
    else return null;
    // A rename prints only its new name, which would hide a stylesheet's old one.
    const out = git('diff', '--name-only', '--no-renames', from, 'HEAD');
    return out ? out.split('\n') : [];
  } catch {
    return null;
  }
}

/** The files the checked-out commit changed, null when git cannot say.
 * @returns {string[] | null} */
function commitFiles() {
  try {
    const out = execFileSync('git', ['diff', '--name-only', '--no-renames', 'HEAD^', 'HEAD'], { encoding: 'utf8' }).trim();
    return out ? out.split('\n') : [];
  } catch {
    return null;
  }
}

/**
 * Whether this job has passed on this commit for the event. A tag's own run
 * reports as a push too and is pending by now, so the latest result will not
 * do: it takes any success.
 * @param {NodeJS.ProcessEnv} env @param {string} event @returns {Promise<boolean>}
 */
async function passed(env, event) {
  if (env.EVENT_NAME !== 'push') return false;
  const context = `${env.GITHUB_WORKFLOW} / ${env.GITHUB_JOB} (${event})`;
  const url = `${env.GITHUB_SERVER_URL}/api/v1/repos/${env.GITHUB_REPOSITORY}/commits/${env.GITHUB_SHA}/statuses?state=success&limit=50`;
  try {
    const res = await fetch(url, { headers: { Authorization: `token ${env.TOKEN}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const hit = (await res.json()).some((/** @type {any} */ s) => s.context === context && s.status === 'success');
    console.log(`'${context}': ${hit ? 'passed' : 'no pass'}`);
    return hit;
  } catch (err) {
    console.log(`::warning::could not read the results for '${context}': ${err}`);
    return false;
  }
}

async function main() {
  const env = process.env;
  const audit = env.GITHUB_JOB === 'lighthouse';
  const { run, why, grep = '', skip = '', projects = '' } = (audit ? decideAudit : decide)({
    event: env.EVENT_NAME || '',
    ref: env.GITHUB_REF || '',
    changed: changedFiles(env),
    commit: commitFiles(),
    prPassed: await passed(env, 'pull_request'),
    pushPassed: await passed(env, 'push'),
  });
  console.log(`${run ? 'Running' : 'Skipping'} the ${audit ? 'audit' : 'browser tests'}: ${why}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `run=${run}\ngrep=${grep}\nskip=${skip}\nprojects=${projects}\n`);
}

if (require.main === module) main();
module.exports = { decide, decideAudit, CATALOG_TESTS, RELEASE_TESTS, PUSH_BROWSERS, BETA_BROWSERS };
