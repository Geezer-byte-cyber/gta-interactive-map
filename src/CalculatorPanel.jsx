import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { readCalculatorDraft } from './workspaceRouting';
import { ArrowLeft, Plus, Search, Trash2, Calculator, X } from 'lucide-react';

const money = value => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Number(value || 0));

export default function CalculatorPanel({ onClose, userId, previewCategories = null }) {
  const [initial] = useState(() => { try { return readCalculatorDraft(userId, window.localStorage); } catch { return readCalculatorDraft(null); } });
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [quantities, setQuantities] = useState(initial.quantities);
  const [search, setSearch] = useState(initial.search);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [menuName, setMenuName] = useState(initial.menuName);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [{ data: categoryRows, error: categoryError }, { data: itemRows, error: itemError }] = await Promise.all([
        supabase.from('catalogue_categories').select('id,name').order('name'),
        supabase.from('catalogue_items').select('id,category_id,name,description,price').order('name')
      ]);
      if (!alive) return;
      if (categoryError || itemError) setNotice(categoryError?.message || itemError?.message || 'Could not load catalogue prices.');
      else {
        const allowed = (categoryRows || []).filter(c => !previewCategories || previewCategories.some(p => p.categoryId === c.id && p.canView));
        const visible = (itemRows || []).filter(item => allowed.some(c => c.id === item.category_id));
        setCategories(allowed); setItems(visible);
        setCategoryId(current => current === 'all' || allowed.some(c => c.id === current) ? current : 'all');
        setQuantities(current => Object.fromEntries(Object.entries(current).filter(([id]) => visible.some(item => String(item.id) === id))));
      }
      setLoading(false);
    };
    load();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!userId) return;
    try { localStorage.setItem('knox-calculator-' + userId, JSON.stringify({ quantities, menuName, search, categoryId })); } catch {}
  }, [userId, quantities, menuName, search, categoryId]);

  const filteredItems = useMemo(() => items.filter(item =>
    (categoryId === 'all' || item.category_id === categoryId) &&
    `${item.name} ${item.description || ''} ${categories.find(category => category.id === item.category_id)?.name || ''}`.toLowerCase().includes(search.toLowerCase())
  ), [items, categories, categoryId, search]);

  const menuItems = useMemo(() => items.filter(item => Object.hasOwn(quantities, item.id)), [items, quantities]);
  const total = menuItems.reduce((sum, item) => sum + Number(item.price || 0) * Number(quantities[item.id] || 0), 0);
  const addItem = item => setQuantities(current => ({ ...current, [item.id]: Math.max(0, Number(current[item.id] || 0)) + 1 }));
  const updateQuantity = (id, value) => {
    if (value === '') { setQuantities(current => ({ ...current, [id]: '' })); return; }
    const quantity = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(Number(value) || 0)));
    setQuantities(current => ({ ...current, [id]: quantity }));
  };
  const removeItem = id => setQuantities(current => { const next = { ...current }; delete next[id]; return next; });

  return <main className="calculator-page">
    <div className="calculator-wrap">
      <div className="calculator-external-notice">
        NOTE: These are EXTERNAL PRICES
      </div>
      <div className="crafting-heading">
        <div><div className="eyebrow">KNOX HQ • MENU COSTING</div><h2>Price Calculator</h2><p>Add catalogue items to a menu and calculate the total cost.</p></div>
        <button className="outline-btn" onClick={onClose}><ArrowLeft size={15}/> Back</button>
      </div>
      {notice && <div className="crafting-notice">{notice}<button onClick={() => setNotice('')}><X size={14}/></button></div>}
      <div className="calculator-layout">
        <section className="calculator-panel">
          <h3><Search size={17} style={{verticalAlign:'middle',marginRight:7}}/>Catalogue prices</h3>
          <div className="calculator-controls">
            <label className="search"><Search size={15}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search items..."/></label>
            <select value={categoryId} onChange={event => setCategoryId(event.target.value)}><option value="all">All categories</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          </div>
          {loading ? <div className="calculator-empty">Loading catalogue prices...</div> : filteredItems.length ? <div className="calculator-item-list">
            {filteredItems.map(item => <div className="calculator-item" key={item.id}>
              <div className="calculator-item-copy"><strong>{item.name}</strong><small>{categories.find(category => category.id === item.category_id)?.name || 'Catalogue item'}</small></div>
              <span className="calculator-item-price">{money(item.price)}</span>
              <button className="outline-btn" onClick={() => addItem(item)}><Plus size={14}/> Add</button>
            </div>)}
          </div> : <div className="calculator-empty">{items.length ? 'No items match your search.' : 'No catalogue items are available to calculate.'}</div>}
        </section>
        <section className="calculator-panel">
          <h3><Calculator size={18} style={{verticalAlign:'middle',marginRight:7}}/>Menu calculator</h3>
          <input className="calculator-menu-title" value={menuName} onChange={event => setMenuName(event.target.value)} placeholder="Menu name (optional)"/>
          {menuItems.length ? <>
            <div className="calculator-menu-lines">
              {menuItems.map(item => <div className="calculator-menu-line" key={item.id}>
                <div><strong>{item.name}</strong><small>{money(item.price)} each</small></div>
                <input aria-label={`Quantity for ${item.name}`} type="number" min="0" step="1" value={quantities[item.id]} onChange={event => updateQuantity(item.id,event.target.value)}/>
                <span className="calculator-line-total">{money(Number(item.price || 0) * Number(quantities[item.id] || 0))}</span>
                <button className="calculator-remove" onClick={() => removeItem(item.id)} title={`Remove ${item.name}`}><Trash2 size={14}/></button>
              </div>)}
            </div>
            <div className="calculator-total"><span>TOTAL MENU COST</span><strong>{money(total)}</strong></div>
            <button className="outline-btn" style={{marginTop:12}} onClick={() => setQuantities({})}><Trash2 size={14}/> Clear menu</button>
          </> : <div className="calculator-empty">Your menu is empty. Add catalogue items to calculate the total cost.</div>}
        </section>
      </div>
    </div>
  </main>;
}

