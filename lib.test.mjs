import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, missing, isCopyable, entryUri, b64url } from './public/lib.js';

test('chunk', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 40), []);
});

test('missing keeps order and counts duplicates', () => {
  assert.deepEqual(missing(['a', 'b', 'a', 'c', 'a'], ['a', 'c']), ['b', 'a', 'a']);
  assert.deepEqual(missing(['a', 'b'], ['a', 'b', 'x']), []);
  assert.deepEqual(missing(['a'], []), ['a']);
});

test('isCopyable', () => {
  assert.ok(isCopyable('spotify:track:abc'));
  assert.ok(isCopyable('spotify:episode:abc'));
  assert.ok(!isCopyable('spotify:local:Artist:Album:Title:180'));
  assert.ok(!isCopyable(undefined));
});

test('entryUri reads item then track', () => {
  assert.equal(entryUri({ item: { uri: 'spotify:track:1' } }), 'spotify:track:1');
  assert.equal(entryUri({ track: { uri: 'spotify:track:2' } }), 'spotify:track:2');
  assert.equal(entryUri({ item: null }), undefined);
});

test('b64url is url-safe without padding', () => {
  assert.equal(b64url(new Uint8Array([251, 255, 191])), '-_-_');
  assert.equal(b64url(new Uint8Array([1])), 'AQ');
});
