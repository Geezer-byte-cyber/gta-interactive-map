import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkspacePath, workspacePath, resolveSection, readCalculatorDraft, readCraftingDraft } from '../src/workspaceRouting.js';

test('all workspace record URLs round trip, including encoded IDs', () => {
  for (const section of ['map', 'storages', 'orders', 'catalogue', 'crafting', 'admin']) {
    assert.deepEqual(parseWorkspacePath(workspacePath(section, 'id /#?')), { section, record: 'id /#?' });
    assert.deepEqual(parseWorkspacePath(workspacePath(section)), { section, record: null });
  }
});
test('handles unknown, malformed and calculator paths without inventing records', () => {
  assert.deepEqual(parseWorkspacePath('/not-a-workspace/abc'), { section: '', record: null });
  assert.deepEqual(parseWorkspacePath('/orders/%E0%A4%A'), { section: 'orders', record: null });
  assert.deepEqual(parseWorkspacePath('/orders/a/b'), { section: 'orders', record: null });
  assert.deepEqual(parseWorkspacePath('/calculator'), { section: 'calculator', record: null });
});
test('unauthorized direct links and history entries fall back to an allowed module', () => {
  assert.equal(resolveSection('admin', { map: false, orders: true, admin: false }, 'map'), 'orders');
  assert.equal(resolveSection('catalogue', { catalogue: false, storages: true }, 'storages'), 'storages');
  assert.equal(resolveSection('map', { map: false }), '');
  assert.equal(resolveSection('admin', { admin: true, map: true }), 'admin');
});
test('calculator drafts are account-scoped and malformed state is ignored', () => {
  const data = new Map([['knox-calculator-a', JSON.stringify({ quantities: { a: 2, b: -1, c: '4', d: '' }, menuName: 'Menu', search: 'foo', categoryId: 'cat' })], ['knox-calculator-b', '{bad json']]);
  const storage = { getItem: key => data.get(key) };
  assert.deepEqual(readCalculatorDraft('a', storage), { quantities: { a: 2, d: '' }, menuName: 'Menu', search: 'foo', categoryId: 'cat' });
  assert.deepEqual(readCalculatorDraft('b', storage), { quantities: {}, menuName: '', search: '', categoryId: 'all' });
  assert.deepEqual(readCalculatorDraft(null, storage), { quantities: {}, menuName: '', search: '', categoryId: 'all' });
});

test('crafting target persists only for its own account and validates quantities', () => {
  const storage = { getItem: key => key === 'knox-crafting-a' ? '{"desired":"18","calculatedDesired":"12"}' : '{"desired":"NaN","calculatedDesired":"-2"}' };
  assert.deepEqual(readCraftingDraft('a', storage), { desired: '18', calculatedDesired: '12' });
  assert.deepEqual(readCraftingDraft('b', storage), { desired: '1', calculatedDesired: '1' });
  assert.deepEqual(readCraftingDraft(null, storage), { desired: '1', calculatedDesired: '1' });
});
