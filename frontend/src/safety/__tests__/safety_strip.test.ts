// 18 Dec 2026 voice safety: the strip after the phrase tells the truth and
// always offers Call 112 while help may be needed.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { _resetStripForTests, getStrip, setStrip, hideStrip, stripActions, stripText, subscribeStrip } from '../safetyStrip.ts';

beforeEach(() => _resetStripForTests());

test('hidden until the phrase is heard', () => {
  assert.equal(getStrip().status, 'hidden');
  assert.equal(stripText(getStrip()), '');
});

test('sent: says how many people, offers I am safe and Call 112', () => {
  setStrip({ status: 'sent', sent: 3, alertAt: '2026-12-18T14:12:00Z' });
  assert.equal(stripText(getStrip()), 'Alert sent to 3 people');
  assert.deepEqual(stripActions(getStrip()), { safe: true, retry: false, call112: true });
  setStrip({ status: 'sent', sent: 1 });
  assert.equal(stripText(getStrip()), 'Alert sent to 1 person');
});

test('failed or nobody reached: never claims success, offers Try again and Call 112', () => {
  for (const status of ['failed', 'nobody'] as const) {
    setStrip({ status });
    const a = stripActions(getStrip());
    assert.equal(a.call112, true);
    assert.equal(a.retry, true);
    assert.equal(a.safe, false);
    assert.doesNotMatch(stripText(getStrip()), /sent to/);
  }
});

test('guest: recording + Call 112 only', () => {
  setStrip({ status: 'guest', evidenceStarted: true });
  assert.deepEqual(stripActions(getStrip()), { safe: false, retry: false, call112: true });
});

test('Call 112 is offered while sending, so she never waits for the network to call', () => {
  setStrip({ status: 'sending' });
  assert.equal(stripActions(getStrip()).call112, true);
});

test('cleared: no more buttons once her circle was told she is safe', () => {
  setStrip({ status: 'cleared' });
  assert.deepEqual(stripActions(getStrip()), { safe: false, retry: false, call112: false });
  assert.equal(stripText(getStrip()), 'Your circle was told you are safe');
});

test('hide resets everything and subscribers hear it', () => {
  const seen: string[] = [];
  subscribeStrip((s) => seen.push(s.status));
  setStrip({ status: 'sent', sent: 2, alertAt: 'x' });
  hideStrip();
  assert.deepEqual(seen, ['sent', 'hidden']);
  assert.equal(getStrip().alertAt, null);
});
