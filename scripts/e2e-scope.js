'use strict';
// What the browser-test job has to test. Merges here are fast-forwards, so a
// push to main is a commit its pull request already ran the suite on, and
// nothing the app serves or the browser tests load is Markdown or a unit test.
// A change to the catalog or to code runs the part of the suite it can break;
// a tag runs all of it, so nothing is released on a partial run.
// Every doubt runs the suite: a tag, a file no rule below names, a range git
// cannot read, a forge that does not answer.
const { execFileSync } = require('node:child_process');
const { appendFileSync } = require('node:fs');

const UNTESTED = /\.md$|^tests\/js\/|^tests\/test_[^/]+\.py$/;
const CATALOG = /^catalog(-areas|-routes)?\.json$/;
// Stylesheets and translations are left out on purpose: they are what makes a
// label too long in one language only.
const CODE = /^app\/(?!(.*\/)?(i18n|languages)[^/]*$).+\.js$|^tools\/.+\.py$/;

// Playwright matches these against the file name and the title. A spec or a
// language added later is not in SKIPPED_LOCALES, so it runs.
const CATALOG_TESTS = 'browse-|catalog|smoke';
const SKIPPED_LOCALES = 'nb-NO|sv-SE|da-DK';

/**
 * @param {{ event: string, ref: string, changed: string[] | null, prState: string | null }} s
 *   changed: the files the run covers, null when unreadable; prState: this
 *   job's last result on the commit's pull request, null when there is none
 * @returns {{ run: boolean, why: string, grep?: string, skip?: string }}
 *   grep: run only the tests matching it; skip: leave out the ones matching it
 */
function decide({ event, ref, changed, prState }) {
  if (ref.startsWith('refs/tags/')) return { run: true, why: 'a tag runs everything' };
  if (event === 'push' && prState === 'success') {
    return { run: false, why: 'this commit passed the browser tests on its pull request' };
  }
  if (changed === null) return { run: true, why: 'the changed files could not be read' };
  if (changed.length === 0) return { run: true, why: 'the range holds no changed files' };
  const tested = changed.filter(f => !UNTESTED.test(f));
  if (tested.length === 0) return { run: false, why: 'only Markdown and unit tests changed' };
  if (tested.every(f => CATALOG.test(f))) {
    return { run: true, why: 'only catalog data changed, so only the catalog tests', grep: CATALOG_TESTS };
  }
  const other = tested.find(f => !CATALOG.test(f) && !CODE.test(f));
  if (other) return { run: true, why: `${other} can affect any test` };
  return { run: true, why: 'only code changed, so the layout in English and German', skip: SKIPPED_LOCALES };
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

/** @param {NodeJS.ProcessEnv} env @returns {Promise<string | null>} */
async function prState(env) {
  if (env.EVENT_NAME !== 'push') return null;
  const context = `${env.GITHUB_WORKFLOW} / ${env.GITHUB_JOB} (pull_request)`;
  const url = `${env.GITHUB_SERVER_URL}/api/v1/repos/${env.GITHUB_REPOSITORY}/commits/${env.GITHUB_SHA}/status`;
  try {
    const res = await fetch(url, { headers: { Authorization: `token ${env.TOKEN}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // The combined status holds the latest result per context.
    const hit = ((await res.json()).statuses || []).find((/** @type {any} */ s) => s.context === context);
    console.log(`'${context}': ${hit ? hit.status : 'none'}`);
    return hit ? hit.status : null;
  } catch (err) {
    console.log(`::warning::could not read the pull request's result for '${context}': ${err}`);
    return null;
  }
}

async function main() {
  const env = process.env;
  const { run, why, grep = '', skip = '' } = decide({
    event: env.EVENT_NAME || '',
    ref: env.GITHUB_REF || '',
    changed: changedFiles(env),
    prState: await prState(env),
  });
  console.log(`${run ? 'Running' : 'Skipping'} the browser tests: ${why}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `run=${run}\ngrep=${grep}\nskip=${skip}\n`);
}

if (require.main === module) main();
module.exports = { decide, CATALOG_TESTS, SKIPPED_LOCALES };
