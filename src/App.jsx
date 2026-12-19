
import React, { useEffect, useMemo, useState } from 'react';
import {
  MapContainer, ImageOverlay, Marker, Polygon, Polyline, Popup, Tooltip, useMap, useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import { supabase, configured } from './supabase';
import AdminPanel from './AdminPanel';
import CraftingPanel from './CraftingPanel';
import OrdersPanel from './OrdersPanel';
import CataloguePanel from './CataloguePanel';
import CalculatorPanel from './CalculatorPanel';
import StoragesPanel from './StoragesPanel';
import knoxLogo from './knoxLogo';
import { workspaceSections, parseWorkspacePath, workspacePath, resolveSection } from './workspaceRouting';
import {
  Search, Plus, LogOut, X, Save, Trash2,
  Image as ImageIcon, MapPin, SlidersHorizontal,
  Crosshair, Upload, Pencil, Check, LockKeyhole, Users,
  Home, Warehouse, ShoppingBag, BookOpen,
  Calculator as CalculatorIcon, Wrench, ShieldCheck
} from 'lucide-react';

const MAP_WIDTH = 5944;
const MAP_HEIGHT = 8075;

const bounds = [[0, 0], [MAP_HEIGHT, MAP_WIDTH]];

function ZoneNameLabel({ zone }) {
  const map = useMap();
  const [layout, setLayout] = useState({ width: 120, fontSize: 12, visible: true });
  useEffect(() => {
    const update = () => {
      const points = (zone.coordinates || []).map(p => map.project([p.y, p.x], map.getZoom()));
      if (!points.length) { setLayout(v => ({ ...v, visible: false })); return; }
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      const width = Math.max(...xs) - Math.min(...xs);
      const height = Math.max(...ys) - Math.min(...ys);
      const availableWidth = Math.max(0, Math.min(width * 0.78, height * 2.2));
      const fontSize = Math.max(7, Math.min(14, availableWidth / Math.max(5, zone.name.length * 0.62)));
      setLayout({ width: availableWidth, fontSize, visible: width >= 28 && height >= 14 && availableWidth >= 24 });
    };
    update();
    map.on('zoomend', update);
    map.on('moveend', update);
    map.on('resize', update);
    return () => { map.off('zoomend', update); map.off('moveend', update); map.off('resize', update); };
  }, [map, zone.coordinates, zone.name]);
  return (
    <Tooltip permanent direction="center" className="communication-zone-label" opacity={layout.visible ? 1 : 0}>
      <span style={{ display: layout.visible ? 'block' : 'none', maxWidth: layout.width, boxSizing: 'border-box', padding: '3px 6px', borderRadius: 4, background: zone.color, color: '#fff', fontSize: layout.fontSize, fontWeight: 800, lineHeight: 1.15, overflowWrap: 'anywhere', textAlign: 'center', textShadow: '0 1px 2px rgba(0,0,0,.8)' }}>{zone.name}</span>
    </Tooltip>
  );
}

const blank = {
  title: '',
  description: '',
  category: 'Other',
  image_url: '',
  x: MAP_WIDTH / 2,
  y: MAP_HEIGHT / 2
};

const iconFor = (color) => L.divIcon({
  className: 'pin-wrap',
  html: `<span class="map-pin" style="--pin:${color}"><i></i></span>`,
  iconSize: [26, 34],
  iconAnchor: [13, 31],
  popupAnchor: [0, -29]
});

const previewIcon = L.divIcon({
  className: 'pin-wrap',
  html: '<span class="map-pin" style="--pin:#ff8a24"><i></i></span>',
  iconSize: [26, 34],
  iconAnchor: [13, 31]
});

function ClickCapture({ active, onPick }) {
  useMapEvents({
    click(e) {
      if (active) onPick({ x: e.latlng.lng, y: e.latlng.lat });
    }
  });
  return null;
}

function MapImage({ src }) {
  const map = useMapEvents({});
  useEffect(() => {
    if (src) map.fitBounds(bounds);
  }, [src, map]);
  return src ? <ImageOverlay url={src} bounds={bounds} /> : null;
}

const workspaceRoute = () => parseWorkspacePath(window.location.pathname).section;

function RoutedMapPopup({ recordId, pin, zone }) {
  const map = useMap();
  useEffect(() => {
    if (!recordId || (!pin && !zone)) { map.closePopup(); return; }
    const frame = requestAnimationFrame(() => map.eachLayer(layer => {
      if (layer.options?.knoxRecordId !== recordId) return;
      if (pin) map.panTo([pin.y, pin.x]);
      else if (layer.getBounds) map.panTo(layer.getBounds().getCenter());
      layer.openPopup?.();
    }));
    return () => cancelAnimationFrame(frame);
  }, [map, recordId, pin, zone]);
  return null;
}

function App() {
  const [pins, setPins] = useState([]);
  const [mapRecordsLoaded, setMapRecordsLoaded] = useState(false);
  const [categories, setCategories] = useState([]);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [moduleAccess, setModuleAccess] = useState(null);
  const [route, setRoute] = useState(() => parseWorkspacePath(window.location.pathname));
  const [activeSection, setActiveSection] = useState(() => workspaceSections.includes(workspaceRoute()) ? workspaceRoute() : 'map');
  const [authLoading, setAuthLoading] = useState(true);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [editing, setEditing] = useState(null);
  const [movingPinId, setMovingPinId] = useState(null);
  const [draft, setDraft] = useState(blank);
  const [selectedPosition, setSelectedPosition] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const [newCategory, setNewCategory] = useState('');
  const [newColor, setNewColor] = useState('#ff8a24');
  const [categoryManager, setCategoryManager] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryName, setCategoryName] = useState('');
  const [editingColor, setEditingColor] = useState('#ff8a24');
  const [newAllowRanges, setNewAllowRanges] = useState(false);
  const [newCombatOnly, setNewCombatOnly] = useState(false);
  const [editingAllowRanges, setEditingAllowRanges] = useState(false);
  const [editingCombatOnly, setEditingCombatOnly] = useState(false);
  const [rangeDrawing, setRangeDrawing] = useState(false);
  const [rangePoints, setRangePoints] = useState([]);
  const [combatMode, setCombatMode] = useState(false);
  const [communicationZones, setCommunicationZones] = useState([]);
  const [zoneDrawing, setZoneDrawing] = useState(false);
  const [zonePoints, setZonePoints] = useState([]);
  const [zoneName, setZoneName] = useState('');
  const [zoneColor, setZoneColor] = useState('#ff8a24');
  const [hiddenCategoryIds, setHiddenCategoryIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('knox-hidden-categories') || '[]'); }
    catch { return []; }
  });

  // Admin Panel is closed by default.
  const [adminOpen, setAdminOpen] = useState(false);
  const [previewUser, setPreviewUser] = useState(null);
  const isPreview = !!previewUser;

  const [mapUrl] = useState('/los-santos-map.jpg');

  const isOwner = profile?.role === 'owner' && !isPreview;
  const effectiveProfile = previewUser ? { ...profile, username: previewUser.username, role: 'user', account_type: previewUser.account_type } : profile;
  const effectiveModuleAccess = previewUser ? previewUser.moduleAccess : moduleAccess;
  const effectivePermissions = previewUser
    ? (previewUser.permissions || []).filter(p => p.canView).map(p => ({ category_id: p.categoryId, category_name: p.categoryName, can_add: false, can_edit: false, can_delete: false }))
    : permissions;
  const isSignedIn = !!session && !!profile;
  const combatOnlyLocked = !isOwner && effectiveModuleAccess?.can_lock_combat_mode_only === true;
  const canViewZones = isOwner || effectiveModuleAccess?.can_view_combat_zones === true;
  const canCreateZones = !isPreview && (isOwner || effectiveModuleAccess?.can_create_combat_zones === true);
  const canEditZones = !isPreview && (isOwner || effectiveModuleAccess?.can_edit_combat_zones === true);
  const canDeleteZones = !isPreview && (isOwner || effectiveModuleAccess?.can_delete_combat_zones === true);

  const hasMapAccess = isOwner || effectiveModuleAccess?.can_view_map === true || effectiveModuleAccess?.can_lock_combat_mode_only === true;
  const hasCraftingAccess = isOwner || effectiveModuleAccess?.can_view_crafting === true;
  const hasOrdersAccess = isOwner || effectiveModuleAccess?.can_view_orders === true;
  const hasCatalogueAccess = isOwner || effectiveModuleAccess?.can_view_catalogue === true;
  const hasCalculatorAccess = isOwner || effectiveModuleAccess?.can_view_calculator === true;
  const hasStoragesAccess = isOwner || (effectiveProfile?.account_type === 'knox' && effectiveModuleAccess?.can_view_storages === true);
  const hasOwnOrdersAccess = isOwner || effectiveModuleAccess?.can_view_own_orders === true;

  const permissionFor = (categoryName) =>
    effectivePermissions.find(p => p.category_name === categoryName);

  const canView = (categoryName) =>
    isOwner || !!permissionFor(categoryName);

  const canAdd = (categoryName) =>
    !isPreview && (isOwner || permissionFor(categoryName)?.can_add === true);

  const canEdit = (categoryName) =>
    !isPreview && (isOwner || permissionFor(categoryName)?.can_edit === true);

  const canDelete = (categoryName) =>
    !isPreview && (isOwner || permissionFor(categoryName)?.can_delete === true);

  const visibleCategories = useMemo(
    () => categories.filter(c =>
      (isOwner || effectivePermissions.some(p => p.category_id === c.id)) &&
      (!combatMode || c.show_in_combat_mode === true) &&
      (combatMode || c.combat_only !== true)
    ),
    [categories, effectivePermissions, isOwner, isPreview, combatMode]
  );

  useEffect(() => { localStorage.setItem('knox-hidden-categories', JSON.stringify(hiddenCategoryIds)); }, [hiddenCategoryIds]);

  const allowedSections = { map: hasMapAccess, storages: hasStoragesAccess, orders: hasOrdersAccess || hasOwnOrdersAccess, catalogue: hasCatalogueAccess, crafting: hasCraftingAccess, calculator: hasCalculatorAccess, admin: isOwner };
  const applyRoute = (next, replace = false) => {
    const path = workspacePath(next.section, next.record);
    if (window.location.pathname !== path) {
      const current = parseWorkspacePath(window.location.pathname);
      const state = next.section === 'admin' && current.section !== 'admin'
        ? { knoxReturnPath: workspacePath(activeSection, current.section === activeSection ? current.record : null) }
        : next.section === 'admin' ? window.history.state : {};
      window.history[replace ? 'replaceState' : 'pushState'](state, '', path);
    }
    setRoute(next);
    setAdminOpen(next.section === 'admin');
    if (next.section !== 'admin') setActiveSection(next.section);
  };
  const navigateWorkspace = (section, record = null, replace = false) => {
    if (!allowedSections[section] && section) return;
    applyRoute({ section, record }, replace);
  };
  const openStorages = () => {
    let saved = null;
    if (!isPreview && route.section !== 'storages') {
      try { saved = localStorage.getItem('knox-last-storage-' + session?.user?.id); } catch {}
    }
    navigateWorkspace('storages', saved);
  };
  const closeWorkspace = () => navigateWorkspace(resolveSection('', { ...allowedSections, [activeSection]: false, admin: false }) || activeSection);
  const recordRoute = section => ({
    recordId: route.section === section ? route.record : null,
    onRecordChange: (record, replace = false) => navigateWorkspace(section, record, replace)
  });

  useEffect(() => {
    if (!profile || profile.user_id !== session?.user?.id) return;
    const syncRoute = () => {
      const next = parseWorkspacePath(window.location.pathname);
      const section = resolveSection(next.section, allowedSections, activeSection);
      applyRoute({ section, record: section === next.section ? next.record : null }, true);
    };
    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, [profile, session?.user?.id, isPreview, hasMapAccess, hasStoragesAccess, hasOrdersAccess, hasOwnOrdersAccess, hasCatalogueAccess, hasCraftingAccess, hasCalculatorAccess, isOwner, activeSection]);

  useEffect(() => {
    const close = () => { setEditing(null); setMovingPinId(null); setRangeDrawing(false); setZoneDrawing(false); };
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, []);
  useEffect(() => {
    if (route.section !== 'map') { setEditing(null); setMovingPinId(null); setRangeDrawing(false); setZoneDrawing(false); }
  }, [route.section]);

  // Keep the last open panel across browser tab suspension and full page reloads.
  // Store it per account so one user never inherits another user's last section.
  useEffect(() => {
    if (!session?.user?.id || !profile || !activeSection || isPreview) return;
    try {
      localStorage.setItem(`knox-last-section-${session.user.id}`, activeSection);
    } catch {}
  }, [activeSection, session?.user?.id, profile, isPreview]);

  const visiblePins = useMemo(
    () => pins.filter(p => canView(p.category) && categories.find(c => c.name === p.category)?.name?.toLowerCase() !== 'names' && !(categories.find(c => c.name === p.category)?.combat_only === true && !combatMode) && !hiddenCategoryIds.includes(categories.find(c => c.name === p.category)?.id)),
    [pins, effectivePermissions, isOwner, categories, hiddenCategoryIds, combatMode]
  );

  const mapRecord = route.section === 'map' ? route.record : null;
  const routedPin = visiblePins.find(p => String(p.id) === mapRecord && (!combatMode || categories.find(c => c.name === p.category)?.show_in_combat_mode === true));
  const routedZone = canViewZones && combatMode ? communicationZones.find(z => 'zone-' + z.id === mapRecord) : null;
  // A direct link to a permitted combat-only record must also restore its map mode.
  useEffect(() => {
    if (!mapRecord || !mapRecordsLoaded || !hasMapAccess) return;
    const pin = pins.find(p => String(p.id) === mapRecord && canView(p.category));
    const cat = pin && categories.find(c => c.name === pin.category);
    if ((canViewZones && communicationZones.some(z => 'zone-' + z.id === mapRecord)) || cat?.combat_only) setCombatMode(true);
    else if (cat && !cat.show_in_combat_mode && !combatOnlyLocked) setCombatMode(false);
  }, [mapRecord, mapRecordsLoaded, pins, communicationZones, categories, canViewZones, hasMapAccess, combatOnlyLocked]);
  const filtered = useMemo(() =>
    visiblePins.filter(p =>
      (!combatMode || categories.find(c => c.name === p.category)?.show_in_combat_mode === true) &&
      (String(p.id) === mapRecord || (category === 'All' || p.category === category) &&
      `${p.title} ${p.description || ''} ${p.category}`
        .toLowerCase().includes(query.toLowerCase()))
    ),
    [visiblePins, category, query, combatMode, categories, mapRecord]
  );

  useEffect(() => {
    if (!configured) {
      setNotice('Supabase is not configured. Please check your website settings.');
      setAuthLoading(false);
      return;
    }

    let alive = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) setNotice(error.message);
      setSession(data?.session || null);
      setAuthLoading(false);
    });

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event, newSession) => {
        // Supabase refreshes access tokens in the background. The auth client
        // manages those tokens itself; updating App's session state here would
        // rerun account loading and interrupt the current panel unnecessarily.
        // Profile changes are refreshed on the next genuine sign-in.
        if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;

        setSession(newSession);

        if (event === 'SIGNED_OUT' || !newSession) {
          setProfile(null);
          setPermissions([]);
          setModuleAccess(null);
          setPreviewUser(null);
          setActiveSection('map');
          setAdminOpen(false);
          return;
        }

        if (event === 'SIGNED_IN') {
          setProfile(null);
          setPermissions([]);
          setModuleAccess(null);
          setPreviewUser(null);
          setActiveSection('map');
          setAdminOpen(false);
        }
      });

    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let alive = true;

    const loadAccess = async () => {
      if (!session?.user?.id) {
        setProfile(null);
        setPermissions([]);
        setModuleAccess(null);
        setPins([]);
        setCategories([]);
        setAdminOpen(false);
        return;
      }

      setMapRecordsLoaded(false);
      setPins([]);
      setCommunicationZones([]);
      const [{ data: profileData, error: profileError },
        { data: permissionData, error: permissionError },
        { data: moduleData, error: moduleError }] =
        await Promise.all([
          supabase.from('user_profiles')
            .select('user_id, username, role, account_type')
            .eq('user_id', session.user.id)
            .maybeSingle(),
          supabase.from('user_category_permissions')
            .select('category_id, can_add, can_edit, can_delete')
            .eq('user_id', session.user.id),
          supabase.from('user_module_permissions')
            .select('can_view_map, can_lock_combat_mode_only, can_view_crafting, can_add_recipes, can_edit_recipes, can_delete_recipes, can_view_hidden_recipes, can_view_recipe_library, can_view_orders, can_create_orders, can_edit_orders, can_delete_orders, can_manage_customers, can_view_own_orders, can_override_order_prices, can_view_catalogue, can_view_calculator, can_view_storages, can_add_storages, can_edit_storages, can_delete_storages, can_view_combat_zones, can_create_combat_zones, can_edit_combat_zones, can_delete_combat_zones')
            .eq('user_id', session.user.id).maybeSingle()
        ]);

      if (!alive) return;

      if (profileError || !profileData) {
        setNotice(profileError?.message || 'Your user profile could not be found.');
        await supabase.auth.signOut();
        return;
      }

      if (permissionError || moduleError) {
        setNotice(permissionError?.message || moduleError?.message || 'Could not load access permissions.');
        return;
      }

      const access = moduleData || { can_lock_combat_mode_only: false, can_view_map: false, can_view_crafting: false, can_add_recipes: false, can_edit_recipes: false, can_delete_recipes: false, can_view_hidden_recipes: false, can_view_recipe_library: false, can_view_orders: false, can_create_orders: false, can_edit_orders: false, can_delete_orders: false, can_manage_customers: false, can_view_own_orders: false, can_override_order_prices: false, can_view_catalogue: false, can_view_calculator: false, can_view_storages: false, can_add_storages: false, can_edit_storages: false, can_delete_storages: false, can_view_combat_zones: false, can_create_combat_zones: false, can_edit_combat_zones: false, can_delete_combat_zones: false };
      setModuleAccess(access);
      if (profileData.role !== 'owner' && access.can_lock_combat_mode_only === true) { setCombatMode(true); setCategory('All'); setActiveSection('map'); }
      const mapAllowed = profileData.role === 'owner' || access.can_view_map === true || access.can_lock_combat_mode_only === true;
      const allowedSections = {
        map: mapAllowed,
        crafting: profileData.role === 'owner' || access.can_view_crafting === true,
        storages: profileData.role === 'owner' || (profileData.account_type === 'knox' && access.can_view_storages === true),
        orders: profileData.role === 'owner' || access.can_view_orders === true || access.can_view_own_orders === true,
        catalogue: profileData.role === 'owner' || access.can_view_catalogue === true,
        calculator: profileData.role === 'owner' || access.can_view_calculator === true
      };
      let savedSection = '';
      try {
        savedSection = localStorage.getItem(`knox-last-section-${session.user.id}`) || '';
      } catch {}
      setActiveSection(current => {
        // A direct storage URL takes priority over the saved section.
        const route = workspaceRoute();
        if (route && allowedSections[route]) return route;
        if (savedSection && allowedSections[savedSection]) return savedSection;
        if (current && allowedSections[current]) return current;
        if (allowedSections.map) return 'map';
        return ['crafting', 'storages', 'orders', 'catalogue', 'calculator'].find(section => allowedSections[section]) || '';
      });

      const { data: categoryData, error: categoryError } = mapAllowed
        ? await supabase.from('map_categories').select('*').order('name')
        : { data: [], error: null };

      if (!alive) return;

      if (categoryError) {
        setNotice(categoryError.message);
        return;
      }

      const permissionRows = (permissionData || []).map(p => ({
        ...p,
        category_name: categoryData?.find(c => c.id === p.category_id)?.name
      }));

      setProfile(profileData);
      setPermissions(permissionRows);
      setCategories(categoryData || []);
      if (profileData.role === 'owner' || moduleData?.can_view_combat_zones === true) {
        const {data: zones, error: zonesError} = await supabase.from('communication_zones').select('*').order('created_at');
        if (!alive) return;
        if (zonesError) setNotice(zonesError.message); else setCommunicationZones(zones || []);
      } else setCommunicationZones([]);

      if (!mapAllowed) { setPins([]); setSelectedPosition(null); setEditing(null); }

      // Never leave the Admin Panel open for a non-owner.
      if (profileData.role !== 'owner') {
        setAdminOpen(false);
      }

      const { data: pinData, error: pinError } = mapAllowed
        ? await supabase.from('pins').select('*').order('created_at', { ascending: false })
        : { data: [], error: null };

      if (!alive) return;

      if (pinError) setNotice(pinError.message);
      else { setPins(pinData || []); setMapRecordsLoaded(true); }
    };

    loadAccess();

    return () => {
      alive = false;
    };
  }, [session]);

  useEffect(() => {
    if (!isSignedIn || !hasMapAccess) return;

    const pinsChannel = supabase
      .channel('knox-pins')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'pins'
      }, async () => {
        const { data, error } = await supabase
          .from('pins')
          .select('*')
          .order('created_at', { ascending: false });
        if (!error) setPins(data || []);
      })
      .subscribe();

    const categoriesChannel = supabase
      .channel('knox-categories')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'map_categories'
      }, async () => {
        const { data, error } = await supabase
          .from('map_categories')
          .select('*')
          .order('name');
        if (!error) setCategories(data || []);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(pinsChannel);
      supabase.removeChannel(categoriesChannel);
    };
  }, [isSignedIn, hasMapAccess]);

  const loadPins = async () => {
    if (!hasMapAccess) return;
    const { data, error } = await supabase
      .from('pins')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) setNotice(error.message);
    else setPins(data || []);
  };

  const loadCategories = async () => {
    if (!hasMapAccess) return;
    const { data, error } = await supabase
      .from('map_categories')
      .select('*')
      .order('name');

    if (error) setNotice(error.message);
    else setCategories(data || []);
  };

  const categoryColor = (name) =>
    categories.find(c => c.name === name)?.color || '#ff8a24';

  const setField = (key, value) =>
    setDraft(d => ({ ...d, [key]: value }));

  const pickLocation = (position) => {
    setSelectedPosition(position);
    setNotice(`Location selected: X ${Math.round(position.x)}, Y ${Math.round(position.y)}`);
  };

  const handleMapPick = (position) => {
    if (rangeDrawing) { setRangePoints(points => [...points, position]); setNotice(`Range point ${rangePoints.length + 1} added.`); return; }
    if (zoneDrawing) { setZonePoints(points => [...points, position]); setNotice(`Zone point ${zonePoints.length + 1} added.`); return; }
    pickLocation(position);
  };
  const beginZoneDrawing = () => {
    if (!canCreateZones) return;
    setCombatMode(true);
    setZonePoints([]); setSelectedPosition(null); setZoneName(''); setZoneDrawing(true);
    setNotice('Click the map to outline the area. Add at least three points, then save.');
  };
  const cancelZoneDrawing = () => { setZoneDrawing(false); setZonePoints([]); setZoneName(''); };
  const finishZoneDrawing = async () => {
    if (zonePoints.length < 3) { setNotice('An area needs at least three points.'); return; }
    if (!zoneName.trim()) { setNotice('Enter a name for this area first.'); return; }
    const { data, error } = await supabase.from('communication_zones')
      .insert({ name: zoneName.trim(), color: zoneColor, coordinates: zonePoints, created_by: session.user.id })
      .select().single();
    if (error) { setNotice(error.message); return; }
    setCommunicationZones(current => [...current, data]);
    setZoneDrawing(false); setZonePoints([]); setZoneName(''); setNotice('Communication area saved.');
  };
  const editZone = async zone => {
    if (!canEditZones) return;
    const name = window.prompt('Area name', zone.name);
    if (name === null) return;
    const color = window.prompt('Area colour (hex, e.g. #ff8a24)', zone.color);
    if (color === null) return;
    if (!name.trim() || !/^#[0-9a-fA-F]{6}$/.test(color.trim())) { setNotice('Enter a name and valid six-digit hex colour.'); return; }
    const { data, error } = await supabase.from('communication_zones').update({ name: name.trim(), color: color.trim() }).eq('id', zone.id).select().single();
    if (error) setNotice(error.message);
    else setCommunicationZones(current => current.map(item => item.id === zone.id ? data : item));
  };
  const removeZone = async zone => {
    if (!canDeleteZones || !window.confirm(`Delete area "${zone.name}"?`)) return;
    const { error } = await supabase.from('communication_zones').delete().eq('id', zone.id);
    if (error) setNotice(error.message);
    else setCommunicationZones(current => current.filter(item => item.id !== zone.id));
  };
  const beginRangeDrawing = () => { setRangePoints([]); setSelectedPosition(null); setRangeDrawing(true); setNotice('Click the map to add range points. Add at least three, then finish.'); };
  const finishRangeDrawing = () => {
    if (rangePoints.length < 3) { setNotice('A range needs at least three points before it can be finished.'); return; }
    setField('range_coordinates', rangePoints); setRangeDrawing(false); setNotice('Range shape added to the pin. Save the pin to keep it.');
  };
  const cancelRangeDrawing = () => { setRangeDrawing(false); setRangePoints([]); setNotice('Range drawing cancelled.'); };

  const startNew = () => {
    const firstAllowed = visibleCategories.find(c => canAdd(c.name));

    if (!firstAllowed) {
      setNotice('You do not have permission to add pins in any category.');
      return;
    }

    if (!selectedPosition) {
      setNotice('Click somewhere on the map first to choose a pin location.');
      return;
    }

    setDraft({
      ...blank,
      x: selectedPosition.x,
      y: selectedPosition.y,
      category: firstAllowed.name
    });

    setEditing('new');
  };

  const editPin = (pin) => {
    if (!canEdit(pin.category) && !canDelete(pin.category)) {
      setNotice('You do not have permission to edit this pin.');
      return;
    }

    setDraft({ ...pin });
    setEditing(pin.id);
  };

  const closeEditor = () => setEditing(null);

  const login = async (e) => {
    e.preventDefault();

    if (!configured || loginLoading) return;

    const cleanUsername = username.trim();

    if (!cleanUsername || !password) {
      setNotice('Enter your username and password.');
      return;
    }

    setLoginLoading(true);
    setNotice('');

    const { data, error } = await supabase.functions.invoke(
      'manage-users',
      {
        body: {
          action: 'login',
          username: cleanUsername,
          password
        }
      }
    );

    if (error || !data?.session) {
      setNotice(data?.error || error?.message || 'Login failed. Check your username and password.');
      setLoginLoading(false);
      return;
    }

    const { error: sessionError } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token
    });

    setLoginLoading(false);

    if (sessionError) {
      setNotice(sessionError.message);
      return;
    }

    setUsername('');
    setPassword('');
    setNotice('Welcome to Knox HQ.');
  };

  const logout = async () => {
    window.history.replaceState({}, '', '/');
    setRoute({ section: '', record: null });
    setAdminOpen(false);
    try {
      if (session?.user?.id) localStorage.removeItem(`knox-last-section-${session.user.id}`);
    } catch {}
    await supabase.auth.signOut();
    setProfile(null);
    setPermissions([]);
    setModuleAccess(null);
    setActiveSection('map');
    setPins([]);
    setCategories([]);
    setSelectedPosition(null);
    setEditing(null);
    setNotice('Signed out.');
  };

  const save = async (e) => {
    e.preventDefault();

    if (!configured || !isSignedIn) return;

    if (!draft.title.trim()) {
      setNotice('Please enter a pin title.');
      return;
    }

    if (!categories.some(c => c.name === draft.category)) {
      setNotice('Please select a valid category.');
      return;
    }

    if (editing === 'new' && !canAdd(draft.category)) {
      setNotice('You do not have permission to add pins in this category.');
      return;
    }

    if (editing !== 'new') {
      const original = pins.find(p => p.id === editing);

      if (!original || !canEdit(original.category) || !canEdit(draft.category)) {
        setNotice('You do not have permission to edit this pin or move it to that category.');
        return;
      }
    }

    setSaving(true);

    const payload = {
      title: draft.title.trim(),
      description: draft.description || '',
      category: draft.category,
      image_url: draft.image_url || null,
      x: draft.x,
      y: draft.y,
      range_coordinates: Array.isArray(draft.range_coordinates) && draft.range_coordinates.length >= 3 ? draft.range_coordinates : null
    };

    const result = editing === 'new'
      ? await supabase.from('pins').insert(payload)
      : await supabase.from('pins').update(payload).eq('id', editing);

    setSaving(false);

    if (result.error) {
      setNotice(result.error.message);
      return;
    }

    setSelectedPosition(null);
    closeEditor();
    setMovingPinId(null);
    setNotice('Pin saved successfully.');
    await loadPins();
  };

  const movePin = async (pin, position) => {
    if (!canEdit(pin.category)) {
      setNotice('You do not have permission to move this pin.');
      return;
    }

    const { error } = await supabase
      .from('pins')
      .update({ x: position.lng, y: position.lat })
      .eq('id', pin.id);

    if (error) {
      setNotice(`Could not move pin: ${error.message}`);
      await loadPins();
      return;
    }

    setPins(current =>
      current.map(p => p.id === pin.id
        ? { ...p, x: position.lng, y: position.lat }
        : p
      )
    );
    setNotice(`Moved ${pin.title}.`);

    setNotice(`Moved "${pin.title}" and saved its new location.`);
  };

  const remove = async () => {
    const pin = pins.find(p => p.id === editing);

    if (!pin || !canDelete(pin.category)) {
      setNotice('You do not have permission to delete this pin.');
      return;
    }

    if (!window.confirm('Delete this pin?')) return;

    const { error } = await supabase
      .from('pins')
      .delete()
      .eq('id', editing);

    if (error) {
      setNotice(error.message);
      return;
    }

    setPins(p => p.filter(x => x.id !== editing));
    closeEditor();
    setNotice('Pin deleted.');
  };

  const upload = async (file) => {
    if (!file || !configured || !isOwner) {
      setNotice('Image uploads are currently restricted to the owner account.');
      return;
    }

    const ext = file.name.split('.').pop().toLowerCase();
    const path = `${crypto.randomUUID()}.${ext}`;

    const { error } = await supabase.storage
      .from('pin-images')
      .upload(path, file, { upsert: false });

    if (error) {
      setNotice(error.message);
      return;
    }

    const { data } = supabase.storage
      .from('pin-images')
      .getPublicUrl(path);

    setField('image_url', data.publicUrl);
    setNotice('Image uploaded.');
  };

  const addCategory = async (e) => {
    e.preventDefault();
    if (!isOwner) return;

    const name = newCategory.trim();
    if (!name) return;

    if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      setNotice('That category already exists.');
      return;
    }

    const { error } = await supabase
      .from('map_categories')
      .insert({ name, color: newColor, allow_ranges: newAllowRanges, combat_only: newCombatOnly });

    if (error) {
      setNotice(error.message);
      return;
    }

    setNewCategory('');
    setNewAllowRanges(false);
    setNewCombatOnly(false);
    setNotice(`Category "${name}" created.`);
    await loadCategories();
  };

  const beginCategoryEdit = (c) => {
    setEditingCategory(c.id);
    setCategoryName(c.name);
    setEditingColor(c.color);
    setEditingAllowRanges(!!c.allow_ranges);
    setEditingCombatOnly(!!c.combat_only);
  };

  const saveCategoryEdit = async (id, oldName) => {
    if (!isOwner) return;

    const name = categoryName.trim();

    if (!name) {
      setNotice('Category name cannot be empty.');
      return;
    }

    if (categories.some(c =>
      c.id !== id && c.name.toLowerCase() === name.toLowerCase()
    )) {
      setNotice('A category with that name already exists.');
      return;
    }

    const { error: pinError } = await supabase
      .from('pins')
      .update({ category: name })
      .eq('category', oldName);

    if (pinError) {
      setNotice(pinError.message);
      return;
    }

    const { error } = await supabase
      .from('map_categories')
      .update({ name, color: editingColor, allow_ranges: editingAllowRanges, combat_only: editingCombatOnly })
      .eq('id', id);

    if (error) {
      setNotice(error.message);
      return;
    }

    if (category === oldName) setCategory(name);
    if (draft.category === oldName) setField('category', name);

    setEditingCategory(null);
    setNotice('Category updated.');
    await loadCategories();
    await loadPins();
  };

  const deleteCategory = async (c) => {
    if (!isOwner) return;

    const used = pins.some(p => p.category === c.name);

    if (used) {
      setNotice('Move or delete the pins in this category before deleting it.');
      return;
    }

    if (!window.confirm(`Delete category "${c.name}"?`)) return;

    const { error } = await supabase
      .from('map_categories')
      .delete()
      .eq('id', c.id);

    if (error) {
      setNotice(error.message);
      return;
    }

    if (category === c.name) setCategory('All');
    setNotice('Category deleted.');
    await loadCategories();
  };

  if (!configured) {
    return (
      <div className="app-shell">
        <div className="auth-modal modal" style={{ margin: '12vh auto', maxWidth: 440 }}>
          <div className="brand-mark">K</div>
          <div className="eyebrow">KNOX HQ • OPERATIONS WORKSPACE</div>
          <h1>KNOX HQ</h1>
          <p>Supabase is not configured. Please check the website environment settings.</p>
        </div>
      </div>
    );
  }

  if (authLoading || (session && (!profile || profile.user_id !== session.user.id))) {
    return (
      <div className="app-shell">
        <div className="auth-modal modal" style={{ margin: '12vh auto', maxWidth: 440, textAlign: 'center' }}>
          <div className="brand-mark" style={{ margin: '0 auto 15px' }}>K</div>
          <div className="eyebrow">KNOX HQ • OPERATIONS WORKSPACE</div>
          <h1>KNOX HQ</h1>
          <p>Preparing your map access...</p>
        </div>
      </div>
    );
  }

  if (!session || !profile) {
    return (
      <div className="app-shell">
        <div className="auth-modal modal" style={{
          margin: '10vh auto',
          maxWidth: 440,
          padding: 30,
          textAlign: 'left'
        }}>
          <div className="brand" style={{ marginBottom: 28 }}>
            <div className="brand-mark">K</div>
            <div>
              <div className="eyebrow">KNOX HQ • OPERATIONS WORKSPACE</div>
              <h1>KNOX HQ</h1>
            </div>
          </div>

          <div className="eyebrow">RESTRICTED COMMUNITY ACCESS</div>
          <h2 style={{ marginTop: 8 }}>Welcome back.</h2>
          <p>Sign in with the username and password provided by the map owner.</p>

          <form onSubmit={login}>
            <label>
              Username
              <input
                autoComplete="username"
                required
                maxLength={24}
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="Enter your username"
              />
            </label>

            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Enter your password"
              />
            </label>

            <button className="primary wide" disabled={loginLoading}>
              <LockKeyhole size={16}/>
              {loginLoading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="sidebar-foot" style={{ marginTop: 25 }}>
            LOS SANTOS • BLAINE COUNTY<br/>
            <span>Unofficial fan-made community project</span>
          </div>

      {notice && (
            <div className="toast" role="status" style={{ position: 'static', marginTop: 15 }}>
              {notice}
              <button onClick={() => setNotice('')}><X size={14}/></button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell knox-redesign">
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <img className="sidebar-logo" src={knoxLogo} alt="The Knox logo" />
          <div className="sidebar-brand-copy"><span>THE KNOX</span><small>HEADQUARTERS</small></div>
        </div>
        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {hasMapAccess && <button className={activeSection === 'map' ? 'nav-link active' : 'nav-link'} onClick={() => navigateWorkspace('map')}><Home size={18}/><span>Map</span></button>}
          {hasStoragesAccess && <button className={activeSection === 'storages' ? 'nav-link active' : 'nav-link'} onClick={openStorages}><Warehouse size={18}/><span>Storages</span></button>}
          {(hasOrdersAccess || hasOwnOrdersAccess) && <button className={activeSection === 'orders' ? 'nav-link active' : 'nav-link'} onClick={() => navigateWorkspace('orders')}><ShoppingBag size={18}/><span>Orders</span></button>}
          {hasCatalogueAccess && <button className={activeSection === 'catalogue' ? 'nav-link active' : 'nav-link'} onClick={() => navigateWorkspace('catalogue')}><BookOpen size={18}/><span>Catalogue</span></button>}
          {hasCraftingAccess && <button className={activeSection === 'crafting' ? 'nav-link active' : 'nav-link'} onClick={() => navigateWorkspace('crafting')}><Wrench size={18}/><span>Crafting</span></button>}
          {hasCalculatorAccess && <button className={activeSection === 'calculator' ? 'nav-link active' : 'nav-link'} onClick={() => navigateWorkspace('calculator')}><CalculatorIcon size={18}/><span>Calculator</span></button>}
          {isOwner && <button className={adminOpen ? "nav-link admin-nav-link active" : "nav-link admin-nav-link"} onClick={() => navigateWorkspace('admin')}><ShieldCheck size={18}/><span>Admin</span></button>}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <div className="user-avatar">{String(effectiveProfile?.username || 'K').slice(0,1).toUpperCase()}</div>
            <div className="sidebar-user-copy"><strong>{isPreview ? effectiveProfile.username : profile.username}</strong><small>{isPreview ? 'READ-ONLY PREVIEW' : isOwner ? 'OWNER ACCOUNT' : effectiveProfile?.account_type === 'customer' ? 'CUSTOMER ACCOUNT' : 'KNOX ACCOUNT'}</small></div>
          </div>
          <button className="nav-link signout-link" onClick={logout}><LogOut size={18}/><span>Sign out</span></button>
          <div className="sidebar-disclaimer">LOS SANTOS · BLAINE COUNTY<br/>Unofficial community project</div>
        </div>
      </aside>
      <div className="app-content">
        <header className="topbar redesigned-topbar">
          <div className="page-heading"><span className="page-kicker">THE KNOX / WORKSPACE</span><h1>{adminOpen ? 'Admin' : activeSection === 'map' ? 'Map' : activeSection === 'storages' ? 'Storages' : activeSection === 'orders' ? 'Orders' : activeSection === 'catalogue' ? 'Catalogue' : activeSection === 'crafting' ? 'Crafting workshop' : activeSection === 'calculator' ? 'Calculator' : 'Workspace'}</h1></div>
          <div className="top-actions redesigned-actions">
            <span className="live-dot">{activeSection === 'crafting' ? 'WORKSHOP ONLINE' : activeSection === 'orders' ? 'ORDER DESK ONLINE' : activeSection === 'catalogue' ? 'CATALOGUE ONLINE' : activeSection === 'calculator' ? 'CALCULATOR ONLINE' : activeSection === 'storages' ? 'STORAGES ONLINE' : activeSection === 'map' ? 'MAP ONLINE' : 'ACCOUNT ONLINE'}</span>
            {isPreview && <span className="account-type-badge customer-badge">PREVIEW MODE</span>}
            <button className="outline-btn mobile-signout" onClick={logout}><LogOut size={16}/></button>
          </div>
        </header>
      {isPreview && <div style={{position:'fixed',zIndex:2500,top:76,left:'50%',transform:'translateX(-50%)',background:'#382517',border:'1px solid #ff8a24',borderRadius:6,padding:'9px 14px',color:'#fff',display:'flex',alignItems:'center',gap:12,boxShadow:'0 5px 20px #0009'}}><strong>READ-ONLY PREVIEW · {effectiveProfile.username}</strong><button className="outline-btn" onClick={() => { setPreviewUser(null); applyRoute({ section: 'map', record: null }, true); }}>Exit preview</button></div>}

      {activeSection === 'calculator' && hasCalculatorAccess ? (
        <CalculatorPanel key={isPreview ? "preview-" + previewUser.user_id : session?.user?.id} userId={isPreview ? null : session?.user?.id} previewCategories={isPreview && effectiveProfile?.account_type !== "knox" ? previewUser?.cataloguePermissions || [] : null} onClose={closeWorkspace} />
      ) : activeSection === 'catalogue' && hasCatalogueAccess ? (
        <CataloguePanel {...recordRoute("catalogue")} key={isPreview ? "preview-" + previewUser.user_id : session?.user?.id} isOwner={isOwner} previewReadOnly={isPreview} previewCategories={isPreview ? previewUser?.cataloguePermissions || [] : null} onClose={closeWorkspace} />
      ) : activeSection === 'crafting' && hasCraftingAccess ? (
        <CraftingPanel userId={isPreview ? null : session?.user?.id} {...recordRoute("crafting")} key={isPreview ? "preview-" + previewUser.user_id : session?.user?.id} permissions={{ isOwner, canAdd: (!isPreview && effectiveModuleAccess?.can_add_recipes), canEdit: (!isPreview && effectiveModuleAccess?.can_edit_recipes), canDelete: (!isPreview && effectiveModuleAccess?.can_delete_recipes), canViewHidden: effectiveModuleAccess?.can_view_hidden_recipes, canViewLibrary: effectiveModuleAccess?.can_view_recipe_library }} onClose={closeWorkspace} />
      ) : activeSection === 'storages' && hasStoragesAccess ? (
        <StoragesPanel {...recordRoute("storages")} key={isPreview ? "preview-" + previewUser.user_id : session?.user?.id} userId={isPreview ? null : session?.user?.id || null} isOwner={isOwner} accountType={effectiveProfile?.account_type} permissions={{ canAdd: (!isPreview && effectiveModuleAccess?.can_add_storages), canEdit: (!isPreview && effectiveModuleAccess?.can_edit_storages), canDelete: (!isPreview && effectiveModuleAccess?.can_delete_storages) }} readOnly={isPreview} allowedStorageIds={previewUser?.storageIds || []} onClose={closeWorkspace} />
      ) : activeSection === 'orders' && (hasOrdersAccess || hasOwnOrdersAccess) ? (
        <OrdersPanel {...recordRoute("orders")} key={isPreview ? "preview-" + previewUser.user_id : session?.user?.id} isCustomer={!isOwner && !hasOrdersAccess && hasOwnOrdersAccess} canManage={!isPreview && (isOwner || hasOrdersAccess)} canCreate={!isPreview && (isOwner || effectiveModuleAccess?.can_create_orders === true)} canEdit={!isPreview && (isOwner || effectiveModuleAccess?.can_edit_orders === true)} canDelete={!isPreview && (isOwner || effectiveModuleAccess?.can_delete_orders === true)} canManageCustomers={isOwner || effectiveModuleAccess?.can_manage_customers === true} canOverridePrices={isOwner || effectiveModuleAccess?.can_override_order_prices === true} username={effectiveProfile?.username || ''} previewUserId={isPreview && effectiveProfile?.account_type === 'customer' ? previewUser.user_id : null} previewReadOnly={isPreview} />
      ) : hasMapAccess ? (
      <main className="layout">
        <aside className="sidebar">
          <div className="side-heading">
            <div>
              <div className="eyebrow">EXPLORE THE WORLD</div>
              <h2>Map directory</h2>
            </div>
            <span className="count">{category.toLowerCase() === 'names' ? (combatMode ? communicationZones.length : 0) : filtered.length} {category.toLowerCase() === 'names' ? 'AREAS' : 'PINS'}</span>
          </div>

          <label className="search">
            <Search size={17}/>
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search locations..."
            />
            {query && (
              <button onClick={() => setQuery('')}><X size={14}/></button>
            )}
          </label>

          <div className="filter-title">
            <SlidersHorizontal size={14}/> FILTER BY CATEGORY
          </div>
          <label className="range-toggle" style={{margin:'10px 0',padding:'10px',border:'1px solid #75451e',borderRadius:6,display:'flex',alignItems:'center',gap:9}}>
            <input type="checkbox" checked={combatMode || combatOnlyLocked} disabled={combatOnlyLocked} onChange={e => {setCombatMode(e.target.checked);setCategory('All');}} />
            <span className="combat-switch-track"><span className="combat-switch-thumb" /></span>
            <strong style={{color:'#ffad66'}}>COMBAT MODE</strong>
            <span className="combat-switch-hint">{combatOnlyLocked ? 'Account locked to Combat Mode' : 'Tactical categories only'}</span>
          </label>

          <div className="categories">
            {!combatMode && !combatOnlyLocked && <button
              className={category === 'All' ? 'cat active' : 'cat'}
              onClick={() => setCategory('All')}
            >
              <span className="swatch all"/>All locations
              <b>{visiblePins.length}</b>
            </button>}

            {(combatMode ? visibleCategories.filter(c => c.show_in_combat_mode === true) : visibleCategories).map(c => (
              <div key={c.id} className="category-filter-row">
                <input type="checkbox" aria-label={`Show ${c.name} on map`} checked={!hiddenCategoryIds.includes(c.id)} onChange={e => { setHiddenCategoryIds(ids => e.target.checked ? ids.filter(id => id !== c.id) : [...ids, c.id]); if (!e.target.checked && category === c.name) setCategory('All'); }}/>
                <button className={category === c.name ? 'cat active' : 'cat'} onClick={() => setCategory(c.name)}>
                  <span className="swatch" style={{ background: c.color }}/>{c.name}
                  <b>{c.name.toLowerCase() === 'names' ? communicationZones.length : pins.filter(p => canView(p.category) && p.category === c.name).length}</b>
                </button>
              </div>
            ))}
          </div>

          {isOwner && (
            <div style={{
              marginTop: 22, paddingTop: 15,
              borderTop: '1px solid #30251d'
            }}>
              <button
                className="outline-btn"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => setCategoryManager(v => !v)}
              >
                <SlidersHorizontal size={14}/>
                {categoryManager ? 'Close category manager' : 'Manage categories'}
              </button>

              {categoryManager && (
                <div className="category-manager-panel" style={{
                  marginTop: 13, display: 'grid', gap: 10,
                  background: '#15110e', padding: 11,
                  border: '1px solid #49301e', borderRadius: 5
                }}>
                  <strong style={{ fontSize: 11 }}>Create category</strong>

                  <form onSubmit={addCategory} style={{ display: 'grid', gap: 8 }}>
                    <input
                      value={newCategory}
                      onChange={e => setNewCategory(e.target.value)}
                      placeholder="Category name"
                      maxLength={40}
                      required
                    />
                    <label style={{
                      display: 'flex', alignItems: 'center',
                      justifyContent: 'space-between', fontSize: 10
                    }}>
                      Category colour
                      <input
                        type="color"
                        value={newColor}
                        onChange={e => setNewColor(e.target.value)}
                      />
                    </label>
                    <label className="range-toggle"><input type="checkbox" checked={newAllowRanges} onChange={e => setNewAllowRanges(e.target.checked)}/> Allow individual pin ranges</label>
                    <label className="range-toggle"><input type="checkbox" checked={newCombatOnly} onChange={e => setNewCombatOnly(e.target.checked)}/> Only visible in Combat Mode</label>
                    <button className="primary" type="submit">
                      <Plus size={14}/> Create category
                    </button>
                  </form>

                  <strong style={{ fontSize: 11 }}>Your categories</strong>

                  {categories.map(c => (
                    <div key={c.id} style={{
                      display: 'grid', gap: 7, padding: '8px 0',
                      borderTop: '1px solid #30251d'
                    }}>
                      {editingCategory === c.id ? (
                        <div className="map-category-edit">
                          <label className="map-category-edit-name">Category name
                            <input
                              value={categoryName}
                              onChange={e => setCategoryName(e.target.value)}
                              maxLength={40}
                              autoFocus
                            />
                          </label>
                          <label className="map-category-edit-colour">Colour
                            <input
                              type="color"
                              value={editingColor}
                              onChange={e => setEditingColor(e.target.value)}
                            />
                          </label>
                          <label className="range-toggle"><input type="checkbox" checked={editingAllowRanges} onChange={e => setEditingAllowRanges(e.target.checked)}/> Allow individual pin ranges</label>
                          <label className="range-toggle"><input type="checkbox" checked={editingCombatOnly} onChange={e => setEditingCombatOnly(e.target.checked)}/> Only visible in Combat Mode</label>
                          <div className="map-category-edit-actions">
                            <button type="button" className="small-btn" onClick={() => saveCategoryEdit(c.id, c.name)}>
                              <Check size={13}/> Save changes
                            </button>
                            <button type="button" className="small-btn" onClick={() => setEditingCategory(null)}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="category-manager-controls" style={{
                          display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', minWidth: 0
                        }}>
                          <span style={{
                            width: 11, height: 11, borderRadius: '50%',
                            background: c.color, flexShrink: 0
                          }}/>
                          <span style={{
                            fontSize: 12, flex: '1 1 100%', minWidth: 0, overflowWrap: 'break-word'
                          }}>
                            {c.name}
                          </span>
                          <label title="Only show this category while Combat Mode is active" style={{display:'flex',alignItems:'center',gap:4,fontSize:9,color:'#ffad66',whiteSpace:'nowrap'}}>
                            <input type="checkbox" checked={c.combat_only === true} onChange={async e => {
                              const enabled = e.target.checked;
                              const {error} = await supabase.from('map_categories').update({combat_only:enabled}).eq('id',c.id);
                              if(error) setNotice(error.message);
                              else setCategories(current => current.map(item => item.id === c.id ? {...item,combat_only:enabled} : item));
                            }}/>
                            Combat only
                          </label>
                          <label title="Include this category in Combat Mode" style={{display:'flex',alignItems:'center',gap:4,fontSize:9,color:'#ffad66',whiteSpace:'nowrap'}}>
                            <input type="checkbox" checked={c.show_in_combat_mode === true} onChange={async e => {
                              const enabled = e.target.checked;
                              const {error} = await supabase.from('map_categories').update({show_in_combat_mode:enabled}).eq('id',c.id);
                              if(error) setNotice(error.message);
                              else setCategories(current => current.map(item => item.id === c.id ? {...item,show_in_combat_mode:enabled} : item));
                            }}/>
                            Combat
                          </label>
                          <button
                            className="icon-btn"
                            title="Edit category"
                            onClick={() => beginCategoryEdit(c)}
                          >
                            <Pencil size={12}/>
                          </button>
                          <button
                            className="icon-btn"
                            title="Delete category"
                            onClick={() => deleteCategory(c)}
                          >
                            <Trash2 size={12}/>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="list-heading">
            {category.toLowerCase() === 'names' ? 'COMMUNICATION AREAS' : 'LOCATIONS'} <span>{category.toLowerCase() === 'names' ? (combatMode ? communicationZones.length : 0) : filtered.length}</span>
          </div>

          <div className="pin-list">
            {category.toLowerCase() === 'names' ? (!combatMode ? <div className="empty">Communication areas are only visible in Combat Mode.</div> : canViewZones ? communicationZones.map(zone => <div key={zone.id} className="pin-row" style={{display:'flex',alignItems:'center',gap:9}}><span className="pin-dot" style={{background:zone.color}}/><span className="pin-row-copy"><strong>{zone.name}</strong><small>COMMUNICATION AREA</small></span></div>) : <div className="empty">You do not have permission to view communication areas.</div>) : filtered.map(p => (
              <button
                className="pin-row"
                key={p.id}
                onClick={() => {
                  navigateWorkspace("map", String(p.id));
                  if (canEdit(p.category) || canDelete(p.category)) {
                    editPin(p);
                  } else {
                    setNotice(`${p.title} — ${p.description || p.category}`);
                  }
                }}
              >
                <span
                  className="pin-dot"
                  style={{ background: categoryColor(p.category) }}
                />
                <span className="pin-row-copy">
                  <strong>{p.title}</strong>
                  <small>{p.category}</small>
                </span>
                <span className="arrow">↗</span>
              </button>
            ))}
            {!filtered.length && (
              <div className="empty">No locations match your search yet.</div>
            )}
          </div>

          <div className="sidebar-foot">
            LOS SANTOS • BLAINE COUNTY<br/>
            <span>Unofficial fan-made community project</span>
          </div>
        </aside>

        <section className="map-area">
          <div className="map-toolbar">
            <div className="map-label">
              <MapPin size={15}/> SAN ANDREAS <span>/</span> MAP
            </div>

            <div className="map-tools">
              {canCreateZones && !zoneDrawing && <button className="add-btn" onClick={beginZoneDrawing}><Plus size={16}/> Add Area</button>}
              {zoneDrawing && <><input value={zoneName} onChange={e=>setZoneName(e.target.value)} placeholder="Area name" aria-label="Area name" style={{maxWidth:150}}/><label style={{color:'#ffad66',fontSize:11}}>Colour <input type="color" value={zoneColor} onChange={e=>setZoneColor(e.target.value)}/></label></>}
              {category.toLowerCase() !== 'names' && (isOwner || visibleCategories.some(c => canAdd(c.name))) && (
                <span style={{ fontSize: 10, color: '#ffad66' }}>
                  {selectedPosition ? 'LOCATION SELECTED' : 'CLICK MAP TO SELECT'}
                </span>
              )}

              {category.toLowerCase() !== 'names' && (isOwner || visibleCategories.some(c => canAdd(c.name))) && (
                <button
                  className="add-btn"
                  onClick={startNew}
                  disabled={!selectedPosition}
                  title={!selectedPosition ? 'Click the map first' : 'Add pin here'}
                >
                  <Plus size={16}/> Add Pin
                </button>
              )}
            </div>
          </div>

          <div className="map-frame">
            <MapContainer
              crs={L.CRS.Simple}
              bounds={bounds}
              minZoom={-3}
              maxZoom={3}
              zoom={-2}
              maxBounds={[
                [-100, -100],
                [MAP_HEIGHT + 100, MAP_WIDTH + 100]
              ]}
              maxBoundsViscosity={0.8}
              zoomControl={true}
              attributionControl={false}
              className="leaflet-map"
            >
              <MapImage src={mapUrl}/>

              <ClickCapture active={rangeDrawing || zoneDrawing || (category.toLowerCase() !== 'names' && (isOwner || visibleCategories.some(c => canAdd(c.name))))} onPick={handleMapPick}/>
              {zoneDrawing && zonePoints.length > 1 && <Polyline positions={zonePoints.map(point=>[point.y,point.x])} pathOptions={{color:zoneColor,weight:3,dashArray:'7 5'}}/>}
              {canViewZones && combatMode && communicationZones.map(zone => <Polygon key={`zone-${zone.id}`} knoxRecordId={`zone-${zone.id}`} eventHandlers={{click: () => navigateWorkspace("map", "zone-" + zone.id)}} positions={(zone.coordinates||[]).map(point=>[point.y,point.x])} pathOptions={{color:zone.color,fillColor:zone.color,fillOpacity:0.24,weight:3}}><ZoneNameLabel zone={zone} /><Popup><div className="popup-content"><b>{zone.name}</b><small>COMMUNICATION AREA</small>{canEditZones && <button onClick={()=>editZone(zone)}>Edit name / colour</button>}{canDeleteZones && <button onClick={()=>removeZone(zone)}>Delete area</button>}</div></Popup></Polygon>)}
              {rangeDrawing && rangePoints.length > 1 && <Polyline positions={rangePoints.map(point => [point.y, point.x])} pathOptions={{ color: '#ff8a24', weight: 3, dashArray: '6 6' }}/>}
              {filtered.filter(p => Array.isArray(p.range_coordinates) && p.range_coordinates.length >= 3 && categories.find(c => c.name === p.category)?.allow_ranges).map(p => <Polygon key={`range-${p.id}`} positions={p.range_coordinates.map(point => [point.y, point.x])} pathOptions={{ color: categoryColor(p.category), fillColor: categoryColor(p.category), fillOpacity: 0.22, weight: 2 }}/>)}

              {selectedPosition && !rangeDrawing && (
                <Marker
                  position={[selectedPosition.y, selectedPosition.x]}
                  icon={previewIcon}
                  draggable={true}
                  eventHandlers={{
                    dragend(e) {
                      const pos = e.target.getLatLng();
                      pickLocation({ x: pos.lng, y: pos.lat });
                    }
                  }}
                >
                  <Popup>New pin location — drag to adjust</Popup>
                </Marker>
              )}

              {filtered.map(p => (
                <Marker
                  key={p.id}
                  knoxRecordId={String(p.id)}
                  position={[p.y, p.x]}
                  icon={iconFor(categoryColor(p.category))}
                  draggable={movingPinId === p.id && canEdit(p.category)}
                  eventHandlers={{
                    click: () => navigateWorkspace("map", String(p.id)),
                    dragend: (e) => {
                      if (movingPinId !== p.id || !canEdit(p.category)) return;
                      const pos = e.target.getLatLng();
                      movePin(p, pos);
                      setMovingPinId(null);
                    }
                  }}
                >
                  <Popup>
                    <div className="popup-content">
                      <b>{p.title}</b>
                      <small>{p.category}</small>
                      {p.image_url && <img src={p.image_url} alt=""/>}
                      <p>{p.description}</p>
                      {(canEdit(p.category) || canDelete(p.category)) && (
                        <div className="popup-actions">
                          {canEdit(p.category) && <button onClick={() => {
                            setMovingPinId(p.id);
                            setNotice(`Move mode enabled for ${p.title}. Drag this pin to its new position.`);
                          }}>{movingPinId === p.id ? 'Move mode active' : 'Edit pin'}</button>}
                          {canEdit(p.category) && <button onClick={() => editPin(p)}>Edit details</button>}
                          {movingPinId === p.id && <button onClick={() => setMovingPinId(null)}>Cancel move</button>}
                        </div>
                      )}
                    </div>
                  </Popup>
                </Marker>
              ))}
              <RoutedMapPopup recordId={mapRecord} pin={routedPin} zone={routedZone}/>
            </MapContainer>

            {zoneDrawing ? <div className="placing-banner range-banner"><Crosshair size={16}/> DRAWING AREA · {zonePoints.length} POINTS <button onClick={()=>setZonePoints(points=>points.slice(0,-1))} disabled={!zonePoints.length}>Undo</button><button onClick={finishZoneDrawing}>Save area</button><button onClick={cancelZoneDrawing}>Cancel</button></div> : rangeDrawing ? <div className="placing-banner range-banner"><Crosshair size={16}/> DRAWING PIN RANGE · {rangePoints.length} POINTS <button onClick={() => setRangePoints(points => points.slice(0, -1))} disabled={!rangePoints.length}>Undo</button><button onClick={finishRangeDrawing}>Finish</button><button onClick={cancelRangeDrawing}>Cancel</button></div> : <div className="placing-banner"><Crosshair size={16}/>{isOwner || visibleCategories.some(c => canAdd(c.name)) ? 'CLICK THE MAP TO SELECT A LOCATION' : 'MAP VIEW ONLY'}{selectedPosition && <button onClick={() => setSelectedPosition(null)}>Clear selection</button>}{mapRecord && <>{mapRecordsLoaded && !routedPin && !routedZone && <span>Location unavailable or hidden.</span>}<button onClick={() => navigateWorkspace('map')}>Clear location</button></>}</div>}

            <div className="map-coord">
              KNOX HQ MAP
              <span>•</span>
              {isOwner ? 'OWNER SESSION' : 'MEMBER SESSION'}
            </div>
          </div>

          <div className="map-footer">
            <span>
              Drag to pan • Scroll to zoom
              {' • Drag pins to move them when permitted'}
            </span>
            <span>MAP DATA CONNECTED</span>
          </div>
        </section>
      </main>
      ) : (
        <div className="no-sections"><div className="brand-mark">K</div><h2>KNOX HQ</h2><p>Your account does not currently have access to a section.</p></div>
      )}

      {notice && (
        <div className="toast" role="status">
          {notice}
          <button onClick={() => setNotice('')}><X size={14}/></button>
        </div>
      )}

      {/* The Admin Panel is rendered only when the signed-in profile is the owner. */}
      {isOwner && adminOpen && (
        <AdminPanel {...recordRoute("admin")} onClose={() => {
          const back = parseWorkspacePath(window.history.state?.knoxReturnPath || workspacePath(activeSection));
          navigateWorkspace(allowedSections[back.section] && back.section !== 'admin' ? back.section : 'map', back.record);
        }} onPreview={user => {
          const access = user.moduleAccess || {};
          const section = resolveSection('', { map: access.can_view_map || access.can_lock_combat_mode_only, storages: user.account_type === 'knox' && access.can_view_storages, orders: access.can_view_orders || access.can_view_own_orders, catalogue: access.can_view_catalogue, crafting: access.can_view_crafting, calculator: access.can_view_calculator });
          setPreviewUser(user);
          applyRoute({ section, record: null }, true);
        }} />
      )}

      {editing !== null && !rangeDrawing && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) closeEditor();
          }}
        >
          <div className="modal editor-modal">
            <button className="modal-close" onClick={closeEditor}><X/></button>
            <div className="eyebrow">
              {editing === 'new' ? 'NEW MAP LOCATION' : 'EDIT MAP LOCATION'}
            </div>
            <h2>{editing === 'new' ? 'Add a pin' : 'Edit pin'}</h2>

            <form onSubmit={save}>
              <label>
                Pin title
                <input
                  required
                  maxLength="90"
                  value={draft.title}
                  onChange={e => setField('title', e.target.value)}
                  placeholder="e.g. Hidden package"
                />
              </label>

              <label>
                Category
                <select
                  value={draft.category}
                  onChange={e => setField('category', e.target.value)}
                >
                  {visibleCategories
                    .filter(c => editing === 'new'
                      ? canAdd(c.name)
                      : canEdit(c.name))
                    .map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                </select>
              </label>

              <label>
                Description / notes
                <textarea
                  rows="4"
                  maxLength="2000"
                  value={draft.description || ''}
                  onChange={e => setField('description', e.target.value)}
                  placeholder="Add details for viewers..."
                />
              </label>

              <label className="upload-field">
                <span><ImageIcon size={16}/> Pin image</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={!isOwner}
                  onChange={e => upload(e.target.files?.[0])}
                />
                {!isOwner && (
                  <small>Image uploads are currently owner-only.</small>
                )}
              </label>

              {draft.image_url && (
                <img
                  className="image-preview"
                  src={draft.image_url}
                  alt="Pin preview"
                />
              )}

              <div className="coords">
                MAP POSITION
                <span>
                  X {Math.round(draft.x)} / Y {Math.round(draft.y)}
                </span>
              </div>
              {categories.find(c => c.name === draft.category)?.allow_ranges && (editing === 'new' ? canAdd(draft.category) : canEdit(pins.find(p => p.id === editing)?.category)) && <div className="range-editor"><strong>PIN RANGE</strong><p>{Array.isArray(draft.range_coordinates) && draft.range_coordinates.length >= 3 ? `${draft.range_coordinates.length} points saved for this pin.` : 'No range has been drawn for this pin.'}</p><div className="range-editor-actions"><button type="button" className="small-btn" onClick={beginRangeDrawing}><Crosshair size={13}/>{draft.range_coordinates?.length ? 'Redraw range' : 'Draw range'}</button>{draft.range_coordinates?.length > 0 && <button type="button" className="small-btn" onClick={() => setField('range_coordinates', null)}><Trash2 size={13}/> Remove range</button>}</div></div>}
              <div className="modal-actions">
                {editing !== 'new' && canDelete(
                  pins.find(p => p.id === editing)?.category
                ) && (
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={remove}
                  >
                    <Trash2 size={15}/> Delete
                  </button>
                )}
                <button
                  type="button"
                  className="outline-btn"
                  onClick={closeEditor}
                >
                  Cancel
                </button>
                {(editing === 'new'
                  ? canAdd(draft.category)
                  : canEdit(pins.find(p => p.id === editing)?.category)) && (
                  <button
                    className="primary"
                    disabled={saving || !configured}
                  >
                    <Save size={15}/>
                    {saving ? 'Saving...' : 'Save pin'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      <footer className="mobile-foot">
        Unofficial fan-made project • Not affiliated with Rockstar Games
      </footer>
      </div>
    </div>
  );
}

export default App;

