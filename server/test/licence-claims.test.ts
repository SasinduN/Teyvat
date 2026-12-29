/**
 * The company has no tourism licence or registration (SLTDA) yet, so nothing the site ships
 * may say or suggest that it has: pages, meta text, JSON-LD, llms.txt, seeds, imported content.
 * Text typed in the admin isn't covered. Change this once the client has a number to show.
 *
 * Photo licences ("CC BY 4.0", "the licence it's shared under") aren't claims: only the words
 * below are. Comments don't count.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '..', '..');
const CLAIM =
  /\b(licen[cs]ed|accredited|accreditation|certified|SLTDA|sri lanka tourism development|tourist board|tourism board|(government|board|officially|fully)[- ](approved|registered|recogni[sz]ed)|approved by|registered (with|by|tour|travel|guide|operator|driver|agen)|(tourism|tour operator'?s?|travel agen\w+) (licen[cs]e|registration))\b/i;
/** Not about us: a tour's rafting company, the guides at Sinharaja, a photo's licence. */
const ALLOWED = ['a licensed operator', 'a licensed guide', 'openly licensed photo'];

const files = (path: string): string[] =>
  statSync(join(ROOT, path)).isFile() ? [path] : readdirSync(join(ROOT, path)).flatMap((name) => files(`${path}/${name}`));

const claims = (text: string): string[] =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .replace(/^\s*(\/\/|--).*$/gm, '')
    .split('\n')
    .map((line) => ALLOWED.reduce((rest, phrase) => rest.split(phrase).join(''), line))
    .filter((line) => CLAIM.test(line));

test('nothing the site ships claims a licence or registration', () => {
  const shipped = ['index.html', 'src', 'shared', 'server/src', 'scripts/content', 'scripts/fixtures', 'db/migrations']
    .flatMap(files)
    .filter((f) => /\.(tsx?|json|html|sql|md)$/.test(f) && !f.startsWith('src/admin/'));
  assert.ok(shipped.length > 100, `only ${shipped.length} files read`);
  const found = shipped.flatMap((file) => claims(readFileSync(join(ROOT, file), 'utf8')).map((line) => `${file}: ${line.trim().slice(0, 160)}`));
  assert.deepEqual(found, []);
});

test('the check catches what it should', () => {
  for (const line of ['We are a licensed tour operator', 'SLTDA registered', 'Certified guides', 'Government-approved drivers', 'Registered with the tourist board', 'Our tourism licence']) {
    assert.equal(claims(line).length, 1, line);
  }
  for (const line of ['Rafting runs with a licensed operator, and', 'Photo licence: CC BY 4.0', 'license: photo.license', "the company's full registered name"]) {
    assert.equal(claims(line).length, 0, line);
  }
});
