export const workspaceSections = ['map', 'storages', 'orders', 'catalogue', 'crafting', 'calculator'];
export function parseWorkspacePath(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  const section = parts[0];
  if (![...workspaceSections, 'admin'].includes(section)) return { section: '', record: null };
  if (parts.length !== 2 || section === 'calculator') return { section, record: null };
  try { return { section, record: decodeURIComponent(parts[1]) || null }; }
  catch { return { section, record: null }; }
}
export function workspacePath(section, record = null) {
  if (!section) return '/';
  return '/' + section + (record != null ? '/' + encodeURIComponent(record) : '');
}
export function resolveSection(requested, allowed, fallback = '') {
  if (allowed[requested]) return requested;
  if (allowed[fallback]) return fallback;
  return workspaceSections.find(section => allowed[section]) || '';
}
export function readCalculatorDraft(userId, storage) {
  const empty = { quantities: {}, menuName: '', search: '', categoryId: 'all' };
  if (!userId) return empty;
  try {
    const saved = JSON.parse(storage.getItem('knox-calculator-' + userId) || '{}');
    const quantities = Object.fromEntries(Object.entries(saved.quantities || {}).filter(([id, value]) => id && (value === '' || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0))));
    return { quantities, menuName: typeof saved.menuName === 'string' ? saved.menuName : '', search: typeof saved.search === 'string' ? saved.search : '', categoryId: typeof saved.categoryId === 'string' ? saved.categoryId : 'all' };
  } catch { return empty; }
}

export function readCraftingDraft(userId, storage) {
  const empty = { desired: '1', calculatedDesired: '1' };
  if (!userId) return empty;
  try {
    const draft = JSON.parse(storage.getItem('knox-crafting-' + userId) || '{}');
    const valid = value => typeof value === 'string' && Number.isSafeInteger(Number(value)) && Number(value) > 0;
    return { desired: draft.desired === '' || valid(draft.desired) ? draft.desired : '1', calculatedDesired: valid(draft.calculatedDesired) ? draft.calculatedDesired : '1' };
  } catch { return empty; }
}
