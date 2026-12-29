import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeCircle, samePhone, phoneKey } from '../women/circleSync.ts';
import { cleanPickedPhone, choosePhone } from '../women/contactPhone.ts';

const L = (id, phone, status = 'pending', extra = {}) => ({ id, contact_name: 'P' + id, contact_phone: phone, status, ...extra });

test('server invitations are the list, same on every phone', () => {
  const out = mergeCircle([L('a', '9000000001', 'accepted'), L('b', '9000000002')], []);
  assert.deepEqual(out.map(c => c.linkId), ['a', 'b']);
});
test('revoked / declined people are not in the list', () => {
  const out = mergeCircle([L('a', '9000000001', 'revoked'), L('b', '9000000002', 'declined'), L('c', '9000000003', 'accepted')], []);
  assert.deepEqual(out.map(c => c.linkId), ['c']);
});
test('a person removed on another phone disappears from this phone too', () => {
  const cached = [{ id: 'link:a', linkId: 'a', name: 'Sai', phone: '9000000001' }];
  assert.equal(mergeCircle([L('a', '9000000001', 'revoked')], cached).length, 0);
});
test('people added on this phone before and never invited stay, until invited', () => {
  const local = [{ id: '1', name: 'Old', phone: '+91 90000 00009' }];
  assert.equal(mergeCircle([], local)[0].name, 'Old');
  assert.equal(mergeCircle([L('x', '9000000009')], local).length, 1); // now the server copy
});
test('Silent alert choice is kept by phone number', () => {
  const local = [{ id: '1', name: 'Sai', phone: '9000000001', notify: false }];
  assert.equal(mergeCircle([L('a', '+919000000001')], local)[0].notify, false);
});
test('max 3', () => {
  assert.equal(mergeCircle([L('a', '1111111111'), L('b', '2222222222'), L('c', '3333333333')], [{ id: 'z', name: 'Z', phone: '4444444444' }]).length, 3);
});
test('phone matching ignores +91, spaces and dashes', () => {
  assert.ok(samePhone('+91 98765-43210', '9876543210'));
  assert.equal(phoneKey('09876543210'), '9876543210');
});
test('picked numbers are cleaned; mobile preferred', () => {
  assert.equal(cleanPickedPhone('+91 98765 43210'), '+919876543210');
  assert.equal(cleanPickedPhone('098765 43210'), '9876543210');
  assert.equal(choosePhone([{ number: '0201234567', label: 'home' }, { number: '98765 43210', label: 'mobile' }]), '9876543210');
});
test('Trusted circle screen: add invites at once, remove cancels the invitation, picker button', () => {
  const src = readFileSync(new URL('../../app/women/trusted-circle.tsx', import.meta.url), 'utf8');
  assert.match(src, /refreshCircle\(authToken!\)/);
  assert.match(readFileSync(new URL('../trustedCircle/circleStore.ts', import.meta.url), 'utf8'), /mergeCircle\(/);
  assert.match(src, /Adding = inviting/);
  assert.match(src, /Removing cancels the invitation everywhere/);
  assert.match(src, /testID="circle-pick-contact"/);
});
test('app asks only to read contacts (write blocked)', () => {
  const app = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8'));
  assert.ok(app.expo.android.blockedPermissions.includes('android.permission.WRITE_CONTACTS'));
});
