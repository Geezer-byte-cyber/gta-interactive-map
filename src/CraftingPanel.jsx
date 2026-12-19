import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { readCraftingDraft } from './workspaceRouting';
import { Plus, X, Save, Trash2, Calculator, Search, ArrowLeft, BookOpen } from 'lucide-react';

const emptyRecipe = () => ({ name: '', description: '', output_name: '', output_quantity: 1, is_hidden: false, ingredients: [{ name: '', quantity: 1 }] });
const numberText = value => Number.isInteger(value) ? String(value) : Number(value.toFixed(3)).toString();
const matchesWordStarts = (text, query) => {
  const words = String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  const terms = String(query || '').toLowerCase().trim().match(/[a-z0-9]+/g) || [];
  return terms.length > 0 && terms.every(term => words.some(word => word.startsWith(term)));
};

export default function CraftingPanel({ onClose, permissions = {}, recordId, onRecordChange, userId }) {
  const [initialAmount] = useState(() => { try { return readCraftingDraft(userId, window.localStorage); } catch { return readCraftingDraft(null); } });
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(emptyRecipe());
  const [desired, setDesired] = useState(initialAmount.desired);
  const [calculatedDesired, setCalculatedDesired] = useState(initialAmount.calculatedDesired);
  const selectedRecipeId = recordId && recordId !== 'library' ? recordId : '';
  const [recipeSearch, setRecipeSearch] = useState('');
  const [showRecipeResults, setShowRecipeResults] = useState(false);
  const [expandedLinks, setExpandedLinks] = useState({});
  const [saving, setSaving] = useState(false);
  const activeTab = recordId === 'library' && (permissions.isOwner || permissions.canViewLibrary) ? 'library' : 'calculator';
  const [unevenPromptOpen, setUnevenPromptOpen] = useState(false);

  useEffect(() => {
    if (!userId) return;
    try { localStorage.setItem('knox-crafting-' + userId, JSON.stringify({ desired, calculatedDesired })); } catch {}
  }, [userId, desired, calculatedDesired]);

  const canAdd = permissions.isOwner || permissions.canAdd;
  const canEdit = permissions.isOwner || permissions.canEdit;
  const canDelete = permissions.isOwner || permissions.canDelete;
  const canViewHidden = permissions.isOwner || permissions.canViewHidden;
  const canViewLibrary = permissions.isOwner || permissions.canViewLibrary;

  const load = async () => {
    setLoading(true);
    let query = supabase.from('crafting_recipes').select('*').order('name');
    if (!canViewHidden) query = query.eq('is_hidden', false);
    const { data, error } = await query;
    if (error) setNotice(error.message);
    else {
      setRecipes(data || []);

    }
    setLoading(false);
  };
  useEffect(() => { load(); }, [canViewHidden]);

  const selectedRecipe = recipes.find(r => String(r.id) === selectedRecipeId && (canViewHidden || !r.is_hidden));
  useEffect(() => {
    if (selectedRecipeId) { setRecipeSearch(selectedRecipe?.name || ''); setShowRecipeResults(false); }
    else if (activeTab === 'library') { setRecipeSearch(''); setShowRecipeResults(false); }
    setExpandedLinks({});
    setEditing(null); setUnevenPromptOpen(false);
  }, [selectedRecipeId, selectedRecipe?.name, activeTab]);
  const selectRecipe = id => onRecordChange(id ? String(id) : null);
  useEffect(() => {
    const reset = () => { setRecipeSearch(''); setShowRecipeResults(false); };
    window.addEventListener('popstate', reset);
    return () => window.removeEventListener('popstate', reset);
  }, []);

  const target = Math.max(0, Number(calculatedDesired) || 0);
  const totals = new Map();
  const findLinkedRecipe = (ingredientName, parentId) => recipes.find(r => r.id !== parentId &&
    (r.output_name || r.name).trim().toLowerCase() === ingredientName.trim().toLowerCase());
  const collectRawMaterials = (recipe, outputAmount, path = []) => {
    if (!recipe || path.includes(recipe.id) || path.length > 12) return;
    const multiplier = outputAmount / Number(recipe.output_quantity || 1);
    (recipe.ingredients || []).forEach(ingredient => {
      const amount = Number(ingredient.quantity) * multiplier;
      const linked = findLinkedRecipe(ingredient.name, recipe.id);
      if (linked && !path.includes(linked.id)) collectRawMaterials(linked, amount, [...path, recipe.id]);
      else {
        const key = ingredient.name.trim().toLowerCase();
        const previous = totals.get(key);
        totals.set(key, { name: previous?.name || ingredient.name, quantity: (previous?.quantity || 0) + amount });
      }
    });
  };
  if (selectedRecipe && target > 0) collectRawMaterials(selectedRecipe, target);
  const getCalculatedIngredientAmounts = (recipe, outputAmount, path = []) => {
    if (!recipe || path.includes(recipe.id) || path.length > 12) return [];
    const multiplier = outputAmount / Number(recipe.output_quantity || 1);
    return (recipe.ingredients || []).flatMap(ingredient => {
      const amount = Number(ingredient.quantity) * multiplier;
      const linked = findLinkedRecipe(ingredient.name, recipe.id);
      return [amount, ...(linked ? getCalculatedIngredientAmounts(linked, amount, [...path, recipe.id]) : [])];
    });
  };
  const calculatedAmounts = selectedRecipe && target > 0
    ? getCalculatedIngredientAmounts(selectedRecipe, target)
    : [];
  const hasUnevenAmounts = calculatedAmounts.some(amount => Math.abs(amount - Math.round(amount)) > 0.000001);
  let suggestedTarget = Math.ceil(target) + 1;
  if (hasUnevenAmounts) {
    for (let candidate = Math.max(1, Math.ceil(target) + (Number.isInteger(target) ? 1 : 0)); candidate <= Math.ceil(target) + 10000; candidate += 1) {
      const amounts = getCalculatedIngredientAmounts(selectedRecipe, candidate);
      if (amounts.every(amount => Math.abs(amount - Math.round(amount)) <= 0.000001)) {
        suggestedTarget = candidate;
        break;
      }
    }
  }
  const renderRecipeBreakdown = (recipe, outputAmount, path = [], depth = 0) => {
    if (!recipe || path.includes(recipe.id) || depth > 12) return null;
    const multiplier = outputAmount / Number(recipe.output_quantity || 1);
    return <article className="crafting-linked-card" key={recipe.id + '-' + depth} style={{marginLeft: Math.min(depth, 4) * 12}}>
      <div className="eyebrow">{depth === 0 ? 'MAIN RECIPE' : 'LINKED RECIPE'}</div>
      <strong>{numberText(outputAmount)} × {recipe.name}</strong>
      <div className="ingredient-list">{(recipe.ingredients || []).map((ingredient, index) => {
        const amount = Number(ingredient.quantity) * multiplier;
        const linked = findLinkedRecipe(ingredient.name, recipe.id);
        const key = recipe.id + ':' + ingredient.name.toLowerCase();
        const expanded = expandedLinks[key] === true;
        const canExpand = linked && !path.includes(linked.id) && depth < 12;
        return <div className="ingredient-row" key={index}>
          <span>{canExpand ? <button type="button" className="crafting-ingredient-link" onClick={() => setExpandedLinks(current => ({ ...current, [key]: !current[key] }))}>{ingredient.name} <span>{expanded ? '− Hide recipe' : '+ View recipe'}</span></button> : ingredient.name}</span>
          <strong>{numberText(amount)}</strong>
          {canExpand && expanded && <div className="crafting-nested-recipe">{renderRecipeBreakdown(linked, amount, [...path, recipe.id], depth + 1)}</div>}
        </div>;
      })}</div>
    </article>;
  };
  const visibleRecipes = useMemo(() => recipes.filter(r =>
    (canViewHidden || !r.is_hidden) &&
    (!search.trim() || matchesWordStarts(`${r.name} ${r.output_name} ${r.description} ${(r.ingredients || []).map(i => i.name).join(' ')}`, search))
  ), [recipes, search, canViewHidden]);

  const setDraftField = (key, value) => setDraft(current => ({ ...current, [key]: value }));
  const setIngredient = (index, key, value) => setDraft(current => ({
    ...current, ingredients: current.ingredients.map((item, i) => i === index ? { ...item, [key]: value } : item)
  }));
  const openNew = () => { setDraft(emptyRecipe()); setEditing('new'); };
  const openEdit = recipe => { setDraft({ ...recipe, ingredients: (recipe.ingredients || []).map(i => ({ ...i })) }); setEditing(recipe.id); };

  const save = async event => {
    event.preventDefault();
    if (!draft.name.trim() || !Number.isInteger(Number(draft.output_quantity)) || Number(draft.output_quantity) < 1) {
      setNotice('Enter the item name and a whole-number output quantity.'); return;
    }
    const ingredients = draft.ingredients.map(i => ({ name: i.name.trim(), quantity: Number(i.quantity) })).filter(i => i.name && Number.isFinite(i.quantity) && i.quantity > 0);
    if (!ingredients.length || ingredients.length !== draft.ingredients.filter(i => i.name.trim()).length) {
      setNotice('Each ingredient needs a name and a quantity greater than zero.'); return;
    }
    if (ingredients.some(i => !Number.isInteger(i.quantity))) {
      setNotice('Ingredient quantities must be whole numbers. Decimal quantities are not allowed.'); return;
    }
    setSaving(true);
    const itemName = draft.name.trim();
    const payload = { name: itemName, description: draft.description || '', output_name: itemName, output_quantity: Number(draft.output_quantity), ingredients, is_hidden: draft.is_hidden === true };
    const result = editing === 'new'
      ? await supabase.from('crafting_recipes').insert({ ...payload, created_by: (await supabase.auth.getUser()).data.user?.id })
      : await supabase.from('crafting_recipes').update(payload).eq('id', editing);
    setSaving(false);
    if (result.error) { setNotice(result.error.message); return; }
    setEditing(null); setNotice('Recipe saved.'); await load();
  };
  const remove = async recipe => {
    if (!canDelete || !window.confirm(`Delete recipe "${recipe.name}"?`)) return;
    const { error } = await supabase.from('crafting_recipes').delete().eq('id', recipe.id);
    if (error) setNotice(error.message); else { setNotice('Recipe deleted.'); await load(); }
  };

  return (
    <div className="crafting-page">
      <div className="crafting-heading">
        <div><div className="eyebrow">KNOX HQ • WORKSHOP</div><h2>Crafting</h2><p>Choose what you're making and calculate exactly what you need.</p></div>
        <button className="outline-btn" onClick={recordId ? () => { setRecipeSearch(""); onRecordChange(null); } : onClose}><ArrowLeft size={15}/> {recordId ? "All recipes" : "Back"}</button>
      </div>
      <div className="crafting-tabs">
        <button className={activeTab === 'calculator' ? 'active' : ''} onClick={() => { setRecipeSearch(''); onRecordChange(null); }}><Calculator size={15}/> Crafting calculator</button>
        {canViewLibrary && <button className={activeTab === 'library' ? 'active' : ''} onClick={() => onRecordChange('library')}><BookOpen size={15}/> Recipe library</button>}
      </div>
      {notice && <div className="crafting-notice">{notice}<button onClick={() => setNotice('')}><X size={14}/></button></div>}
      {loading ? <p>Loading crafting data...</p> : activeTab === 'calculator' ? (
        <section className="crafting-calculator">
          <div className="calculator-head"><Calculator size={17}/> WHAT ARE YOU MAKING?</div>{selectedRecipeId && !selectedRecipe && <div className="crafting-empty">This recipe is unavailable or you no longer have access.</div>}
          {!recipes.length ? <div className="crafting-empty">No recipes are available yet.</div> : <>
            <label className="crafting-select-recipe">I want to make
              <div className="crafting-recipe-picker">
                <div className="crafting-recipe-search">
                  <Search size={17}/>
                  <input
                    type="search"
                    value={recipeSearch}
                    placeholder="Start typing an item name..."
                    autoComplete="off"
                    onFocus={() => setShowRecipeResults(true)}
                    onChange={e => {
                      setRecipeSearch(e.target.value);
                      selectRecipe('');
                      setShowRecipeResults(true);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Escape') setShowRecipeResults(false);
                      if (e.key === 'Enter') {
                        const match = recipes.find(recipe => matchesWordStarts(recipe.name, recipeSearch));
                        if (match) {
                          e.preventDefault();
                          selectRecipe(match.id);
                          setRecipeSearch(match.name);
                          setShowRecipeResults(false);
                          setExpandedLinks({});
                        }
                      }
                    }}
                  />
                  {recipeSearch && <button type="button" onClick={() => { setRecipeSearch(''); selectRecipe(''); setShowRecipeResults(true); }}>Clear</button>}
                </div>
                {showRecipeResults && recipeSearch.trim() && <div className="crafting-recipe-results">
                  {recipes.filter(recipe => matchesWordStarts(recipe.name, recipeSearch)).slice(0, 10).map(recipe => <button
                    type="button"
                    key={recipe.id}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => {
                      selectRecipe(recipe.id);
                      setRecipeSearch(recipe.name);
                      setShowRecipeResults(false);
                      setExpandedLinks({});
                    }}
                  >
                    <span>{recipe.name}</span><small>Select recipe</small>
                  </button>)}
                  {!recipes.some(recipe => matchesWordStarts(recipe.name, recipeSearch)) && <p>No matching recipes found.</p>}
                </div>}
              </div>
            </label>
            <label className="desired-output">How many do you need?
              <input type="number" min="1" step="1" value={desired}
                onChange={e => setDesired(e.target.value)}
                onBlur={() => { const value = String(Math.max(1, Math.floor(Number(desired) || 1))); setDesired(value); setCalculatedDesired(value); setUnevenPromptOpen(true); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); const value = String(Math.max(1, Math.floor(Number(desired) || 1))); setDesired(value); setCalculatedDesired(value); setUnevenPromptOpen(true); } }}/>
            </label>
            {selectedRecipe && target > 0 && <>
              <div className="recipe-output"><span>YOUR TARGET</span><strong>{numberText(target)} × {selectedRecipe.name}</strong></div>
              <div className="ingredient-list crafting-total-list">
                <div className="ingredient-title">TOTAL RAW MATERIALS REQUIRED</div>
                {[...totals.values()].map(item => <div className="ingredient-row" key={item.name}><span>{item.name}</span><strong>{numberText(item.quantity)}</strong></div>)}
                {!totals.size && <p>No raw materials are listed for this recipe.</p>}
              </div>
              <div className="crafting-linked-recipes">
                <h3>RECIPE BREAKDOWN</h3>
                <p className="crafting-breakdown-hint">Select any highlighted ingredient to open its recipe.</p>
                {renderRecipeBreakdown(selectedRecipe, target)}
              </div>
            </>}
          </>}
        </section>
      ) : (
        <section className="crafting-library">
          <div className="crafting-toolbar">
            <label className="search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search recipes, outputs or ingredients..."/></label>
            {canAdd && <button className="add-btn" onClick={openNew}><Plus size={16}/> Add recipe</button>}
          </div>
          {!visibleRecipes.length ? <div className="crafting-empty">No recipes match your search.</div> : <div className="recipe-grid">
            {visibleRecipes.map(recipe => <article className="recipe-card" key={recipe.id}>
              <div className="recipe-card-head"><div><div className="eyebrow">{recipe.is_hidden ? 'HIDDEN RECIPE' : 'RECIPE'}</div><h3>{recipe.name}</h3></div><div className="recipe-actions"><button className="outline-btn" onClick={() => selectRecipe(recipe.id)}>Calculate</button>{canEdit && <button className="outline-btn" onClick={() => openEdit(recipe)}>Edit</button>}{canDelete && <button className="danger-icon" onClick={() => remove(recipe)} title="Delete recipe"><Trash2 size={15}/></button>}</div></div>
              {recipe.description && <p className="recipe-description">{recipe.description}</p>}
              <div className="recipe-output"><span>MAKES</span><strong>{recipe.output_quantity} × {recipe.output_name}</strong></div>
              <div className="ingredient-list"><div className="ingredient-title">INGREDIENTS</div>{(recipe.ingredients || []).map((item, i) => <div className="ingredient-row" key={i}><span>{item.name}</span><strong>{numberText(item.quantity)}</strong></div>)}</div>
            </article>)}
          </div>}
        </section>
      )}
      {selectedRecipe && hasUnevenAmounts && unevenPromptOpen && <div className="modal-backdrop crafting-uneven-backdrop"><div className="modal crafting-uneven-modal">
        <div className="eyebrow">WHOLE NUMBERS REQUIRED</div>
        <h2>Uneven ingredient quantities</h2>
        <p>Making {numberText(target)} × {selectedRecipe.name} would require decimal ingredient amounts. Crafting quantities need to be whole numbers.</p>
        <p>Increase your target to <strong>{numberText(suggestedTarget)} × {selectedRecipe.name}</strong> to make every ingredient amount whole.</p>
        <div className="modal-actions">
          <button type="button" className="outline-btn" onClick={() => setUnevenPromptOpen(false)}>Keep current amount</button>
          <button type="button" className="primary" onClick={() => { setDesired(String(suggestedTarget)); setCalculatedDesired(String(suggestedTarget)); setUnevenPromptOpen(false); }}>Increase by {numberText(suggestedTarget - target)}</button>
        </div>
      </div></div>}
      {editing !== null && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setEditing(null); }}><div className="modal editor-modal recipe-modal">
        <button className="modal-close" onClick={() => setEditing(null)}><X/></button><div className="eyebrow">{editing === 'new' ? 'NEW CRAFTING RECIPE' : 'EDIT CRAFTING RECIPE'}</div><h2>{editing === 'new' ? 'Add recipe' : 'Edit recipe'}</h2>
        <form onSubmit={save}>
          <label>Item crafted<input required maxLength="100" value={draft.name} onChange={e => { setDraftField('name', e.target.value); setDraftField('output_name', e.target.value); }} placeholder="e.g. Armour"/></label>
          <label>Description / notes<textarea rows="2" value={draft.description} onChange={e => setDraftField('description', e.target.value)} placeholder="Optional crafting notes..."/></label>
          {canViewHidden && <label className="recipe-hidden-toggle"><input type="checkbox" checked={draft.is_hidden === true} onChange={e => setDraftField('is_hidden', e.target.checked)}/> Mark this recipe as hidden <span>Only users with the “View hidden recipes” permission can see it.</span></label>}
          <label>Output quantity<input required type="number" min="1" step="1" value={draft.output_quantity} onChange={e => setDraftField('output_quantity', e.target.value)}/></label>
          <div className="ingredient-form-head"><strong>INGREDIENTS</strong><button type="button" className="small-btn" onClick={() => setDraftField('ingredients', [...draft.ingredients, { name: '', quantity: 1 }])}><Plus size={13}/> Add ingredient</button></div>
          {draft.ingredients.map((item, i) => <div className="ingredient-form-row" key={i}><input aria-label="Ingredient name" value={item.name} onChange={e => setIngredient(i, 'name', e.target.value)} placeholder="Ingredient name"/><input aria-label="Ingredient quantity" type="number" min="1" step="1" value={item.quantity} onChange={e => setIngredient(i, 'quantity', e.target.value === '' ? '' : String(Math.max(1, Math.floor(Number(e.target.value) || 1))))}/><button type="button" className="danger-icon" disabled={draft.ingredients.length === 1} onClick={() => setDraftField('ingredients', draft.ingredients.filter((_, index) => index !== i))}><Trash2 size={15}/></button></div>)}
          <div className="modal-actions"><button type="button" className="outline-btn" onClick={() => setEditing(null)}>Cancel</button><button className="primary" disabled={saving}><Save size={15}/>{saving ? 'Saving...' : 'Save recipe'}</button></div>
        </form>
      </div></div>}
    </div>
  );
}

