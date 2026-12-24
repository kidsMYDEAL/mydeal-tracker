import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from './supabaseClient';
import {
Search, Package, Scissors, Truck, IndianRupee, Plus, LogOut,
CheckCircle2, ArrowRight, ArrowLeft, Upload, Zap, Layers, Wrench, Users,
RefreshCw, Trash2, Image as ImageIcon, FileSpreadsheet, AlertCircle,
AlertTriangle, Edit2, X, ChevronDown, ChevronUp
} from 'lucide-react';

const PROD_STAGES = [
'Fabric Order',
'Fabric Received',
'Cutting',
'Stitching / Washing / Embroidery',
'Handwork & Finish',
'Ready for Iron',
'Ready Stock'
];

const DISPATCH_STAGES = [
'Party Order',
'Carton Packaging',
'Sent for Billing',
'Bill Ready',
'Out for Dispatch'
];

function splitCsvLine(line) {
const result = [];
let current = '';
let inQuotes = false;
for (let i = 0; i < line.length; i++) {
const ch = line[i];
if (ch === '"') {
if (inQuotes && line[i + 1] === '"') {
current += '"';
i++;
} else {
inQuotes = !inQuotes;
}
} else if (ch === ',' && !inQuotes) {
result.push(current);
current = '';
} else {
current += ch;
}
}
result.push(current);
return result;
}

function splitDataLine(line) {
const cleanLine = line.replace(/\r$/, '');
return cleanLine.includes('\t') ? cleanLine.split('\t') : splitCsvLine(cleanLine);
}

function isPlaceholderLocation(val) {
const v = (val || '').trim().toLowerCase();
return !v || ['na', 'n/a', '-', 'nil', 'none', 'null'].includes(v);
}

function parseCleanNumber(val, allowDecimal = true) {
const raw = String(val ?? '').trim();
if (!raw) return null;
const cleaned = raw.replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, '');
if (!cleaned) return null;
const num = Number(cleaned);
return Number.isFinite(num) ? num : null;
}

function isOrderHeaderRow(parts) {
const p0 = (parts[0] || '').trim().toLowerCase();
const p1 = (parts[1] || '').trim().toLowerCase();
const p3 = (parts[3] || '').trim().toLowerCase();
const p4 = (parts[4] || '').trim().toLowerCase();
const qtyTest = parseCleanNumber(p4, true);
return (
(p0.includes('agent') || p1.includes('party') || p3.includes('design') || p3.includes('d.no') || p3.includes('d_no')) &&
(!p4 || p4.includes('qty') || p4.includes('quantity') || qtyTest === null || qtyTest <= 0)
);
}

function isRateHeaderRow(parts, mode) {
const p0 = (parts[0] || '').trim().toLowerCase();
const isDNoLabel = ['d.no', 'd_no', 'dno', 'design', 'design no', 'design_no', 'design no.', 'style', 'art no'].some(
k => p0 === k || p0.includes('design') || p0.includes('d.no') || p0.includes('d_no')
);
if (!isDNoLabel) return false;
if (mode === 'dno_rate') {
const r = parseCleanNumber(parts[1], true);
return r === null;
}
if (mode === 'dno_rate_stock') {
const r = parseCleanNumber(parts[1], true);
const s = parseCleanNumber(parts[2], false);
return r === null && s === null;
}
const p1 = (parts[1] || '').trim().toLowerCase();
return !parts[1] || p1.includes('name') || p1.includes('product') || p1.includes('item') || p1.includes('desc');
}

function compareDNo(a, b) {
return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function aggregateItems(items) {
const map = new Map();
items.forEach(item => {
const dNo = String(item.d_no || '').trim();
const qty = Number(item.qty);
if (!dNo || !Number.isFinite(qty) || qty <= 0) return;
const key = dNo.toLowerCase();
if (map.has(key)) {
map.get(key).qty += qty;
} else {
map.set(key, { d_no: dNo, qty });
}
});
return Array.from(map.values());
}

function getEffectivePackQty(row) {
if (!row || !row.selected) return 0;
const n = Number(row.packQty);
if (!Number.isFinite(n) || n <= 0) return 0;
return Math.min(n, row.orderedQty);
}

// Fetches all rows safely past Supabase's default 1,000-row cap
async function fetchAllRows(table, select = '*', orders = []) {
const pageSize = 1000;
let all = [];
let from = 0;
let totalCount = null;

for (let page = 0; page < 50; page++) {
let query = supabase
.from(table)
.select(select, page === 0 ? { count: 'exact' } : undefined)
.range(from, from + pageSize - 1);

orders.forEach(o => {
query = query.order(o.column, { ascending: o.ascending ?? true });
});

const { data, error, count } = await query;
if (error) throw error;
if (page === 0 && typeof count === 'number') totalCount = count;
if (!data || data.length === 0) break;

all = all.concat(data);
from += data.length;

if (totalCount !== null && all.length >= totalCount) break;
if (totalCount === null && data.length < pageSize) break;
}

return all;
}

export default function App() {
const [session, setSession] = useState(null);
const [role, setRole] = useState(null); // 'owner' | 'production' | 'dispatch'
const [displayName, setDisplayName] = useState('');
const [loading, setLoading] = useState(true);
const [authError, setAuthError] = useState('');
const [email, setEmail] = useState('');
const [password, setPassword] = useState('');
const [logoError, setLogoError] = useState(false);

// Navigation & Search
const [activeTab, setActiveTab] = useState('dashboard');
const [prodSubTab, setProdSubTab] = useState('pipeline'); // 'pipeline' | 'jugard' | 'shortage'
const [showDispatchShortage, setShowDispatchShortage] = useState(false);
const [globalSearch, setGlobalSearch] = useState('');
const [agentFilter, setAgentFilter] = useState('ALL');
const [stageFilter, setStageFilter] = useState('ALL');
const [ordersVisibleCount, setOrdersVisibleCount] = useState(30);
const [expandedOrders, setExpandedOrders] = useState({});
const [syncing, setSyncing] = useState(false);

// Rate list filters
const [rateFilter, setRateFilter] = useState('ALL'); // 'ALL' | 'ZERO' | 'SET'
const [rateSearch, setRateSearch] = useState('');
const [ratesVisibleCount, setRatesVisibleCount] = useState(60);

// Shortage filters
const [shortageOnly, setShortageOnly] = useState(true);
const [shortageSearch, setShortageSearch] = useState('');

// Feedback toast / banner
const [toast, setToast] = useState(null); // { type: 'success' | 'warning' | 'error', text: string }

// Data States
const [products, setProducts] = useState([]);
const [rates, setRates] = useState({}); // { d_no: rate }
const [lots, setLots] = useState([]);
const [jugards, setJugards] = useState([]);
const [jugardRates, setJugardRates] = useState({}); // { jugard_id: rate }
const [orders, setOrders] = useState([]);

// Modals
const [showNewLot, setShowNewLot] = useState(false);
const [showNewJugard, setShowNewJugard] = useState(false);
const [showOrderModal, setShowOrderModal] = useState(null); // 'order' | 'direct' | 'edit' | null
const [editingOrder, setEditingOrder] = useState(null);
const [showBulkOrderModal, setShowBulkOrderModal] = useState(false);
const [showNewProduct, setShowNewProduct] = useState(false);
const [editingProduct, setEditingProduct] = useState(null);
const [showBulkModal, setShowBulkModal] = useState(false);
const [saving, setSaving] = useState(false);

// Partial / Split Dispatch Modal States
const [partialOrder, setPartialOrder] = useState(null);
const [partialRows, setPartialRows] = useState([]);
const [partialStockMap, setPartialStockMap] = useState({});
const [partialLoadingStock, setPartialLoadingStock] = useState(false);
const [partialSearch, setPartialSearch] = useState('');
const [partialFilter, setPartialFilter] = useState('ALL'); // 'ALL' | 'READY' | 'SELECTED'
const [partialCartons, setPartialCartons] = useState('');
const [partialLR, setPartialLR] = useState('');
const [partialBatchNote, setPartialBatchNote] = useState('');
const [partialSubmitting, setPartialSubmitting] = useState(false);

// Forms
const [lotForm, setLotForm] = useState({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' });
const [jugardForm, setJugardForm] = useState({ d_no: '', lot_no: '', item_name: '', karigar: '', qty: '', unit: 'pcs', rate: '' });
const [orderForm, setOrderForm] = useState({
party_name: '', agent_name: '', stage: 'Party Order',
cartons: '', lr_number: '', notes: '',
autoCreateMissing: true,
items: [{ d_no: '', qty: '' }]
});
const [prodForm, setProdForm] = useState({ d_no: '', name: '', size_set: '', rate: '', ready_stock: '0', photoFile: null });
const [editProdForm, setEditProdForm] = useState({ d_no: '', name: '', size_set: '', rate: '', ready_stock: '0', photoFile: null });

// Rate List Bulk Upload States
const [rateBulkMode, setRateBulkMode] = useState('dno_rate'); // 'dno_rate' | 'dno_rate_stock' | 'full'
const [bulkText, setBulkText] = useState('');
const [bulkStatus, setBulkStatus] = useState('');
const [bulkError, setBulkError] = useState('');
const [bulkUploading, setBulkUploading] = useState(false);

// Bulk Order Upload States
const [bulkOrderText, setBulkOrderText] = useState('');
const [bulkOrderNote, setBulkOrderNote] = useState('Exhibition Order');
const [bulkOrderStage, setBulkOrderStage] = useState('Party Order');
const [autoAddMissingDesigns, setAutoAddMissingDesigns] = useState(true);
const [bulkOrderStatus, setBulkOrderStatus] = useState('');
const [bulkOrderError, setBulkOrderError] = useState('');
const [bulkOrderUploading, setBulkOrderUploading] = useState(false);

function showToast(type, text) {
setToast({ type, text });
if (type === 'success') {
window.setTimeout(() => {
setToast(prev => (prev && prev.text === text ? null : prev));
}, 6000);
}
}

useEffect(() => {
supabase.auth.getSession().then(({ data: { session } }) => {
setSession(session);
if (session) fetchUserRole(session.user.id);
else setLoading(false);
});

const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
setSession(session);
if (session) fetchUserRole(session.user.id);
else {
setRole(null);
setLoading(false);
}
});
return () => subscription.unsubscribe();
}, []);

async function fetchUserRole(userId) {
setLoading(true);
const { data, error } = await supabase.from('user_roles').select('role, display_name').eq('user_id', userId).single();
if (error) {
showToast('error', `Could not load user role: ${error.message}`);
}
if (data) {
setRole(data.role);
setDisplayName(data.display_name || data.role);
if (data.role === 'production') setActiveTab('production');
else if (data.role === 'dispatch') setActiveTab('dispatch');
else setActiveTab('dashboard');
await loadAllData(data.role);
}
setLoading(false);
}

async function loadAllData(currentRole = role) {
if (!currentRole) return;
setSyncing(true);
try {
const prodData = await fetchAllRows('products', '*', [{ column: 'd_no', ascending: true }]);
prodData.sort((a, b) => compareDNo(a.d_no, b.d_no));
setProducts(prodData);

if (currentRole === 'owner') {
const rateData = await fetchAllRows('product_rates', '*', [{ column: 'd_no', ascending: true }]);
const rMap = {};
rateData.forEach(r => { rMap[r.d_no] = Number(r.rate); });
setRates(rMap);
}

if (currentRole === 'owner' || currentRole === 'production') {
const lotData = await fetchAllRows('production_lots', '*', [
{ column: 'created_at', ascending: false },
{ column: 'id', ascending: false }
]);
setLots(lotData);

const jugData = await fetchAllRows('jugard_entries', '*', [
{ column: 'created_at', ascending: false },
{ column: 'id', ascending: false }
]);
setJugards(jugData);

if (currentRole === 'owner') {
const jrData = await fetchAllRows('jugard_rates', '*', [{ column: 'jugard_id', ascending: true }]);
const jrMap = {};
jrData.forEach(r => { jrMap[r.jugard_id] = Number(r.rate); });
setJugardRates(jrMap);
}
}

if (currentRole === 'owner' || currentRole === 'dispatch') {
const ordData = await fetchAllRows('party_orders', '*', [
{ column: 'created_at', ascending: false },
{ column: 'id', ascending: false }
]);
const itemData = await fetchAllRows('party_order_items', '*', [{ column: 'id', ascending: true }]);
const itemsByOrder = new Map();
itemData.forEach(it => {
if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
itemsByOrder.get(it.order_id).push(it);
});
setOrders(ordData.map(o => ({ ...o, party_order_items: itemsByOrder.get(o.id) || [] })));
}
} catch (err) {
showToast('error', `Data sync error: ${err?.message || 'Could not load data.'}`);
} finally {
setSyncing(false);
}
}

async function handleLogin(e) {
e.preventDefault();
setAuthError('');
const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
if (error) setAuthError(error.message);
}

async function handleLogout() {
await supabase.auth.signOut();
setSession(null);
setRole(null);
setToast(null);
}

// --- STOCK HELPER (reads fresh DB stock, updates safely) ---
async function applyStockDeltaMap(deltaMap) {
const entries = Object.entries(deltaMap).filter(([, delta]) => Number(delta) !== 0);
if (entries.length === 0) return [];

const dNos = entries.map(([dNo]) => dNo);
const stockMap = {};

for (let i = 0; i < dNos.length; i += 100) {
const chunk = dNos.slice(i, i + 100);
const { data: freshProds, error: fetchErr } = await supabase
.from('products')
.select('d_no, ready_stock')
.in('d_no', chunk);
if (fetchErr) throw fetchErr;
(freshProds || []).forEach(p => { stockMap[p.d_no] = Number(p.ready_stock || 0); });
}

const lowStockWarnings = [];
for (const [dNo, delta] of entries) {
if (!(dNo in stockMap)) continue;
const current = stockMap[dNo];
const rawNext = current + Number(delta);
const next = rawNext < 0 ? 0 : rawNext;
if (rawNext < 0) {
lowStockWarnings.push(`D.NO ${dNo} (had ${current}, needed ${Math.abs(delta)} — set to 0)`);
}
const { error: updErr } = await supabase
.from('products')
.update({ ready_stock: next })
.eq('d_no', dNo);
if (updErr) throw updErr;
}

return lowStockWarnings;
}

function resolveDNoCase(rawDNo) {
const trimmed = String(rawDNo || '').trim();
const match = products.find(p => String(p.d_no).trim().toLowerCase() === trimmed.toLowerCase());
return match ? match.d_no : trimmed;
}

// --- PRODUCTION ACTIONS ---
async function createLot(e) {
e.preventDefault();
if (!lotForm.lot_no.trim() || !lotForm.d_no.trim() || !lotForm.qty) return;
const resolvedDNo = resolveDNoCase(lotForm.d_no);
const exists = products.some(p => p.d_no === resolvedDNo);

if (!exists) {
if (role === 'owner') {
const { error: pErr } = await supabase
.from('products')
.upsert([{ d_no: resolvedDNo, name: `Design ${resolvedDNo}`, size_set: '', ready_stock: 0 }], { onConflict: 'd_no', ignoreDuplicates: true });
if (pErr) {
showToast('error', `Could not create D.NO ${resolvedDNo}: ${pErr.message}`);
return;
}
} else {
showToast('error', `D.NO ${resolvedDNo} is not in Rate List yet. Ask Owner to add it first.`);
return;
}
}

const { error } = await supabase.from('production_lots').insert([{
lot_no: lotForm.lot_no.trim(),
d_no: resolvedDNo,
qty: Number(lotForm.qty),
vendor: lotForm.vendor.trim(),
notes: lotForm.notes.trim(),
stage: 'Fabric Order'
}]);
if (!error) {
showToast('success', `Lot ${lotForm.lot_no.trim()} created for D.NO ${resolvedDNo}.`);
setLotForm({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' });
setShowNewLot(false);
await loadAllData();
} else showToast('error', error.message);
}

async function advanceLotStage(lot) {
const idx = PROD_STAGES.indexOf(lot.stage);
if (idx < 0 || idx >= PROD_STAGES.length - 1) return;
const nextStage = PROD_STAGES[idx + 1];

try {
const { error } = await supabase
.from('production_lots')
.update({ stage: nextStage, updated_at: new Date().toISOString() })
.eq('id', lot.id);
if (error) throw error;

if (nextStage === 'Ready Stock') {
await applyStockDeltaMap({ [lot.d_no]: Number(lot.qty) });
showToast('success', `Lot ${lot.lot_no} moved to Ready Stock (+${lot.qty} pcs added to D.NO ${lot.d_no}).`);
} else {
showToast('success', `Lot ${lot.lot_no} moved to ${nextStage}.`);
}
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not update lot stage.');
}
}

async function undoLotStage(lot) {
const idx = PROD_STAGES.indexOf(lot.stage);
if (idx <= 0) return;
const prevStage = PROD_STAGES[idx - 1];
let subtractStock = false;

if (lot.stage === 'Ready Stock') {
subtractStock = window.confirm(
`Lot ${lot.lot_no} (${lot.qty} pcs) is moving back from Ready Stock to ${prevStage}.\n\nClick OK to also subtract ${lot.qty} pcs from D.NO ${lot.d_no} Ready Stock, or Cancel to leave stock unchanged.`
);
}

try {
const { error } = await supabase
.from('production_lots')
.update({ stage: prevStage, updated_at: new Date().toISOString() })
.eq('id', lot.id);
if (error) throw error;

if (subtractStock) {
const warnings = await applyStockDeltaMap({ [lot.d_no]: -Number(lot.qty) });
if (warnings.length > 0) showToast('warning', `Moved back to ${prevStage}. Low stock adjusted: ${warnings[0]}`);
else showToast('success', `Lot ${lot.lot_no} moved back to ${prevStage} (-${lot.qty} pcs).`);
} else {
showToast('success', `Lot ${lot.lot_no} moved back to ${prevStage}.`);
}
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not move lot back.');
}
}

async function deleteLot(lot) {
if (!window.confirm(`Delete Lot ${lot.lot_no} (D.NO ${lot.d_no}, ${lot.qty} pcs)?`)) return;
let subtractStock = false;
if (lot.stage === 'Ready Stock') {
subtractStock = window.confirm(
`This lot was already added to Ready Stock.\nClick OK to subtract ${lot.qty} pcs from D.NO ${lot.d_no}, or Cancel to leave stock as is.`
);
}
try {
const { error } = await supabase.from('production_lots').delete().eq('id', lot.id);
if (error) throw error;
if (subtractStock) {
await applyStockDeltaMap({ [lot.d_no]: -Number(lot.qty) });
}
showToast('success', `Lot ${lot.lot_no} deleted.`);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not delete lot.');
}
}

async function createJugard(e) {
e.preventDefault();
const resolvedDNo = resolveDNoCase(jugardForm.d_no);
if (!products.some(p => p.d_no === resolvedDNo)) {
showToast('error', `D.NO ${resolvedDNo} is not in Rate List yet.`);
return;
}

const { data, error } = await supabase.from('jugard_entries').insert([{
d_no: resolvedDNo,
lot_no: jugardForm.lot_no.trim(),
item_name: jugardForm.item_name.trim(),
karigar: jugardForm.karigar.trim(),
qty: Number(jugardForm.qty),
unit: jugardForm.unit
}]).select().single();

if (!error && data) {
if (role === 'owner' && jugardForm.rate) {
const { error: rErr } = await supabase.from('jugard_rates').insert([{ jugard_id: data.id, rate: Number(jugardForm.rate) }]);
if (rErr) showToast('warning', `Jugard saved, but rate failed: ${rErr.message}`);
}
showToast('success', `Jugard entry "${jugardForm.item_name.trim()}" saved.`);
setJugardForm({ d_no: '', lot_no: '', item_name: '', karigar: '', qty: '', unit: 'pcs', rate: '' });
setShowNewJugard(false);
await loadAllData();
} else if (error) showToast('error', error.message);
}

async function deleteJugard(j) {
if (!window.confirm(`Delete jugard "${j.item_name}" (D.NO ${j.d_no})?`)) return;
try {
if (role === 'owner') {
await supabase.from('jugard_rates').delete().eq('jugard_id', j.id);
}
const { error } = await supabase.from('jugard_entries').delete().eq('id', j.id);
if (error) throw error;
showToast('success', `Jugard "${j.item_name}" deleted.`);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not delete jugard.');
}
}

// --- PARTIAL / SPLIT DISPATCH ACTIONS ---
async function openPartialDispatchModal(order) {
const rawItems = order.party_order_items || [];
if (rawItems.length === 0) {
showToast('error', 'This order has no design items.');
return;
}

const byDNo = new Map();
rawItems.forEach(it => {
const dNo = String(it.d_no || '').trim();
const qty = Number(it.qty || 0);
if (!dNo || qty <= 0) return;
const key = dNo.toLowerCase();
if (!byDNo.has(key)) {
byDNo.set(key, {
d_no: dNo,
orderedQty: qty,
primaryId: it.id,
allIds: [it.id],
extraIds: [],
selected: false,
packQty: String(qty)
});
} else {
const existing = byDNo.get(key);
existing.orderedQty += qty;
existing.allIds.push(it.id);
existing.extraIds.push(it.id);
existing.packQty = String(existing.orderedQty);
}
});

const rows = Array.from(byDNo.values()).sort((a, b) => compareDNo(a.d_no, b.d_no));
const seedStock = {};
rows.forEach(r => {
seedStock[r.d_no] = Number(productByDNo.get(r.d_no)?.ready_stock || 0);
});

setPartialOrder(order);
setPartialRows(rows);
setPartialStockMap(seedStock);
setPartialSearch('');
setPartialFilter('ALL');
setPartialCartons('');
setPartialLR(order.lr_number || '');
setPartialBatchNote('');
setPartialLoadingStock(true);

try {
const dNos = rows.map(r => r.d_no);
const freshMap = { ...seedStock };
for (let i = 0; i < dNos.length; i += 100) {
const chunk = dNos.slice(i, i + 100);
const { data: freshProds, error } = await supabase
.from('products')
.select('d_no, ready_stock')
.in('d_no', chunk);
if (error) throw error;
(freshProds || []).forEach(p => {
freshMap[p.d_no] = Number(p.ready_stock || 0);
});
}
setPartialStockMap(freshMap);
} catch {
// Keep seeded stock values if refresh fails
} finally {
setPartialLoadingStock(false);
}
}

function closePartialDispatchModal() {
if (partialSubmitting) return;
setPartialOrder(null);
setPartialRows([]);
}

function togglePartialRow(dNo) {
setPartialRows(prev =>
prev.map(r => {
if (r.d_no !== dNo) return r;
if (r.selected) return { ...r, selected: false };
const stk = Number(partialStockMap[r.d_no] || 0);
const defaultQty = stk > 0 && stk < r.orderedQty ? stk : r.orderedQty;
return { ...r, selected: true, packQty: String(defaultQty) };
})
);
}

function updatePartialQty(dNo, rawVal) {
setPartialRows(prev =>
prev.map(r => {
if (r.d_no !== dNo) return r;
if (rawVal === '') return { ...r, selected: true, packQty: '' };
const num = Number(rawVal);
if (!Number.isFinite(num) || num < 0) return r;
const clamped = Math.min(num, r.orderedQty);
return { ...r, selected: clamped > 0, packQty: String(clamped) };
})
);
}

function autoPickReadyPartial() {
let picked = 0;
setPartialRows(prev =>
prev.map(r => {
const stk = Number(partialStockMap[r.d_no] || 0);
if (stk > 0) {
picked++;
return { ...r, selected: true, packQty: String(Math.min(stk, r.orderedQty)) };
}
return { ...r, selected: false, packQty: String(r.orderedQty) };
})
);
if (picked === 0) {
showToast('warning', 'None of the designs in this order currently show Ready Stock greater than 0.');
}
}

function selectAllPartial() {
setPartialRows(prev => prev.map(r => ({ ...r, selected: true, packQty: String(r.orderedQty) })));
}

function clearPartialSelection() {
setPartialRows(prev => prev.map(r => ({ ...r, selected: false, packQty: String(r.orderedQty) })));
}

async function submitPartialDispatch(e) {
e.preventDefault();
if (!partialOrder || partialSubmitting) return;

const toPack = partialRows
.map(r => ({ ...r, packQtyNum: getEffectivePackQty(r) }))
.filter(r => r.packQtyNum > 0);

if (toPack.length === 0) {
showToast('error', 'Select at least 1 design with Pack Qty greater than 0.');
return;
}

const isFullOrder =
partialRows.length > 0 &&
partialRows.every(r => getEffectivePackQty(r) === r.orderedQty);

const totalPackPcs = toPack.reduce((s, r) => s + r.packQtyNum, 0);
const totalRemDesigns = partialRows.filter(r => r.orderedQty - getEffectivePackQty(r) > 0).length;
const totalRemPcs = partialRows.reduce((s, r) => s + (r.orderedQty - getEffectivePackQty(r)), 0);
const todayLabel = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

setPartialSubmitting(true);
let createdNewOrderId = null;
const updatedOrigBackups = [];
const deletedOrigBackups = [];

try {
if (isFullOrder) {
const baseNotes = (partialOrder.notes || '').trim();
const extraNote = partialBatchNote.trim();
const mergedNotes = extraNote ? [baseNotes, extraNote].filter(Boolean).join(' • ') : baseNotes;

const { error: updErr } = await supabase
.from('party_orders')
.update({
stage: 'Carton Packaging',
cartons: partialCartons !== '' ? Number(partialCartons) : Number(partialOrder.cartons || 0),
lr_number: partialLR.trim() || partialOrder.lr_number || '',
notes: mergedNotes,
updated_at: new Date().toISOString()
})
.eq('id', partialOrder.id);
if (updErr) throw updErr;
} else {
const baseNotes = (partialOrder.notes || '').trim();
const batchLabel = partialBatchNote.trim() || `Part Dispatch (${todayLabel})`;
const newOrderNotes = [baseNotes, batchLabel].filter(Boolean).join(' • ');

const { data: newOrd, error: insOrdErr } = await supabase
.from('party_orders')
.insert([{
order_type: partialOrder.order_type || 'order',
party_name: partialOrder.party_name,
agent_name: partialOrder.agent_name || '',
stage: 'Carton Packaging',
cartons: Number(partialCartons || 0),
lr_number: partialLR.trim(),
notes: newOrderNotes
}])
.select()
.single();
if (insOrdErr || !newOrd) throw insOrdErr || new Error('Could not create dispatch batch.');
createdNewOrderId = newOrd.id;

const newItemsPayload = toPack.map(r => ({
order_id: createdNewOrderId,
d_no: r.d_no,
qty: r.packQtyNum
}));
const { error: insItemsErr } = await supabase
.from('party_order_items')
.insert(newItemsPayload);
if (insItemsErr) {
await supabase.from('party_orders').delete().eq('id', createdNewOrderId);
createdNewOrderId = null;
throw insItemsErr;
}

// Update or remove packed quantities from the original Party Order (with rollback backup)
const originalById = new Map((partialOrder.party_order_items || []).map(it => [it.id, it]));

for (const r of toPack) {
const remaining = r.orderedQty - r.packQtyNum;
if (remaining > 0) {
const origPrimary = originalById.get(r.primaryId);
if (origPrimary) updatedOrigBackups.push({ id: r.primaryId, oldQty: Number(origPrimary.qty) });
const { error: uErr } = await supabase
.from('party_order_items')
.update({ qty: remaining })
.eq('id', r.primaryId);
if (uErr) throw uErr;

if (r.extraIds.length > 0) {
r.extraIds.forEach(eid => {
const origExtra = originalById.get(eid);
if (origExtra) deletedOrigBackups.push({ order_id: partialOrder.id, d_no: origExtra.d_no, qty: Number(origExtra.qty) });
});
const { error: dErr } = await supabase
.from('party_order_items')
.delete()
.in('id', r.extraIds);
if (dErr) throw dErr;
}
} else {
r.allIds.forEach(aid => {
const origRow = originalById.get(aid);
if (origRow) deletedOrigBackups.push({ order_id: partialOrder.id, d_no: origRow.d_no, qty: Number(origRow.qty) });
});
const { error: dErr } = await supabase
.from('party_order_items')
.delete()
.in('id', r.allIds);
if (dErr) throw dErr;
}
}

await supabase
.from('party_orders')
.update({ updated_at: new Date().toISOString() })
.eq('id', partialOrder.id);
}

// Deduct Ready Stock only for the packed items/quantities
const deltaMap = {};
toPack.forEach(r => {
deltaMap[r.d_no] = (deltaMap[r.d_no] || 0) - r.packQtyNum;
});
const warnings = await applyStockDeltaMap(deltaMap);

const partyLabel = partialOrder.party_name;
setPartialOrder(null);
setPartialRows([]);
await loadAllData();

if (warnings.length > 0) {
showToast(
'warning',
isFullOrder
? `${partyLabel}: Full order (${totalPackPcs} pcs) → Carton Packaging. Low stock: ${warnings.slice(0, 3).join(', ')}${warnings.length > 3 ? ` +${warnings.length - 3} more` : ''}`
: `${partyLabel}: Packed ${toPack.length} designs (${totalPackPcs} pcs) → Carton Packaging; ${totalRemDesigns} designs (${totalRemPcs} pcs) still pending. Low stock: ${warnings.slice(0, 3).join(', ')}${warnings.length > 3 ? '...' : ''}`
);
} else {
showToast(
'success',
isFullOrder
? `${partyLabel}: Full order (${toPack.length} designs, ${totalPackPcs} pcs) moved to Carton Packaging.`
: `${partyLabel}: Packed ${toPack.length} designs (${totalPackPcs} pcs) → Carton Packaging. ${totalRemDesigns} designs (${totalRemPcs} pcs) stay in Party Order.`
);
}
} catch (err) {
// Best-effort rollback if splitting the original order hit an error
if (createdNewOrderId) {
try {
for (const b of updatedOrigBackups) {
await supabase.from('party_order_items').update({ qty: b.oldQty }).eq('id', b.id);
}
if (deletedOrigBackups.length > 0) {
await supabase.from('party_order_items').insert(deletedOrigBackups);
}
await supabase.from('party_order_items').delete().eq('order_id', createdNewOrderId);
await supabase.from('party_orders').delete().eq('id', createdNewOrderId);
} catch {
// Ignore rollback secondary errors
}
}
showToast('error', err?.message || 'Could not process dispatch selection.');
} finally {
setPartialSubmitting(false);
}
}

// --- DISPATCH ACTIONS ---
function openNewOrderModal(type) {
setEditingOrder(null);
setOrderForm({
party_name: '',
agent_name: '',
stage: type === 'direct' ? 'Carton Packaging' : 'Party Order',
cartons: '',
lr_number: '',
notes: '',
autoCreateMissing: true,
items: [{ d_no: '', qty: '' }]
});
setShowOrderModal(type);
}

function openEditOrderModal(order) {
setEditingOrder(order);
const items = (order.party_order_items || []).map(i => ({ id: i.id, d_no: i.d_no, qty: String(i.qty) }));
setOrderForm({
party_name: order.party_name || '',
agent_name: order.agent_name || '',
stage: order.stage || 'Party Order',
cartons: order.cartons ? String(order.cartons) : '',
lr_number: order.lr_number || '',
notes: order.notes || '',
autoCreateMissing: true,
items: items.length > 0 ? items : [{ d_no: '', qty: '' }]
});
setShowOrderModal('edit');
}

async function ensureProductsExistForOrder(items, autoCreate) {
const existingLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p.d_no]));
const missing = [];
const resolved = items.map(it => {
const key = String(it.d_no).trim().toLowerCase();
if (existingLookup.has(key)) {
return { ...it, d_no: existingLookup.get(key) };
}
missing.push(String(it.d_no).trim());
return it;
});

const uniqueMissing = Array.from(new Set(missing));
if (uniqueMissing.length > 0) {
if (role !== 'owner') {
throw new Error(`Design(s) not in Rate List: ${uniqueMissing.join(', ')}. Ask Owner to add them first.`);
}
if (!autoCreate) {
throw new Error(`Missing design(s): ${uniqueMissing.join(', ')}. Tick "Auto-add missing designs" or add them in Rate List.`);
}
const stubProducts = uniqueMissing.map(d_no => ({
d_no,
name: `Design ${d_no}`,
size_set: '',
ready_stock: 0
}));
const { error: prodErr } = await supabase
.from('products')
.upsert(stubProducts, { onConflict: 'd_no', ignoreDuplicates: true });
if (prodErr) throw prodErr;
}
return resolved;
}

async function saveOrderModal(e) {
e.preventDefault();
if (saving) return;
const rawItems = orderForm.items.filter(i => String(i.d_no).trim() && Number(i.qty) > 0);
if (!orderForm.party_name.trim() || rawItems.length === 0) {
showToast('error', 'Enter Party Name and at least one valid D.NO + Qty.');
return;
}

setSaving(true);
try {
const resolvedRaw = await ensureProductsExistForOrder(rawItems, orderForm.autoCreateMissing);
const validItems = aggregateItems(resolvedRaw);

if (showOrderModal === 'edit' && editingOrder) {
const oldStageIdx = DISPATCH_STAGES.indexOf(editingOrder.stage);
const newStage = orderForm.stage;
const newStageIdx = DISPATCH_STAGES.indexOf(newStage);

const { error: updErr } = await supabase
.from('party_orders')
.update({
party_name: orderForm.party_name.trim(),
agent_name: orderForm.agent_name.trim(),
stage: newStage,
cartons: Number(orderForm.cartons || 0),
lr_number: orderForm.lr_number.trim(),
notes: orderForm.notes.trim(),
updated_at: new Date().toISOString()
})
.eq('id', editingOrder.id);
if (updErr) throw updErr;

const oldItems = editingOrder.party_order_items || [];
const oldByDNo = new Map();
const extraOldIdsToDelete = [];
oldItems.forEach(it => {
const key = String(it.d_no).trim().toLowerCase();
if (!oldByDNo.has(key)) oldByDNo.set(key, it);
else extraOldIdsToDelete.push(it.id);
});

const matchedOldIds = new Set();
for (const it of validItems) {
const key = String(it.d_no).trim().toLowerCase();
const existing = oldByDNo.get(key);
if (existing) {
matchedOldIds.add(existing.id);
if (Number(existing.qty) !== Number(it.qty)) {
const { error: uErr } = await supabase
.from('party_order_items')
.update({ qty: Number(it.qty) })
.eq('id', existing.id);
if (uErr) throw uErr;
}
} else {
const { error: iErr } = await supabase
.from('party_order_items')
.insert([{ order_id: editingOrder.id, d_no: it.d_no, qty: Number(it.qty) }]);
if (iErr) throw iErr;
}
}

const idsToDelete = [...extraOldIdsToDelete];
oldByDNo.forEach(it => {
if (!matchedOldIds.has(it.id)) idsToDelete.push(it.id);
});
if (idsToDelete.length > 0) {
const { error: dErr } = await supabase.from('party_order_items').delete().in('id', idsToDelete);
if (dErr) throw dErr;
}

const deltaMap = {};
if (oldStageIdx >= 1) {
aggregateItems(oldItems).forEach(it => {
deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) + Number(it.qty);
});
}
if (newStageIdx >= 1) {
validItems.forEach(it => {
deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) - Number(it.qty);
});
}

const warnings = await applyStockDeltaMap(deltaMap);
setShowOrderModal(null);
setEditingOrder(null);
await loadAllData();

if (warnings.length > 0) {
showToast('warning', `Order updated! Low stock on: ${warnings.slice(0, 4).join(', ')}${warnings.length > 4 ? '...' : ''}`);
} else {
showToast('success', `Order "${orderForm.party_name.trim()}" updated.`);
}
} else {
const isDirect = showOrderModal === 'direct';
const targetStage = isDirect ? 'Carton Packaging' : 'Party Order';
const { data: orderData, error } = await supabase.from('party_orders').insert([{
order_type: isDirect ? 'direct' : 'order',
party_name: orderForm.party_name.trim(),
agent_name: orderForm.agent_name.trim(),
stage: targetStage,
cartons: Number(orderForm.cartons || 0),
lr_number: orderForm.lr_number.trim(),
notes: orderForm.notes.trim()
}]).select().single();
if (error) throw error;

const itemsToInsert = validItems.map(i => ({
order_id: orderData.id,
d_no: i.d_no,
qty: Number(i.qty)
}));
const { error: itemErr } = await supabase.from('party_order_items').insert(itemsToInsert);
if (itemErr) {
await supabase.from('party_orders').delete().eq('id', orderData.id);
throw itemErr;
}

let warnings = [];
if (isDirect) {
const deltaMap = {};
validItems.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) - Number(it.qty); });
warnings = await applyStockDeltaMap(deltaMap);
}

setShowOrderModal(null);
await loadAllData();

if (warnings.length > 0) {
showToast('warning', `Direct order saved! Low stock on: ${warnings.slice(0, 4).join(', ')}${warnings.length > 4 ? '...' : ''}`);
} else {
showToast('success', isDirect ? `Direct dispatch saved & stock deducted.` : `Order "${orderForm.party_name.trim()}" saved.`);
}
}
} catch (err) {
showToast('error', err?.message || 'Could not save order.');
} finally {
setSaving(false);
}
}

async function advanceOrderStage(order) {
const idx = DISPATCH_STAGES.indexOf(order.stage);
if (idx <= 0 || idx >= DISPATCH_STAGES.length - 1) return;
const nextStage = DISPATCH_STAGES[idx + 1];

try {
const { error } = await supabase
.from('party_orders')
.update({ stage: nextStage, updated_at: new Date().toISOString() })
.eq('id', order.id);
if (error) throw error;

await loadAllData();
showToast('success', `${order.party_name} moved to ${nextStage}.`);
} catch (err) {
showToast('error', err?.message || 'Could not update order stage.');
}
}

async function moveOrderStageBack(order) {
const idx = DISPATCH_STAGES.indexOf(order.stage);
if (idx <= 0) return;
const prevStage = DISPATCH_STAGES[idx - 1];
const items = aggregateItems(order.party_order_items || []);
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);

let restoreStock = false;
if (idx === 1 && prevStage === 'Party Order' && items.length > 0) {
restoreStock = window.confirm(
`Move "${order.party_name}" back to Party Order?\n\nClick OK to restore ${totalPcs} pcs back into Ready Stock, or Cancel to keep current stock unchanged.`
);
}

try {
const { error } = await supabase
.from('party_orders')
.update({ stage: prevStage, updated_at: new Date().toISOString() })
.eq('id', order.id);
if (error) throw error;

if (restoreStock) {
const deltaMap = {};
items.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) + Number(it.qty); });
await applyStockDeltaMap(deltaMap);
showToast('success', `${order.party_name} moved back to Party Order (+${totalPcs} pcs restored).`);
} else {
showToast('success', `${order.party_name} moved back to ${prevStage}.`);
}
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not move order back.');
}
}

async function deleteOrder(order) {
const items = aggregateItems(order.party_order_items || []);
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);
if (!window.confirm(`Delete order "${order.party_name}" (${totalPcs} pcs)? This cannot be undone.`)) return;

const stageIdx = DISPATCH_STAGES.indexOf(order.stage);
let restoreStock = false;
if (stageIdx >= 1 && items.length > 0) {
restoreStock = window.confirm(
`This order was already in "${order.stage}" (stock deducted).\n\nClick OK to restore ${totalPcs} pcs back to Ready Stock, or Cancel to leave stock unchanged.`
);
}

try {
const { error: iErr } = await supabase.from('party_order_items').delete().eq('order_id', order.id);
if (iErr) throw iErr;
const { error: oErr } = await supabase.from('party_orders').delete().eq('id', order.id);
if (oErr) throw oErr;

if (restoreStock) {
const deltaMap = {};
items.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) + Number(it.qty); });
await applyStockDeltaMap(deltaMap);
}
showToast('success', `Order "${order.party_name}" deleted${restoreStock ? ` (+${totalPcs} pcs restored)` : ''}.`);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not delete order.');
}
}

// --- DISPATCH: BULK ORDER PARSER & UPLOAD ---
const parsedBulkOrders = useMemo(() => {
const prodLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p.d_no]));
const groupsMap = new Map();
const missingDesignsMap = new Map();
const skippedRows = [];
let totalLines = 0;
let totalPcs = 0;

const rawLines = bulkOrderText.split(/\r?\n/);
rawLines.forEach((rawLine, index) => {
if (!rawLine.trim()) return;
const parts = splitDataLine(rawLine);

if (isOrderHeaderRow(parts)) return;

if (parts.length < 5) {
skippedRows.push({ line: index + 1, reason: 'Less than 5 columns (expected: Agent, Party, Location, Design No, Qty)' });
return;
}

const agent = (parts[0] || '').trim();
const party = (parts[1] || '').trim();
const rawLoc = (parts[2] || '').trim();
const location = isPlaceholderLocation(rawLoc) ? '' : rawLoc;
const rawDNo = (parts[3] || '').trim();
const qty = parseCleanNumber(parts[4], true);

if (!party || !rawDNo || qty === null || qty <= 0) {
skippedRows.push({ line: index + 1, reason: 'Missing Party, Design No, or valid Qty' });
return;
}

const dNoKey = rawDNo.toLowerCase();
const resolvedDNo = prodLookup.get(dNoKey) || rawDNo;
if (!prodLookup.has(dNoKey)) {
missingDesignsMap.set(dNoKey, rawDNo);
}

const groupKey = `${party.toLowerCase()}|||${agent.toLowerCase()}`;
if (!groupsMap.has(groupKey)) {
groupsMap.set(groupKey, {
key: groupKey,
party_name: party,
agent_name: agent,
locations: new Set(),
itemsMap: new Map(),
totalQty: 0
});
}

const group = groupsMap.get(groupKey);
if (location) group.locations.add(location);

const prevItem = group.itemsMap.get(dNoKey);
if (prevItem) prevItem.qty += qty;
else group.itemsMap.set(dNoKey, { d_no: resolvedDNo, qty });

group.totalQty += qty;
totalLines++;
totalPcs += qty;
});

const ordersList = Array.from(groupsMap.values()).map(g => ({
key: g.key,
party_name: g.party_name,
agent_name: g.agent_name,
locations: Array.from(g.locations),
items: Array.from(g.itemsMap.values()),
totalQty: g.totalQty
}));

return {
orders: ordersList,
missingDesigns: Array.from(missingDesignsMap.values()),
skippedRows,
totalLines,
totalPcs
};
}, [bulkOrderText, products]);

async function handleBulkOrderFile(e) {
const file = e.target.files?.[0];
if (!file) return;
try {
const text = await file.text();
setBulkOrderText(text);
setBulkOrderStatus('');
setBulkOrderError('');
} catch {
setBulkOrderError('Could not read file. Try copy-pasting directly from Excel.');
}
e.target.value = '';
}

async function handleBulkOrderImport() {
if (parsedBulkOrders.orders.length === 0 || bulkOrderUploading) return;
setBulkOrderUploading(true);
setBulkOrderError('');
setBulkOrderStatus('Preparing upload...');

try {
if (role === 'owner' && autoAddMissingDesigns && parsedBulkOrders.missingDesigns.length > 0) {
setBulkOrderStatus(`Adding ${parsedBulkOrders.missingDesigns.length} missing design(s) to Rate List...`);
const stubProducts = parsedBulkOrders.missingDesigns.map(d_no => ({
d_no,
name: `Design ${d_no}`,
size_set: '',
ready_stock: 0
}));
for (let i = 0; i < stubProducts.length; i += 200) {
const { error: prodErr } = await supabase
.from('products')
.upsert(stubProducts.slice(i, i + 200), { onConflict: 'd_no', ignoreDuplicates: true });
if (prodErr) {
setBulkOrderError(`Could not auto-add missing designs: ${prodErr.message}`);
return;
}
}
}

let importedOrders = 0;
let importedItems = 0;
let importedPcs = 0;
const failed = [];
const deductDelta = {};
const shouldDeduct = DISPATCH_STAGES.indexOf(bulkOrderStage) >= 1;
const tagNote = bulkOrderNote.trim();

for (let i = 0; i < parsedBulkOrders.orders.length; i++) {
const g = parsedBulkOrders.orders[i];
setBulkOrderStatus(`Uploading order ${i + 1} of ${parsedBulkOrders.orders.length}: ${g.party_name}...`);

const noteParts = [];
if (g.locations.length > 0) noteParts.push(`Location: ${g.locations.join(', ')}`);
if (tagNote) noteParts.push(tagNote);

const { data: orderData, error: ordErr } = await supabase
.from('party_orders')
.insert([{
order_type: 'order',
party_name: g.party_name,
agent_name: g.agent_name,
stage: bulkOrderStage,
cartons: 0,
lr_number: '',
notes: noteParts.join(' • ')
}])
.select()
.single();

if (ordErr || !orderData) {
failed.push(`${g.party_name}${g.agent_name ? ` (${g.agent_name})` : ''}: ${ordErr?.message || 'Insert failed'}`);
continue;
}

const itemsToInsert = g.items.map(it => ({
order_id: orderData.id,
d_no: it.d_no,
qty: it.qty
}));

const { error: itemErr } = await supabase.from('party_order_items').insert(itemsToInsert);
if (itemErr) {
await supabase.from('party_orders').delete().eq('id', orderData.id);
failed.push(`${g.party_name}${g.agent_name ? ` (${g.agent_name})` : ''}: ${itemErr.message}`);
continue;
}

if (shouldDeduct) {
g.items.forEach(it => {
deductDelta[it.d_no] = (deductDelta[it.d_no] || 0) - Number(it.qty);
});
}

importedOrders++;
importedItems += g.items.length;
importedPcs += g.totalQty;
}

let lowStockWarnings = [];
if (shouldDeduct && Object.keys(deductDelta).length > 0) {
setBulkOrderStatus('Updating Ready Stock...');
lowStockWarnings = await applyStockDeltaMap(deductDelta);
}

await loadAllData();

if (failed.length === 0) {
const warnSuffix = lowStockWarnings.length > 0 ? ` (${lowStockWarnings.length} designs hit low stock/0)` : '';
setBulkOrderStatus(`Done! ${importedOrders} party orders (${importedItems} design items, ${importedPcs} pcs) imported.${warnSuffix}`);
setBulkOrderText('');
} else {
setBulkOrderStatus(`Partial upload: ${importedOrders} of ${parsedBulkOrders.orders.length} party orders imported.`);
setBulkOrderError(`${failed.length} order(s) failed. First error: ${failed[0]}`);
}
} catch (err) {
setBulkOrderError(err?.message || 'Unexpected error while uploading orders.');
} finally {
setBulkOrderUploading(false);
}
}

// --- OWNER: PRODUCT ADD, EDIT, DELETE & BULK RATE UPLOAD ---
async function createProduct(e) {
e.preventDefault();
const dNo = prodForm.d_no.trim();
if (!dNo) return;

try {
let photoUrl = '';
if (prodForm.photoFile) {
const ext = prodForm.photoFile.name.split('.').pop();
const filePath = `${dNo}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, prodForm.photoFile, { upsert: true });
if (upErr) throw upErr;
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
photoUrl = pub.publicUrl;
}

const { error } = await supabase.from('products').upsert([{
d_no: dNo,
name: prodForm.name.trim() || `Design ${dNo}`,
size_set: prodForm.size_set.trim(),
ready_stock: Number(prodForm.ready_stock || 0),
...(photoUrl ? { photo_url: photoUrl } : {})
}], { onConflict: 'd_no' });
if (error) throw error;

if (prodForm.rate !== '') {
const rNum = Number(prodForm.rate);
if (Number.isFinite(rNum) && rNum >= 0) {
const { error: rErr } = await supabase.from('product_rates').upsert([{ d_no: dNo, rate: rNum }], { onConflict: 'd_no' });
if (rErr) throw rErr;
}
}

showToast('success', `Design D.NO ${dNo} saved.`);
setProdForm({ d_no: '', name: '', size_set: '', rate: '', ready_stock: '0', photoFile: null });
setShowNewProduct(false);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not save design.');
}
}

function openEditProduct(p) {
setEditingProduct(p);
setEditProdForm({
d_no: p.d_no,
name: p.name || '',
size_set: p.size_set || '',
rate: rates[p.d_no] !== undefined ? String(rates[p.d_no]) : '',
ready_stock: String(p.ready_stock ?? 0),
photoFile: null
});
}

async function saveEditedProduct(e) {
e.preventDefault();
if (!editingProduct || saving) return;
setSaving(true);

try {
let photoUrl = '';
if (editProdForm.photoFile) {
const ext = editProdForm.photoFile.name.split('.').pop();
const filePath = `${editingProduct.d_no}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, editProdForm.photoFile, { upsert: true });
if (upErr) throw upErr;
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
photoUrl = pub.publicUrl;
}

const updatePayload = {
name: editProdForm.name.trim() || `Design ${editingProduct.d_no}`,
size_set: editProdForm.size_set.trim(),
ready_stock: Number(editProdForm.ready_stock || 0),
...(photoUrl ? { photo_url: photoUrl } : {})
};
const { error } = await supabase.from('products').update(updatePayload).eq('d_no', editingProduct.d_no);
if (error) throw error;

if (editProdForm.rate !== '') {
const rNum = Number(editProdForm.rate);
if (!Number.isFinite(rNum) || rNum < 0) throw new Error('Rate must be 0 or higher.');
const { error: rErr } = await supabase
.from('product_rates')
.upsert([{ d_no: editingProduct.d_no, rate: rNum }], { onConflict: 'd_no' });
if (rErr) throw rErr;
}

showToast('success', `D.NO ${editingProduct.d_no} updated.`);
setEditingProduct(null);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not update design.');
} finally {
setSaving(false);
}
}

async function deleteProduct(p) {
if (!window.confirm(`Delete D.NO ${p.d_no}? (If used in any order or lot, deletion will be blocked.)`)) return;
try {
await supabase.from('product_rates').delete().eq('d_no', p.d_no);
const { error } = await supabase.from('products').delete().eq('d_no', p.d_no);
if (error) throw error;
showToast('success', `D.NO ${p.d_no} deleted.`);
setEditingProduct(null);
await loadAllData();
} catch (err) {
showToast('error', `Could not delete D.NO ${p.d_no}: ${err?.message || 'It may be linked to existing orders or lots.'}`);
}
}

const parsedBulkRates = useMemo(() => {
const existingLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p]));
const rowsByKey = new Map();
const skipped = [];

bulkText.split(/\r?\n/).forEach((rawLine, index) => {
if (!rawLine.trim()) return;
const parts = splitDataLine(rawLine);
if (isRateHeaderRow(parts, rateBulkMode)) return;

const rawDNo = (parts[0] || '').trim();
if (!rawDNo) {
skipped.push({ line: index + 1, reason: 'Blank D.NO' });
return;
}

const key = rawDNo.toLowerCase();
const existing = existingLookup.get(key);
const d_no = existing ? existing.d_no : rawDNo;

if (rateBulkMode === 'dno_rate') {
if (parts.length < 2) {
skipped.push({ line: index + 1, reason: 'Expected 2 columns: D.NO, Rate' });
return;
}
const rate = parseCleanNumber(parts[1], true);
if (rate === null) {
skipped.push({ line: index + 1, reason: `Invalid rate "${parts[1]}"` });
return;
}
rowsByKey.set(key, { d_no, exists: !!existing, rate, name: null, size_set: null, ready_stock: null });
} else if (rateBulkMode === 'dno_rate_stock') {
if (parts.length < 2) {
skipped.push({ line: index + 1, reason: 'Expected D.NO, Rate, Stock' });
return;
}
const rate = parts[1] !== undefined && parts[1].trim() !== '' ? parseCleanNumber(parts[1], true) : null;
const ready_stock = parts[2] !== undefined && parts[2].trim() !== '' ? parseCleanNumber(parts[2], false) : null;
rowsByKey.set(key, { d_no, exists: !!existing, rate, name: null, size_set: null, ready_stock });
} else {
const name = parts[1] !== undefined && parts[1].trim() !== '' ? parts[1].trim() : null;
const size_set = parts[2] !== undefined && parts[2].trim() !== '' ? parts[2].trim() : null;
const rate = parts[3] !== undefined && parts[3].trim() !== '' ? parseCleanNumber(parts[3], true) : null;
const ready_stock = parts[4] !== undefined && parts[4].trim() !== '' ? parseCleanNumber(parts[4], false) : null;
rowsByKey.set(key, { d_no, exists: !!existing, rate, name, size_set, ready_stock });
}
});

const rows = Array.from(rowsByKey.values());
const newCount = rows.filter(r => !r.exists).length;
const rateUpdateCount = rows.filter(r => r.rate !== null).length;
const stockUpdateCount = rows.filter(r => r.ready_stock !== null).length;
return { rows, skipped, newCount, rateUpdateCount, stockUpdateCount };
}, [bulkText, rateBulkMode, products]);

async function handleBulkRateFile(e) {
const file = e.target.files?.[0];
if (!file) return;
try {
const text = await file.text();
setBulkText(text);
setBulkStatus('');
setBulkError('');
} catch {
setBulkError('Could not read file. Try copy-pasting directly from Excel.');
}
e.target.value = '';
}

async function handleBulkImport() {
if (parsedBulkRates.rows.length === 0 || bulkUploading) return;
setBulkUploading(true);
setBulkError('');
setBulkStatus('Uploading...');

try {
const existingLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p]));
const newProducts = [];
const existingUpdates = [];
const rateRows = [];

parsedBulkRates.rows.forEach(r => {
const existing = existingLookup.get(r.d_no.toLowerCase());
if (!existing) {
newProducts.push({
d_no: r.d_no,
name: r.name || `Design ${r.d_no}`,
size_set: r.size_set || '',
ready_stock: r.ready_stock !== null ? r.ready_stock : 0
});
} else {
const hasProdChange = r.name !== null || r.size_set !== null || r.ready_stock !== null;
if (hasProdChange) {
existingUpdates.push({
d_no: existing.d_no,
name: r.name !== null ? r.name : existing.name,
size_set: r.size_set !== null ? r.size_set : (existing.size_set || ''),
ready_stock: r.ready_stock !== null ? r.ready_stock : Number(existing.ready_stock || 0)
});
}
}
if (r.rate !== null) {
rateRows.push({ d_no: r.d_no, rate: r.rate });
}
});

for (let i = 0; i < newProducts.length; i += 200) {
const { error } = await supabase
.from('products')
.upsert(newProducts.slice(i, i + 200), { onConflict: 'd_no', ignoreDuplicates: true });
if (error) throw new Error(`Adding new designs failed: ${error.message}`);
}

for (let i = 0; i < existingUpdates.length; i += 200) {
const { error } = await supabase
.from('products')
.upsert(existingUpdates.slice(i, i + 200), { onConflict: 'd_no' });
if (error) throw new Error(`Updating existing designs failed: ${error.message}`);
}

for (let i = 0; i < rateRows.length; i += 200) {
const { error } = await supabase
.from('product_rates')
.upsert(rateRows.slice(i, i + 200), { onConflict: 'd_no' });
if (error) throw new Error(`Saving rates failed: ${error.message}`);
}

await loadAllData();
setBulkStatus(
`Done! ${rateRows.length} rate(s) saved, ${newProducts.length} new design(s) added, ${existingUpdates.length} design(s) updated.`
);
setBulkText('');
} catch (err) {
setBulkError(err?.message || 'Unexpected error during Rate List import.');
setBulkStatus('');
} finally {
setBulkUploading(false);
}
}

async function handleBulkPhotos(e) {
const files = Array.from(e.target.files || []);
if (files.length === 0) return;
setBulkError('');
setBulkStatus(`Uploading ${files.length} photos...`);
let matched = 0;
const errors = [];

for (const file of files) {
const baseName = file.name.replace(/\.[^/.]+$/, '').trim();
const prod = products.find(p => p.d_no.toLowerCase() === baseName.toLowerCase());
if (!prod) continue;

const ext = file.name.split('.').pop();
const filePath = `${prod.d_no}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, file, { upsert: true });
if (upErr) {
errors.push(`${file.name}: ${upErr.message}`);
continue;
}
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
const { error: dbErr } = await supabase.from('products').update({ photo_url: pub.publicUrl }).eq('d_no', prod.d_no);
if (dbErr) errors.push(`${file.name}: ${dbErr.message}`);
else matched++;
}

setBulkStatus(`Matched & uploaded ${matched} of ${files.length} photos!`);
if (errors.length > 0) setBulkError(`${errors.length} photo(s) failed. First: ${errors[0]}`);
e.target.value = '';
await loadAllData();
}

// --- DERIVED DATA ---
const productByDNo = useMemo(() => {
const map = new Map();
products.forEach(p => map.set(p.d_no, p));
return map;
}, [products]);

const uniqueAgents = useMemo(() => {
const set = new Set(orders.map(o => o.agent_name).filter(Boolean));
return Array.from(set).sort();
}, [orders]);

const filteredOrders = useMemo(() => {
return orders.filter(o => {
if (agentFilter !== 'ALL' && o.agent_name !== agentFilter) return false;
if (stageFilter !== 'ALL' && o.stage !== stageFilter) return false;
return true;
});
}, [orders, agentFilter, stageFilter]);

const pendingRateCount = useMemo(() => {
return products.filter(p => !(rates[p.d_no] > 0)).length;
}, [products, rates]);

const filteredProducts = useMemo(() => {
const q = rateSearch.trim().toLowerCase();
return products.filter(p => {
const r = rates[p.d_no] || 0;
if (rateFilter === 'ZERO' && r > 0) return false;
if (rateFilter === 'SET' && !(r > 0)) return false;
if (q && !p.d_no.toLowerCase().includes(q) && !(p.name || '').toLowerCase().includes(q)) return false;
return true;
});
}, [products, rates, rateFilter, rateSearch]);

const partialSummary = useMemo(() => {
const q = partialSearch.trim().toLowerCase();
const readyRows = partialRows.filter(r => Number(partialStockMap[r.d_no] || 0) > 0);
const selectedRows = partialRows.filter(r => getEffectivePackQty(r) > 0);
const selectedPcs = selectedRows.reduce((s, r) => s + getEffectivePackQty(r), 0);
const totalOrderedPcs = partialRows.reduce((s, r) => s + r.orderedQty, 0);
const remainingDesignsCount = partialRows.filter(r => r.orderedQty - getEffectivePackQty(r) > 0).length;
const remainingPcs = totalOrderedPcs - selectedPcs;
const isFullOrder = partialRows.length > 0 && remainingDesignsCount === 0;

const filteredRows = partialRows.filter(r => {
const stk = Number(partialStockMap[r.d_no] || 0);
if (partialFilter === 'READY' && stk <= 0) return false;
if (partialFilter === 'SELECTED' && !r.selected) return false;
if (q && !r.d_no.toLowerCase().includes(q)) return false;
return true;
});

return {
readyCount: readyRows.length,
selectedCount: selectedRows.length,
selectedPcs,
totalOrderedPcs,
remainingDesignsCount,
remainingPcs,
isFullOrder,
filteredRows
};
}, [partialRows, partialStockMap, partialFilter, partialSearch]);

const shortageRows = useMemo(() => {
const pendingMap = new Map();
orders
.filter(o => o.stage === 'Party Order')
.forEach(o => {
const seenInOrder = new Set();
(o.party_order_items || []).forEach(it => {
const dNo = it.d_no;
const qty = Number(it.qty || 0);
if (!pendingMap.has(dNo)) pendingMap.set(dNo, { d_no: dNo, qty: 0, ordersCount: 0 });
pendingMap.get(dNo).qty += qty;
if (!seenInOrder.has(dNo)) {
seenInOrder.add(dNo);
pendingMap.get(dNo).ordersCount += 1;
}
});
});

const inProdMap = new Map();
if (role === 'owner') {
lots
.filter(l => l.stage !== 'Ready Stock')
.forEach(l => {
inProdMap.set(l.d_no, (inProdMap.get(l.d_no) || 0) + Number(l.qty || 0));
});
}

const rows = Array.from(pendingMap.values()).map(p => {
const prod = productByDNo.get(p.d_no);
const ready = Number(prod?.ready_stock || 0);
const inProd = inProdMap.get(p.d_no) || 0;
const shortVsReady = Math.max(0, p.qty - ready);
const netShort = Math.max(0, p.qty - ready - inProd);
return {
d_no: p.d_no,
name: prod?.name || `Design ${p.d_no}`,
pendingQty: p.qty,
ordersCount: p.ordersCount,
readyStock: ready,
inProdQty: inProd,
shortVsReady,
netShort
};
});

rows.sort((a, b) => (b.netShort - a.netShort) || (b.shortVsReady - a.shortVsReady) || compareDNo(a.d_no, b.d_no));
return rows;
}, [orders, lots, productByDNo, role]);

const filteredShortageRows = useMemo(() => {
const q = shortageSearch.trim().toLowerCase();
return shortageRows.filter(r => {
if (shortageOnly && (role === 'owner' ? r.netShort <= 0 : r.shortVsReady <= 0)) return false;
if (q && !r.d_no.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false;
return true;
});
}, [shortageRows, shortageOnly, shortageSearch, role]);

const shortageDesignsCount = useMemo(() => {
return shortageRows.filter(r => (role === 'owner' ? r.netShort > 0 : r.shortVsReady > 0)).length;
}, [shortageRows, role]);

const totalPendingOrderPcs = useMemo(() => {
return shortageRows.reduce((s, r) => s + r.pendingQty, 0);
}, [shortageRows]);

const searchResults = useMemo(() => {
const q = globalSearch.trim().toLowerCase();
if (!q) return null;
const matchedProducts = products.filter(p => p.d_no.toLowerCase().includes(q) || (p.name || '').toLowerCase().includes(q));
const matchedLots = lots.filter(l => l.d_no.toLowerCase().includes(q) || l.lot_no.toLowerCase().includes(q) || (l.vendor || '').toLowerCase().includes(q));
const matchedOrders = orders.filter(o =>
o.party_name.toLowerCase().includes(q) ||
(o.agent_name || '').toLowerCase().includes(q) ||
(o.notes || '').toLowerCase().includes(q) ||
(o.lr_number || '').toLowerCase().includes(q) ||
(o.party_order_items || []).some(i => i.d_no.toLowerCase().includes(q))
);
return {
products: matchedProducts.slice(0, 20),
productsTotal: matchedProducts.length,
lots: matchedLots.slice(0, 20),
lotsTotal: matchedLots.length,
orders: matchedOrders.slice(0, 20),
ordersTotal: matchedOrders.length
};
}, [globalSearch, products, lots, orders]);

function openLotFromShortage(row) {
setLotForm({
lot_no: '',
d_no: row.d_no,
qty: String(row.netShort > 0 ? row.netShort : row.shortVsReady),
vendor: '',
notes: 'Against pending orders'
});
setShowNewLot(true);
}

// --- REUSABLE SHORTAGE TABLE ---
function renderShortageView() {
return (
<div className="space-y-3">
<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap items-center gap-2">
<button
onClick={() => setShortageOnly(true)}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${shortageOnly ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}
>
Shortage Only ({shortageDesignsCount})
</button>
<button
onClick={() => setShortageOnly(false)}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${!shortageOnly ? 'bg-[#0097A7] text-white' : 'bg-slate-100 text-slate-600'}`}
>
All Pending Designs ({shortageRows.length})
</button>
</div>
<input
value={shortageSearch}
onChange={e => setShortageSearch(e.target.value)}
placeholder="Filter D.NO..."
className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs w-40 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
</div>

<p className="text-[11px] text-slate-500 px-1">
Calculated from items still in <strong>Party Order</strong> stage (items already split to Carton Packaging or later have already deducted stock).
</p>

<div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">D.NO</th>
<th className="p-3 font-bold text-right">Pending Orders</th>
<th className="p-3 font-bold text-right">Ready Stock</th>
{role === 'owner' && <th className="p-3 font-bold text-right">In Prod</th>}
<th className="p-3 font-bold text-right">{role === 'owner' ? 'Net Short' : 'Short vs Ready'}</th>
{role === 'owner' && <th className="p-3 font-bold text-right">Action</th>}
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{filteredShortageRows.map(r => (
<tr key={r.d_no} className="hover:bg-slate-50">
<td className="p-3">
<p className="font-bold text-slate-900">D.NO {r.d_no}</p>
<p className="text-[11px] text-slate-400">{r.ordersCount} order(s)</p>
</td>
<td className="p-3 text-right font-semibold text-slate-800">{r.pendingQty}</td>
<td className="p-3 text-right font-semibold text-emerald-700">{r.readyStock}</td>
{role === 'owner' && <td className="p-3 text-right font-semibold text-amber-700">{r.inProdQty}</td>}
<td className="p-3 text-right">
{(role === 'owner' ? r.netShort : r.shortVsReady) > 0 ? (
<span className="font-extrabold text-red-600">{role === 'owner' ? r.netShort : r.shortVsReady} pcs</span>
) : (
<span className="text-emerald-600 font-bold">OK</span>
)}
</td>
{role === 'owner' && (
<td className="p-3 text-right">
{r.netShort > 0 && (
<button
onClick={() => openLotFromShortage(r)}
className="px-2.5 py-1 rounded-lg bg-[#0097A7] text-white text-[11px] font-bold hover:opacity-90"
>
+ Lot
</button>
)}
</td>
)}
</tr>
))}
{filteredShortageRows.length === 0 && (
<tr>
<td colSpan={role === 'owner' ? 6 : 4} className="p-8 text-center text-slate-400">
{shortageOnly ? 'No shortages! Ready stock (and active lots) cover pending orders.' : 'No orders currently in Party Order stage.'}
</td>
</tr>
)}
</tbody>
</table>
</div>
</div>
);
}

// --- RENDER: LOADING / LOGIN ---
if (loading) {
return (
<div className="min-h-screen flex items-center justify-center bg-slate-50">
<div className="text-center">
<RefreshCw className="w-8 h-8 animate-spin text-[#0097A7] mx-auto mb-2" />
<p className="text-sm text-slate-600 font-medium">Loading myDeal Tracker...</p>
</div>
</div>
);
}

if (!session) {
return (
<div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0097A7]/10 via-white to-[#D81B60]/10 p-4">
<div className="bg-white w-full max-w-sm rounded-2xl shadow-xl border border-slate-100 p-6">
<div className="text-center mb-6">
{!logoError ? (
<img src="/logo.png" alt="myDeal" onError={() => setLogoError(true)} className="h-16 mx-auto object-contain mb-2" />
) : (
<h1 className="text-3xl font-extrabold tracking-tight">
<span className="text-[#0097A7]">my</span><span className="text-[#D81B60]">Deal</span>
</h1>
)}
<p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Rajaram Product • Office Tracker</p>
</div>

<form onSubmit={handleLogin} className="space-y-4">
<div>
<label className="block text-xs font-semibold text-slate-600 mb-1">Staff / Owner Email</label>
<input
type="email"
required
placeholder="owner@mydeal.in"
value={email}
onChange={e => setEmail(e.target.value)}
className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0097A7] text-sm"
/>
</div>
<div>
<label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
<input
type="password"
required
placeholder="••••••••"
value={password}
onChange={e => setPassword(e.target.value)}
className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0097A7] text-sm"
/>
</div>
{authError && (
<div className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {authError}
</div>
)}
<button
type="submit"
className="w-full py-3 rounded-xl bg-gradient-to-r from-[#0097A7] to-[#D81B60] text-white font-semibold text-sm shadow-md hover:opacity-95 transition"
>
Sign In
</button>
</form>
</div>
</div>
);
}

// --- MAIN APP METRICS ---
const totalReadyStock = products.reduce((sum, p) => sum + (p.ready_stock || 0), 0);
const totalStockValue = products.reduce((sum, p) => sum + (Math.max(0, p.ready_stock || 0) * (rates[p.d_no] || 0)), 0);
const activeLotsCount = lots.filter(l => l.stage !== 'Ready Stock').length;
const pendingOrdersCount = orders.filter(o => o.stage !== 'Out for Dispatch').length;

return (
<div className="min-h-screen bg-slate-50 pb-20">
<datalist id="dno-datalist">
{products.map(p => (
<option key={p.d_no} value={p.d_no}>
{p.name ? `${p.name} (Stock: ${p.ready_stock})` : `Stock: ${p.ready_stock}`}
</option>
))}
</datalist>
<datalist id="agents-list">
{uniqueAgents.map(a => <option key={a} value={a} />)}
</datalist>

{/* Top Header */}
<header className="bg-white border-b border-slate-200 sticky top-0 z-30">
<div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
<div className="flex items-center gap-2.5">
{!logoError ? (
<img src="/logo.png" alt="myDeal" onError={() => setLogoError(true)} className="h-9 object-contain" />
) : (
<span className="text-xl font-extrabold">
<span className="text-[#0097A7]">my</span><span className="text-[#D81B60]">Deal</span>
</span>
)}
<span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 capitalize">
{displayName}
</span>
</div>
<div className="flex items-center gap-2">
<button onClick={() => loadAllData()} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" title="Refresh">
<RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-[#0097A7]' : ''}`} />
</button>
<button onClick={handleLogout} className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600" title="Logout">
<LogOut className="w-4 h-4" />
</button>
</div>
</div>

<div className="max-w-5xl mx-auto px-4 pb-3">
<div className="relative">
<Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
<input
type="text"
value={globalSearch}
onChange={e => setGlobalSearch(e.target.value)}
placeholder="Auto-Search D.NO, Party Name, Agent, Location, LR, or Lot No..."
className="w-full pl-10 pr-4 py-2 bg-slate-100 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
</div>
</div>
</header>

<main className="max-w-5xl mx-auto px-4 pt-4 space-y-4">
{/* Global Feedback Toast Banner */}
{toast && (
<div
className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-start justify-between gap-2 border ${
toast.type === 'error'
? 'bg-red-50 border-red-200 text-red-800'
: toast.type === 'warning'
? 'bg-amber-50 border-amber-200 text-amber-800'
: 'bg-emerald-50 border-emerald-200 text-emerald-800'
}`}
>
<span className="flex items-start gap-2">
{toast.type === 'error' ? (
<AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
) : toast.type === 'warning' ? (
<AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
) : (
<CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
)}
<span>{toast.text}</span>
</span>
<button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100 p-0.5">
<X className="w-4 h-4" />
</button>
</div>
)}

{/* Global Search Overlay Results */}
{searchResults && (
<div className="bg-white rounded-2xl shadow-md border border-[#0097A7]/30 p-4 space-y-4">
<div className="flex justify-between items-center">
<h3 className="text-sm font-bold text-[#0097A7]">Search Results for "{globalSearch}"</h3>
<button onClick={() => setGlobalSearch('')} className="text-xs text-slate-500 underline">Clear</button>
</div>

{searchResults.products.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">
Designs & Stock {searchResults.productsTotal > 20 ? `(showing 20 of ${searchResults.productsTotal})` : ''}
</p>
<div className="grid sm:grid-cols-2 gap-2">
{searchResults.products.map(p => (
<div key={p.d_no} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
{p.photo_url ? (
<img src={p.photo_url} alt={p.d_no} className="w-12 h-12 rounded-lg object-cover" />
) : (
<div className="w-12 h-12 rounded-lg bg-slate-200 flex items-center justify-center text-slate-400"><ImageIcon className="w-5 h-5" /></div>
)}
<div className="text-xs flex-1 min-w-0">
<p className="font-bold text-slate-800 truncate">D.NO {p.d_no} • {p.name}</p>
<p className="text-slate-500">Ready Stock: <strong className="text-emerald-600">{p.ready_stock} pcs</strong></p>
{role === 'owner' && (
<p className="text-[#D81B60] font-bold">Rate: ₹{rates[p.d_no] || 0}</p>
)}
</div>
{role === 'owner' && (
<button onClick={() => openEditProduct(p)} className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#D81B60]" title="Edit">
<Edit2 className="w-3.5 h-3.5" />
</button>
)}
</div>
))}
</div>
</div>
)}

{searchResults.lots.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">
Production Lots {searchResults.lotsTotal > 20 ? `(showing 20 of ${searchResults.lotsTotal})` : ''}
</p>
<div className="space-y-1.5">
{searchResults.lots.map(l => (
<div key={l.id} className="text-xs p-2.5 rounded-xl bg-amber-50/60 border border-amber-100 flex justify-between">
<span><strong>Lot {l.lot_no}</strong> (D.NO {l.d_no}) • {l.qty} pcs • {l.vendor || 'In-house'}</span>
<span className="font-bold text-amber-700">{l.stage}</span>
</div>
))}
</div>
</div>
)}

{searchResults.orders.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">
Party Orders / Dispatches {searchResults.ordersTotal > 20 ? `(showing 20 of ${searchResults.ordersTotal})` : ''}
</p>
<div className="space-y-1.5">
{searchResults.orders.map(o => (
<div key={o.id} className="text-xs p-2.5 rounded-xl bg-sky-50/60 border border-sky-100 flex justify-between items-center gap-2">
<div className="min-w-0">
<span><strong>{o.party_name}</strong> {o.agent_name ? `(Agent: ${o.agent_name})` : ''}</span>
{o.notes && <p className="text-[11px] text-slate-500 truncate">{o.notes}</p>}
</div>
<div className="flex items-center gap-1.5 shrink-0">
<span className="font-bold text-[#0097A7]">{o.stage}</span>
{o.stage === 'Party Order' && (
<button
onClick={() => openPartialDispatchModal(o)}
className="px-2 py-1 rounded-lg bg-[#0097A7] text-white text-[10px] font-bold"
>
Pack
</button>
)}
<button onClick={() => openEditOrderModal(o)} className="p-1 rounded-lg bg-white border border-slate-200 text-slate-600" title="Edit Order">
<Edit2 className="w-3.5 h-3.5" />
</button>
</div>
</div>
))}
</div>
</div>
)}
</div>
)}

{/* OWNER DASHBOARD */}
{activeTab === 'dashboard' && role === 'owner' && (
<div className="space-y-4">
<div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Ready Stock</p>
<p className="text-2xl font-extrabold text-emerald-600 mt-1">{totalReadyStock.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">pieces ready</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Stock Value</p>
<p className="text-2xl font-extrabold text-[#D81B60] mt-1">₹{totalStockValue.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">Owner only</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Pending Order Pcs</p>
<p className="text-2xl font-extrabold text-[#0097A7] mt-1">{totalPendingOrderPcs.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">in Party Order stage</p>
</div>
<button
onClick={() => { setActiveTab('production'); setProdSubTab('shortage'); }}
className="bg-white p-4 rounded-2xl border border-red-200 shadow-sm text-left hover:bg-red-50/40 transition"
>
<p className="text-xs text-red-600 font-semibold">Shortage Designs</p>
<p className="text-2xl font-extrabold text-red-600 mt-1">{shortageDesignsCount}</p>
<p className="text-[11px] text-slate-400">Tap to view shortage →</p>
</button>
<button
onClick={() => { setActiveTab('rates'); setRateFilter('ZERO'); }}
className="bg-white p-4 rounded-2xl border border-amber-200 shadow-sm text-left hover:bg-amber-50/40 transition"
>
<p className="text-xs text-amber-700 font-semibold">Rate Pending (₹0)</p>
<p className="text-2xl font-extrabold text-amber-600 mt-1">{pendingRateCount}</p>
<p className="text-[11px] text-slate-400">Tap to update rates →</p>
</button>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Active Lots / Orders</p>
<p className="text-2xl font-extrabold text-slate-800 mt-1">{activeLotsCount} / {pendingOrdersCount}</p>
<p className="text-[11px] text-slate-400">lots • pending dispatch</p>
</div>
</div>
</div>
)}

{/* PRODUCTION TAB */}
{activeTab === 'production' && (role === 'owner' || role === 'production') && (
<div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex bg-slate-200/70 p-1 rounded-xl flex-wrap">
<button
onClick={() => setProdSubTab('pipeline')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'pipeline' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'}`}
>
<Scissors className="w-3.5 h-3.5 inline mr-1" /> Pipeline
</button>
<button
onClick={() => setProdSubTab('jugard')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'jugard' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'}`}
>
<Wrench className="w-3.5 h-3.5 inline mr-1" /> Jugard
</button>
{role === 'owner' && (
<button
onClick={() => setProdSubTab('shortage')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'shortage' ? 'bg-white text-red-600 shadow-sm' : 'text-slate-600'}`}
>
<AlertTriangle className="w-3.5 h-3.5 inline mr-1" /> Shortage ({shortageDesignsCount})
</button>
)}
</div>

{prodSubTab === 'pipeline' && (
<button onClick={() => { setLotForm({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' }); setShowNewLot(true); }} className="px-3.5 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm">
<Plus className="w-4 h-4" /> New Production Lot
</button>
)}
{prodSubTab === 'jugard' && (
<button onClick={() => setShowNewJugard(true)} className="px-3.5 py-2 rounded-xl bg-[#D81B60] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm">
<Plus className="w-4 h-4" /> Add Jugard Entry
</button>
)}
</div>

{prodSubTab === 'pipeline' ? (
<div className="grid sm:grid-cols-2 gap-3">
{lots.map(lot => {
const stageIdx = PROD_STAGES.indexOf(lot.stage);
const isDone = lot.stage === 'Ready Stock';
return (
<div key={lot.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
<div className="flex justify-between items-start gap-2">
<div>
<span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">Lot {lot.lot_no}</span>
<h4 className="font-bold text-slate-900 mt-1">D.NO {lot.d_no} • {lot.qty} pcs</h4>
<p className="text-xs text-slate-500">Karigar/Vendor: {lot.vendor || 'In-house'}</p>
{lot.notes && <p className="text-[11px] text-slate-400 mt-0.5">{lot.notes}</p>}
</div>
<div className="flex flex-col items-end gap-1.5">
<span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
{lot.stage}
</span>
<button onClick={() => deleteLot(lot)} className="text-slate-400 hover:text-red-600 p-1" title="Delete Lot">
<Trash2 className="w-3.5 h-3.5" />
</button>
</div>
</div>
<div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
<div className="bg-[#0097A7] h-full transition-all" style={{ width: `${((stageIdx + 1) / PROD_STAGES.length) * 100}%` }} />
</div>
<div className="flex gap-2">
{stageIdx > 0 && (
<button
onClick={() => undoLotStage(lot)}
className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-200"
>
<ArrowLeft className="w-3.5 h-3.5" /> Back
</button>
)}
{!isDone && (
<button
onClick={() => advanceLotStage(lot)}
className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800"
>
Move to: {PROD_STAGES[stageIdx + 1]} <ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>
</div>
);
})}
{lots.length === 0 && <p className="text-sm text-slate-400 col-span-2 text-center py-10">No production lots yet.</p>}
</div>
) : prodSubTab === 'jugard' ? (
<div className="space-y-2.5">
{jugards.map(j => {
const r = jugardRates[j.id];
return (
<div key={j.id} className="bg-white p-3.5 rounded-2xl border border-slate-200 flex justify-between items-center gap-2">
<div>
<p className="font-bold text-sm text-slate-800">{j.item_name} <span className="text-xs font-normal text-slate-500">({j.qty} {j.unit})</span></p>
<p className="text-xs text-slate-500">D.NO {j.d_no} {j.lot_no ? `• Lot ${j.lot_no}` : ''} • Karigar: <strong>{j.karigar}</strong></p>
</div>
<div className="flex items-center gap-3">
{role === 'owner' && r !== undefined && (
<div className="text-right">
<p className="text-xs font-bold text-[#D81B60]">₹{r}/{j.unit}</p>
<p className="text-[11px] text-slate-500">Total: ₹{(r * j.qty).toLocaleString('en-IN')}</p>
</div>
)}
<button onClick={() => deleteJugard(j)} className="text-slate-400 hover:text-red-600 p-1" title="Delete Jugard">
<Trash2 className="w-4 h-4" />
</button>
</div>
</div>
);
})}
{jugards.length === 0 && <p className="text-sm text-slate-400 text-center py-10">No jugard entries yet.</p>}
</div>
) : (
renderShortageView()
)}
</div>
)}

{/* DISPATCH TAB */}
{activeTab === 'dispatch' && (role === 'owner' || role === 'dispatch') && (
<div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex flex-wrap items-center gap-2">
<Users className="w-4 h-4 text-slate-400" />
<select
value={agentFilter}
onChange={e => { setAgentFilter(e.target.value); setOrdersVisibleCount(30); }}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none"
>
<option value="ALL">All Agents</option>
{uniqueAgents.map(a => <option key={a} value={a}>{a}</option>)}
</select>
<select
value={stageFilter}
onChange={e => { setStageFilter(e.target.value); setOrdersVisibleCount(30); }}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none"
>
<option value="ALL">All Stages ({orders.length})</option>
{DISPATCH_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
</select>
<button
onClick={() => setShowDispatchShortage(v => !v)}
className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 border ${showDispatchShortage ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-600 border-red-200'}`}
>
<AlertTriangle className="w-3.5 h-3.5" /> Shortage ({shortageDesignsCount})
</button>
</div>
<div className="flex flex-wrap gap-2">
<button
onClick={() => {
setBulkOrderStatus('');
setBulkOrderError('');
setShowBulkOrderModal(true);
}}
className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
>
<FileSpreadsheet className="w-4 h-4" /> Bulk Upload Orders
</button>
<button onClick={() => openNewOrderModal('order')} className="px-3 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center gap-1">
<Plus className="w-4 h-4" /> New Party Order
</button>
<button onClick={() => openNewOrderModal('direct')} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
<Zap className="w-4 h-4" /> Direct / WhatsApp
</button>
</div>
</div>

{showDispatchShortage && renderShortageView()}

<div className="flex items-center justify-between text-xs text-slate-500 px-1">
<span>Showing {Math.min(ordersVisibleCount, filteredOrders.length)} of {filteredOrders.length} orders</span>
<span>
Filtered Pcs:{' '}
<strong className="text-slate-800">
{filteredOrders
.reduce((sum, o) => sum + (o.party_order_items || []).reduce((s, i) => s + Number(i.qty), 0), 0)
.toLocaleString('en-IN')}
</strong>
</span>
</div>

<div className="grid sm:grid-cols-2 gap-3">
{filteredOrders.slice(0, ordersVisibleCount).map(order => {
const stageIdx = DISPATCH_STAGES.indexOf(order.stage);
const isDone = order.stage === 'Out for Dispatch';
const items = order.party_order_items || [];
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);
const totalVal = items.reduce((s, i) => s + (Number(i.qty) * (rates[i.d_no] || 0)), 0);
const isExpanded = !!expandedOrders[order.id];
const visibleItems = isExpanded || items.length <= 6 ? items : items.slice(0, 6);

const readyItemsCount = stageIdx === 0
? aggregateItems(items).filter(it => Number(productByDNo.get(it.d_no)?.ready_stock || 0) > 0).length
: 0;
const shortItemsCount = stageIdx === 0
? aggregateItems(items).filter(it => Number(productByDNo.get(it.d_no)?.ready_stock || 0) < Number(it.qty)).length
: 0;

return (
<div key={order.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
<div className="flex justify-between items-start gap-2">
<div className="min-w-0">
<div className="flex flex-wrap items-center gap-1.5">
{order.order_type === 'direct' && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Direct</span>
)}
{order.agent_name && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">Agent: {order.agent_name}</span>
)}
{stageIdx === 0 && readyItemsCount > 0 && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
Ready: {readyItemsCount}
</span>
)}
{stageIdx === 0 && shortItemsCount > 0 && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
Short: {shortItemsCount}
</span>
)}
</div>
<h4 className="font-bold text-slate-900 mt-1 break-words">{order.party_name}</h4>
<p className="text-xs text-slate-500">
Total: {totalPcs} pcs ({items.length} designs){order.cartons ? ` • ${order.cartons} Cartons` : ''}
</p>
{order.notes && (
<p className="text-[11px] text-slate-600 mt-0.5">{order.notes}</p>
)}
{order.lr_number && (
<p className="text-[11px] text-slate-500">LR / Transport: {order.lr_number}</p>
)}
</div>
<div className="flex flex-col items-end gap-1.5 shrink-0">
<span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-800'}`}>
{order.stage}
</span>
<div className="flex gap-1">
<button
onClick={() => openEditOrderModal(order)}
className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
title="Edit Order"
>
<Edit2 className="w-3.5 h-3.5" />
</button>
<button
onClick={() => deleteOrder(order)}
className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-red-50 hover:text-red-600"
title="Delete Order"
>
<Trash2 className="w-3.5 h-3.5" />
</button>
</div>
</div>
</div>

<div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
{visibleItems.map(it => {
const ready = Number(productByDNo.get(it.d_no)?.ready_stock || 0);
const isShort = stageIdx === 0 && ready < Number(it.qty);
return (
<div key={it.id} className="flex justify-between text-xs gap-2">
<span className={`font-semibold ${isShort ? 'text-red-600' : 'text-slate-700'}`}>
D.NO {it.d_no} {isShort ? <span className="text-[10px] font-normal">(stk: {ready})</span> : ''}
</span>
<span className="text-slate-600 shrink-0">
{it.qty} pcs {role === 'owner' && rates[it.d_no] ? `• ₹${(it.qty * rates[it.d_no]).toLocaleString('en-IN')}` : ''}
</span>
</div>
);
})}
{items.length > 6 && (
<button
onClick={() => setExpandedOrders(prev => ({ ...prev, [order.id]: !isExpanded }))}
className="text-[11px] font-bold text-[#0097A7] flex items-center gap-0.5 pt-1"
>
{isExpanded ? <><ChevronUp className="w-3.5 h-3.5" /> Show less</> : <><ChevronDown className="w-3.5 h-3.5" /> Show all {items.length} designs</>}
</button>
)}
{role === 'owner' && totalVal > 0 && (
<div className="border-t border-slate-200 pt-1 mt-1 flex justify-between text-xs font-bold text-[#D81B60]">
<span>Order Value</span>
<span>₹{totalVal.toLocaleString('en-IN')}</span>
</div>
)}
</div>

<div className="flex gap-2">
{stageIdx > 0 && (
<button
onClick={() => moveOrderStageBack(order)}
className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-200"
>
<ArrowLeft className="w-3.5 h-3.5" /> Back
</button>
)}
{stageIdx === 0 ? (
<button
onClick={() => openPartialDispatchModal(order)}
className="flex-1 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-95"
>
<Package className="w-3.5 h-3.5" /> Select & Pack (-Stock)
</button>
) : !isDone ? (
<button
onClick={() => advanceOrderStage(order)}
className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800"
>
Move to: {DISPATCH_STAGES[stageIdx + 1]} <ArrowRight className="w-3.5 h-3.5" />
</button>
) : null}
</div>
</div>
);
})}
{filteredOrders.length === 0 && <p className="text-sm text-slate-400 col-span-2 text-center py-10">No orders match your filter.</p>}
</div>

{filteredOrders.length > ordersVisibleCount && (
<div className="flex justify-center gap-2 pt-2">
<button
onClick={() => setOrdersVisibleCount(c => c + 30)}
className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700"
>
Show 30 more ({filteredOrders.length - ordersVisibleCount} left)
</button>
<button
onClick={() => setOrdersVisibleCount(filteredOrders.length)}
className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-white"
>
Show All
</button>
</div>
)}
</div>
)}

{/* RATE LIST & BULK UPLOAD (OWNER ONLY) */}
{activeTab === 'rates' && role === 'owner' && (
<div className="space-y-4">
<div className="flex flex-wrap justify-between items-center gap-2">
<h2 className="font-bold text-slate-800">Product Master & Rate List ({products.length})</h2>
<div className="flex gap-2">
<button
onClick={() => { setBulkStatus(''); setBulkError(''); setShowBulkModal(true); }}
className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
>
<FileSpreadsheet className="w-4 h-4" /> Bulk Upload
</button>
<button onClick={() => setShowNewProduct(true)} className="px-3 py-2 rounded-xl bg-[#D81B60] text-white text-xs font-bold flex items-center gap-1.5">
<Plus className="w-4 h-4" /> Add Design
</button>
</div>
</div>

<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap gap-1.5">
<button
onClick={() => { setRateFilter('ALL'); setRatesVisibleCount(60); }}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${rateFilter === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
>
All ({products.length})
</button>
<button
onClick={() => { setRateFilter('ZERO'); setRatesVisibleCount(60); }}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${rateFilter === 'ZERO' ? 'bg-amber-500 text-white' : 'bg-amber-50 text-amber-800'}`}
>
Rate Pending ₹0 ({pendingRateCount})
</button>
<button
onClick={() => { setRateFilter('SET'); setRatesVisibleCount(60); }}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${rateFilter === 'SET' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700'}`}
>
Rate Set ({products.length - pendingRateCount})
</button>
</div>
<input
value={rateSearch}
onChange={e => { setRateSearch(e.target.value); setRatesVisibleCount(60); }}
placeholder="Search D.NO or Name..."
className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs w-44 focus:outline-none focus:ring-2 focus:ring-[#D81B60]"
/>
</div>

<div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
{filteredProducts.slice(0, ratesVisibleCount).map(p => (
<div key={p.d_no} className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center gap-3 shadow-sm">
{p.photo_url ? (
<img src={p.photo_url} alt={p.d_no} className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-100" />
) : (
<div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 shrink-0"><ImageIcon className="w-6 h-6" /></div>
)}
<div className="min-w-0 flex-1">
<p className="font-bold text-sm text-slate-900 truncate">D.NO {p.d_no}</p>
<p className="text-xs text-slate-600 truncate">{p.name}</p>
<p className="text-[11px] text-slate-400">Size: {p.size_set || '-'} • Stock: <strong className="text-emerald-600">{p.ready_stock}</strong></p>
<p className={`text-sm font-extrabold mt-0.5 ${(rates[p.d_no] || 0) > 0 ? 'text-[#D81B60]' : 'text-amber-600'}`}>
₹{rates[p.d_no] || 0}
</p>
</div>
<button
onClick={() => openEditProduct(p)}
className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-[#D81B60]/10 hover:text-[#D81B60] shrink-0"
title="Edit Rate / Stock"
>
<Edit2 className="w-4 h-4" />
</button>
</div>
))}
{filteredProducts.length === 0 && (
<p className="text-sm text-slate-400 col-span-full text-center py-10">No designs match this filter.</p>
)}
</div>

{filteredProducts.length > ratesVisibleCount && (
<div className="flex justify-center gap-2 pt-2">
<button
onClick={() => setRatesVisibleCount(c => c + 60)}
className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700"
>
Show 60 more ({filteredProducts.length - ratesVisibleCount} left)
</button>
<button
onClick={() => setRatesVisibleCount(filteredProducts.length)}
className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-white"
>
Show All
</button>
</div>
)}
</div>
)}
</main>

{/* Bottom Navigation Bar */}
<nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 z-30">
<div className="max-w-md mx-auto flex justify-around py-2">
{role === 'owner' && (
<button onClick={() => setActiveTab('dashboard')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'dashboard' ? 'text-[#0097A7]' : 'text-slate-400'}`}>
<Layers className="w-5 h-5 mb-0.5" /> Dashboard
</button>
)}
{(role === 'owner' || role === 'production') && (
<button onClick={() => setActiveTab('production')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'production' ? 'text-[#0097A7]' : 'text-slate-400'}`}>
<Scissors className="w-5 h-5 mb-0.5" /> Production
</button>
)}
{(role === 'owner' || role === 'dispatch') && (
<button onClick={() => setActiveTab('dispatch')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'dispatch' ? 'text-[#0097A7]' : 'text-slate-400'}`}>
<Truck className="w-5 h-5 mb-0.5" /> Dispatch
</button>
)}
{role === 'owner' && (
<button onClick={() => setActiveTab('rates')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'rates' ? 'text-[#D81B60]' : 'text-slate-400'}`}>
<IndianRupee className="w-5 h-5 mb-0.5" /> Rate List
</button>
)}
</div>
</nav>

{/* MODAL: PARTIAL / SPLIT DISPATCH (SELECT READY ITEMS) */}
{partialOrder && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3">
<form
onSubmit={submitPartialDispatch}
className="bg-white w-full max-w-lg rounded-2xl shadow-xl flex flex-col max-h-[92vh] overflow-hidden"
>
{/* Header */}
<div className="p-4 border-b border-slate-200 flex items-start justify-between gap-2">
<div>
<h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
<Package className="w-5 h-5 text-[#0097A7]" /> Select Ready Items to Pack
</h3>
<p className="text-xs text-slate-500 mt-0.5">
<strong>{partialOrder.party_name}</strong>
{partialOrder.agent_name ? ` • Agent: ${partialOrder.agent_name}` : ''}
{' '}• {partialRows.length} designs ({partialSummary.totalOrderedPcs} pcs)
</p>
{partialLoadingStock && (
<p className="text-[11px] text-[#0097A7] mt-0.5 flex items-center gap-1">
<RefreshCw className="w-3 h-3 animate-spin" /> Refreshing latest Ready Stock...
</p>
)}
</div>
<button
type="button"
onClick={closePartialDispatchModal}
className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
>
<X className="w-4 h-4" />
</button>
</div>

{/* Filter & Quick Select Controls */}
<div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
<div className="flex flex-wrap gap-1.5">
<button
type="button"
onClick={autoPickReadyPartial}
className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:opacity-95"
>
Auto-Pick Ready ({partialSummary.readyCount})
</button>
<button
type="button"
onClick={selectAllPartial}
className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold"
>
Select All
</button>
<button
type="button"
onClick={clearPartialSelection}
className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 text-[11px] font-bold"
>
Clear
</button>
</div>

<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex gap-1">
<button
type="button"
onClick={() => setPartialFilter('ALL')}
className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${partialFilter === 'ALL' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
>
All ({partialRows.length})
</button>
<button
type="button"
onClick={() => setPartialFilter('READY')}
className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${partialFilter === 'READY' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-emerald-700'}`}
>
In Stock ({partialSummary.readyCount})
</button>
<button
type="button"
onClick={() => setPartialFilter('SELECTED')}
className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${partialFilter === 'SELECTED' ? 'bg-[#0097A7] text-white' : 'bg-white border border-slate-200 text-[#0097A7]'}`}
>
Selected ({partialSummary.selectedCount})
</button>
</div>
<input
value={partialSearch}
onChange={e => setPartialSearch(e.target.value)}
placeholder="Find D.NO..."
className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs bg-white w-32 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
</div>
</div>

{/* Scrollable Design List */}
<div className="flex-1 overflow-y-auto px-4 py-2 divide-y divide-slate-100">
{partialSummary.filteredRows.map(r => {
const stk = Number(partialStockMap[r.d_no] || 0);
const effPack = getEffectivePackQty(r);
const rem = r.orderedQty - effPack;
const stockClass = stk >= r.orderedQty
? 'bg-emerald-100 text-emerald-700'
: stk > 0
? 'bg-amber-100 text-amber-800'
: 'bg-red-100 text-red-700';

return (
<div
key={r.d_no}
className={`py-2.5 flex items-center justify-between gap-2 ${r.selected ? 'bg-[#0097A7]/5 -mx-2 px-2 rounded-xl' : ''}`}
>
<label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
<input
type="checkbox"
checked={r.selected}
onChange={() => togglePartialRow(r.d_no)}
className="w-4 h-4 accent-[#0097A7] shrink-0"
/>
<div className="min-w-0">
<p className="text-xs font-bold text-slate-900">D.NO {r.d_no}</p>
<div className="flex flex-wrap items-center gap-1.5 mt-0.5">
<span className="text-[11px] text-slate-500">Order: <strong>{r.orderedQty}</strong></span>
<span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${stockClass}`}>
Stk: {stk}
</span>
{r.selected && rem > 0 && (
<span className="text-[10px] font-semibold text-amber-700">Rem: {rem}</span>
)}
</div>
</div>
</label>

<div className="flex items-center gap-1.5 shrink-0">
<span className="text-[10px] text-slate-400">Pack</span>
<input
type="number"
min="0"
max={r.orderedQty}
value={r.selected ? r.packQty : ''}
placeholder={String(r.orderedQty)}
onFocus={() => { if (!r.selected) togglePartialRow(r.d_no); }}
onChange={e => updatePartialQty(r.d_no, e.target.value)}
className={`w-16 p-1.5 border rounded-lg text-xs text-right font-bold focus:outline-none focus:ring-2 focus:ring-[#0097A7] ${r.selected ? 'border-[#0097A7] bg-white text-slate-900' : 'border-slate-200 bg-slate-50 text-slate-400'}`}
/>
</div>
</div>
);
})}
{partialSummary.filteredRows.length === 0 && (
<p className="text-xs text-slate-400 text-center py-8">No designs match this filter.</p>
)}
</div>

{/* Footer Batch Details & Submit */}
<div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2.5">
<div className="grid grid-cols-3 gap-2">
<input
type="number"
min="0"
placeholder="Cartons"
value={partialCartons}
onChange={e => setPartialCartons(e.target.value)}
className="p-2 border border-slate-200 bg-white rounded-xl text-xs"
/>
<input
placeholder="LR / Transport"
value={partialLR}
onChange={e => setPartialLR(e.target.value)}
className="p-2 border border-slate-200 bg-white rounded-xl text-xs"
/>
<input
placeholder="Batch Note (Part 1)"
value={partialBatchNote}
onChange={e => setPartialBatchNote(e.target.value)}
className="p-2 border border-slate-200 bg-white rounded-xl text-xs"
/>
</div>

<div className="text-[11px] bg-white border border-slate-200 rounded-xl px-3 py-2 flex flex-wrap justify-between gap-1">
<span>
Packing: <strong className="text-[#0097A7]">{partialSummary.selectedCount} designs ({partialSummary.selectedPcs} pcs)</strong>
</span>
<span>
{partialSummary.isFullOrder ? (
<strong className="text-emerald-700">Full Order → Carton Packaging</strong>
) : (
<>Pending: <strong className="text-slate-700">{partialSummary.remainingDesignsCount} designs ({partialSummary.remainingPcs} pcs)</strong></>
)}
</span>
</div>

<div className="flex gap-2">
<button
type="button"
disabled={partialSubmitting}
onClick={closePartialDispatchModal}
className="px-4 py-2.5 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold disabled:opacity-50"
>
Cancel
</button>
<button
type="submit"
disabled={partialSubmitting || partialSummary.selectedCount === 0}
className="flex-1 py-2.5 rounded-xl bg-[#0097A7] text-white text-xs font-bold disabled:opacity-50"
>
{partialSubmitting
? 'Packing...'
: partialSummary.selectedCount === 0
? 'Select items to pack'
: partialSummary.isFullOrder
? `Pack Full Order (${partialSummary.selectedPcs} pcs)`
: `Pack Selected (${partialSummary.selectedCount} designs • ${partialSummary.selectedPcs} pcs)`}
</button>
</div>
</div>
</form>
</div>
)}

{/* MODAL: NEW LOT */}
{showNewLot && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={createLot} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<h3 className="font-bold text-base">New Production Lot</h3>
<input required placeholder="Lot No. (e.g. L-105)" value={lotForm.lot_no} onChange={e => setLotForm({ ...lotForm, lot_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required list="dno-datalist" placeholder="Type or pick D.NO" value={lotForm.d_no} onChange={e => setLotForm({ ...lotForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required type="number" min="1" placeholder="Piece Count (Qty)" value={lotForm.qty} onChange={e => setLotForm({ ...lotForm, qty: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Karigar / Master Name" value={lotForm.vendor} onChange={e => setLotForm({ ...lotForm, vendor: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Notes (optional)" value={lotForm.notes} onChange={e => setLotForm({ ...lotForm, notes: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewLot(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#0097A7] text-white text-sm font-semibold">Save Lot</button>
</div>
</form>
</div>
)}

{/* MODAL: NEW JUGARD */}
{showNewJugard && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={createJugard} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<h3 className="font-bold text-base">Add Jugard (Accessory)</h3>
<input required list="dno-datalist" placeholder="Type or pick D.NO" value={jugardForm.d_no} onChange={e => setJugardForm({ ...jugardForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Lot No. (optional)" value={jugardForm.lot_no} onChange={e => setJugardForm({ ...jugardForm, lot_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Item Name (e.g. Metal Button, Lace)" value={jugardForm.item_name} onChange={e => setJugardForm({ ...jugardForm, item_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Karigar Name" value={jugardForm.karigar} onChange={e => setJugardForm({ ...jugardForm, karigar: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2">
<input required type="number" min="1" placeholder="Qty" value={jugardForm.qty} onChange={e => setJugardForm({ ...jugardForm, qty: e.target.value })} className="flex-1 p-2.5 border rounded-xl text-sm" />
<input placeholder="Unit (pcs/mtr)" value={jugardForm.unit} onChange={e => setJugardForm({ ...jugardForm, unit: e.target.value })} className="w-24 p-2.5 border rounded-xl text-sm" />
</div>
{role === 'owner' && (
<input type="number" min="0" step="0.01" placeholder="Rate per unit ₹ (Owner only)" value={jugardForm.rate} onChange={e => setJugardForm({ ...jugardForm, rate: e.target.value })} className="w-full p-2.5 border border-[#D81B60]/40 rounded-xl text-sm" />
)}
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewJugard(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold">Save</button>
</div>
</form>
</div>
)}

{/* MODAL: NEW / DIRECT / EDIT ORDER */}
{showOrderModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<form onSubmit={saveOrderModal} className="bg-white w-full max-w-md rounded-2xl p-5 space-y-3 my-8 max-h-[90vh] overflow-y-auto">
<h3 className="font-bold text-base">
{showOrderModal === 'edit'
? 'Edit Party Order'
: showOrderModal === 'direct'
? 'Direct / WhatsApp Dispatch (-Stock)'
: 'New Party Order'}
</h3>
<input required placeholder="Party Name" value={orderForm.party_name} onChange={e => setOrderForm({ ...orderForm, party_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input list="agents-list" placeholder="Agent Name (optional)" value={orderForm.agent_name} onChange={e => setOrderForm({ ...orderForm, agent_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />

{showOrderModal === 'edit' && (
<div>
<label className="block text-[11px] font-bold text-slate-500 mb-1">Stage</label>
<select
value={orderForm.stage}
onChange={e => setOrderForm({ ...orderForm, stage: e.target.value })}
className="w-full p-2.5 border rounded-xl text-sm bg-white"
>
{DISPATCH_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
</select>
<p className="text-[10px] text-slate-400 mt-0.5">Switching between Party Order ↔ Carton Packaging+ adjusts stock automatically.</p>
</div>
)}

<div className="space-y-2 pt-1">
<div className="flex justify-between items-center">
<span className="text-xs font-bold text-slate-600">Designs in this Order</span>
<button
type="button"
onClick={() => setOrderForm({ ...orderForm, items: [...orderForm.items, { d_no: '', qty: '' }] })}
className="text-xs font-bold text-[#0097A7]"
>
+ Add Design
</button>
</div>
<div className="space-y-2 max-h-56 overflow-y-auto pr-1">
{orderForm.items.map((item, idx) => (
<div key={idx} className="flex gap-2 items-center">
<input
required
list="dno-datalist"
placeholder="D.NO"
value={item.d_no}
onChange={e => {
const next = [...orderForm.items];
next[idx] = { ...next[idx], d_no: e.target.value };
setOrderForm({ ...orderForm, items: next });
}}
className="flex-1 p-2 border rounded-xl text-xs"
/>
<input
required
type="number"
min="1"
placeholder="Qty"
value={item.qty}
onChange={e => {
const next = [...orderForm.items];
next[idx] = { ...next[idx], qty: e.target.value };
setOrderForm({ ...orderForm, items: next });
}}
className="w-20 p-2 border rounded-xl text-xs"
/>
{orderForm.items.length > 1 && (
<button
type="button"
onClick={() => setOrderForm({ ...orderForm, items: orderForm.items.filter((_, i) => i !== idx) })}
className="text-red-500 p-1"
>
<Trash2 className="w-4 h-4" />
</button>
)}
</div>
))}
</div>
{role === 'owner' && (
<label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer pt-1">
<input
type="checkbox"
checked={orderForm.autoCreateMissing}
onChange={e => setOrderForm({ ...orderForm, autoCreateMissing: e.target.checked })}
/>
Auto-add new/missing D.NOs to Rate List (₹0, 0 stock)
</label>
)}
</div>

<div className="flex gap-2">
<input type="number" min="0" placeholder="Cartons" value={orderForm.cartons} onChange={e => setOrderForm({ ...orderForm, cartons: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
<input placeholder="LR / Transport" value={orderForm.lr_number} onChange={e => setOrderForm({ ...orderForm, lr_number: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
</div>
<input placeholder="Location / Notes (optional)" value={orderForm.notes} onChange={e => setOrderForm({ ...orderForm, notes: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />

<div className="flex gap-2 pt-2">
<button type="button" disabled={saving} onClick={() => { setShowOrderModal(null); setEditingOrder(null); }} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" disabled={saving} className={`flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 ${showOrderModal === 'direct' ? 'bg-emerald-600' : 'bg-[#0097A7]'}`}>
{saving ? 'Saving...' : showOrderModal === 'edit' ? 'Update Order' : 'Save Order'}
</button>
</div>
</form>
</div>
)}

{/* MODAL: BULK ORDER UPLOAD (DISPATCH) */}
{showBulkOrderModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<div className="bg-white w-full max-w-lg rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
<div>
<h3 className="font-bold text-base flex items-center gap-2">
<FileSpreadsheet className="w-5 h-5 text-[#0097A7]" /> Bulk Upload Orders (Exhibition / Excel)
</h3>
<p className="text-xs text-slate-500 mt-1">
Columns: <code>Agent | Party | Location | Design No | Qty</code> (header optional). Orders group by <strong>Party + Agent</strong>.
</p>
</div>

<div className="grid sm:grid-cols-2 gap-2.5">
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Order Tag / Note (optional)</label>
<input
value={bulkOrderNote}
onChange={e => setBulkOrderNote(e.target.value)}
placeholder="e.g. Eco Park Meet Dec 2026"
className="w-full p-2 border rounded-xl text-xs"
/>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Starting Stage</label>
<select
value={bulkOrderStage}
onChange={e => setBulkOrderStage(e.target.value)}
className="w-full p-2 border rounded-xl text-xs bg-white"
>
{DISPATCH_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
</select>
{DISPATCH_STAGES.indexOf(bulkOrderStage) >= 1 && (
<p className="text-[10px] text-amber-700 mt-0.5">Will automatically deduct Ready Stock.</p>
)}
</div>
</div>

<div className="space-y-1.5">
<div className="flex flex-wrap justify-between items-center gap-2">
<span className="text-xs font-semibold text-slate-700">1. Paste rows from Excel (Ctrl+C → Ctrl+V)</span>
<label className="text-[11px] font-bold text-[#0097A7] cursor-pointer flex items-center gap-1 hover:underline">
<Upload className="w-3.5 h-3.5" /> Or load .CSV file
<input type="file" accept=".csv,.tsv,.txt" onChange={handleBulkOrderFile} className="hidden" />
</label>
</div>
<textarea
rows={6}
value={bulkOrderText}
onChange={e => {
setBulkOrderText(e.target.value);
setBulkOrderStatus('');
setBulkOrderError('');
}}
placeholder={"Agent\tParty\tLocation\tDesign No\tQty\nR.K JAIN\tSHYAMS SONS\tAHMD\t2383\t36"}
className="w-full p-2.5 border rounded-xl text-xs font-mono"
/>
</div>

{bulkOrderText.trim() && (
<div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
<span className="text-xs font-bold text-slate-800 block">
Preview: {parsedBulkOrders.orders.length} orders • {parsedBulkOrders.totalLines} rows • {parsedBulkOrders.totalPcs.toLocaleString('en-IN')} pcs
</span>

{parsedBulkOrders.missingDesigns.length > 0 && (
<div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-800 space-y-1.5">
<p className="font-semibold flex items-start gap-1.5">
<AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
<span>
{parsedBulkOrders.missingDesigns.length} design(s) not in Rate List yet:{' '}
{parsedBulkOrders.missingDesigns.slice(0, 8).join(', ')}
{parsedBulkOrders.missingDesigns.length > 8 ? '...' : ''}
</span>
</p>
{role === 'owner' ? (
<label className="flex items-center gap-2 cursor-pointer font-medium">
<input
type="checkbox"
checked={autoAddMissingDesigns}
onChange={e => setAutoAddMissingDesigns(e.target.checked)}
/>
Auto-add missing designs to Rate List (₹0 rate, 0 stock)
</label>
) : (
<p>Ask Owner to add those designs in Rate List first.</p>
)}
</div>
)}

{parsedBulkOrders.skippedRows.length > 0 && (
<p className="text-[11px] text-red-600">
Skipped {parsedBulkOrders.skippedRows.length} invalid row(s) (first at line {parsedBulkOrders.skippedRows[0].line}: {parsedBulkOrders.skippedRows[0].reason}).
</p>
)}

{parsedBulkOrders.orders.length > 0 && (
<div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
{parsedBulkOrders.orders.map(g => (
<div key={g.key} className="bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-[11px]">
<div className="flex justify-between font-bold text-slate-800 gap-2">
<span className="truncate">
{g.party_name} {g.agent_name ? `(${g.agent_name})` : ''}
{g.locations.length > 0 ? ` • ${g.locations.join(', ')}` : ''}
</span>
<span className="text-[#0097A7] shrink-0">{g.totalQty} pcs</span>
</div>
<p className="text-slate-500 mt-0.5 truncate">
{g.items.map(it => `${it.d_no} (${it.qty})`).join(', ')}
</p>
</div>
))}
</div>
)}
</div>
)}

{bulkOrderStatus && (
<p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2">
<CheckCircle2 className="w-4 h-4 shrink-0" /> {bulkOrderStatus}
</p>
)}
{bulkOrderError && (
<p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {bulkOrderError}
</p>
)}

<div className="flex gap-2 pt-1">
<button
type="button"
disabled={bulkOrderUploading}
onClick={() => { setShowBulkOrderModal(false); setBulkOrderStatus(''); setBulkOrderError(''); }}
className="flex-1 py-2.5 rounded-xl bg-slate-100 text-xs font-bold disabled:opacity-50"
>
Close
</button>
<button
type="button"
disabled={bulkOrderUploading || parsedBulkOrders.orders.length === 0}
onClick={handleBulkOrderImport}
className="flex-1 py-2.5 rounded-xl bg-[#0097A7] text-white text-xs font-bold disabled:opacity-50"
>
{bulkOrderUploading ? 'Uploading...' : `Import ${parsedBulkOrders.orders.length || ''} Orders`}
</button>
</div>
</div>
</div>
)}

{/* MODAL: ADD SINGLE PRODUCT */}
{showNewProduct && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={createProduct} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<h3 className="font-bold text-base">Add Design (Owner Only)</h3>
<input required placeholder="D.NO (e.g. 2655)" value={prodForm.d_no} onChange={e => setProdForm({ ...prodForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Product Name (optional)" value={prodForm.name} onChange={e => setProdForm({ ...prodForm, name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Size Set (e.g. 22-32, optional)" value={prodForm.size_set} onChange={e => setProdForm({ ...prodForm, size_set: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2">
<input type="number" min="0" step="0.01" placeholder="Rate ₹ (optional)" value={prodForm.rate} onChange={e => setProdForm({ ...prodForm, rate: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
<input type="number" min="0" placeholder="Ready Stock" value={prodForm.ready_stock} onChange={e => setProdForm({ ...prodForm, ready_stock: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
</div>
<div>
<label className="block text-xs text-slate-500 mb-1">Product Photo (optional)</label>
<input type="file" accept="image/*" onChange={e => setProdForm({ ...prodForm, photoFile: e.target.files[0] })} className="text-xs w-full" />
</div>
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewProduct(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold">Save Design</button>
</div>
</form>
</div>
)}

{/* MODAL: EDIT PRODUCT (QUICK RATE & STOCK UPDATE) */}
{editingProduct && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={saveEditedProduct} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<div className="flex justify-between items-center">
<h3 className="font-bold text-base">Edit D.NO {editingProduct.d_no}</h3>
<button type="button" onClick={() => deleteProduct(editingProduct)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg" title="Delete Design">
<Trash2 className="w-4 h-4" />
</button>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-500 mb-1">Product Name</label>
<input value={editProdForm.name} onChange={e => setEditProdForm({ ...editProdForm, name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
</div>
<div>
<label className="block text-[11px] font-bold text-slate-500 mb-1">Size Set</label>
<input placeholder="e.g. 22-32" value={editProdForm.size_set} onChange={e => setEditProdForm({ ...editProdForm, size_set: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
</div>
<div className="flex gap-2">
<div className="w-1/2">
<label className="block text-[11px] font-bold text-[#D81B60] mb-1">Rate ₹</label>
<input type="number" min="0" step="0.01" placeholder="Rate ₹" value={editProdForm.rate} onChange={e => setEditProdForm({ ...editProdForm, rate: e.target.value })} className="w-full p-2.5 border border-[#D81B60]/40 rounded-xl text-sm font-bold" />
</div>
<div className="w-1/2">
<label className="block text-[11px] font-bold text-emerald-700 mb-1">Ready Stock</label>
<input type="number" min="0" placeholder="Stock" value={editProdForm.ready_stock} onChange={e => setEditProdForm({ ...editProdForm, ready_stock: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm font-bold" />
</div>
</div>
<div>
<label className="block text-[11px] text-slate-500 mb-1">Replace / Add Photo (optional)</label>
<input type="file" accept="image/*" onChange={e => setEditProdForm({ ...editProdForm, photoFile: e.target.files[0] })} className="text-xs w-full" />
</div>
<div className="flex gap-2 pt-2">
<button type="button" disabled={saving} onClick={() => setEditingProduct(null)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold disabled:opacity-50">
{saving ? 'Saving...' : 'Update Design'}
</button>
</div>
</form>
</div>
)}

{/* MODAL: BULK UPLOAD (RATE LIST & PHOTOS) */}
{showBulkModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<div className="bg-white w-full max-w-lg rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
<h3 className="font-bold text-base">Bulk Upload (Rates, Designs & Photos)</h3>

<div className="space-y-2.5">
<div>
<p className="text-[11px] font-bold text-slate-600 mb-1.5">Choose your Excel column format:</p>
<div className="grid grid-cols-3 gap-1.5">
<button
type="button"
onClick={() => { setRateBulkMode('dno_rate'); setBulkStatus(''); setBulkError(''); }}
className={`p-2 rounded-xl text-[11px] font-bold border ${rateBulkMode === 'dno_rate' ? 'bg-[#D81B60] text-white border-[#D81B60]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
>
D.NO | Rate
</button>
<button
type="button"
onClick={() => { setRateBulkMode('dno_rate_stock'); setBulkStatus(''); setBulkError(''); }}
className={`p-2 rounded-xl text-[11px] font-bold border ${rateBulkMode === 'dno_rate_stock' ? 'bg-[#D81B60] text-white border-[#D81B60]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
>
D.NO | Rate | Stock
</button>
<button
type="button"
onClick={() => { setRateBulkMode('full'); setBulkStatus(''); setBulkError(''); }}
className={`p-2 rounded-xl text-[11px] font-bold border ${rateBulkMode === 'full' ? 'bg-[#D81B60] text-white border-[#D81B60]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
>
Full / D.NO only
</button>
</div>
<p className="text-[11px] text-slate-500 mt-1.5">
{rateBulkMode === 'dno_rate' && 'Updates ONLY rates (existing Name, Size & Stock stay untouched). Adds stub if D.NO is new.'}
{rateBulkMode === 'dno_rate_stock' && 'Updates Rate & Stock (leave a cell blank to keep its existing value).'}
{rateBulkMode === 'full' && 'Format: D.NO, Name, Size, Rate, Stock (works with just 1 column D.NO too; blank cells keep existing values).'}
</p>
</div>

<div className="flex justify-between items-center">
<span className="text-xs font-semibold text-slate-700">1. Paste from Excel (Ctrl+C → Ctrl+V)</span>
<label className="text-[11px] font-bold text-[#0097A7] cursor-pointer flex items-center gap-1 hover:underline">
<Upload className="w-3.5 h-3.5" /> Load .CSV
<input type="file" accept=".csv,.tsv,.txt" onChange={handleBulkRateFile} className="hidden" />
</label>
</div>

<textarea
rows={5}
value={bulkText}
onChange={e => { setBulkText(e.target.value); setBulkStatus(''); setBulkError(''); }}
placeholder={
rateBulkMode === 'dno_rate'
? "1241\t480\n1242\t520\n1940\t450"
: rateBulkMode === 'dno_rate_stock'
? "1241\t480\t120\n1242\t520\t80"
: "401, Denim Frock, 22-32, 480, 120\n2655"
}
className="w-full p-2.5 border rounded-xl text-xs font-mono"
/>

{bulkText.trim() && (
<div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] text-slate-700 space-y-1">
<p className="font-bold">
Preview: {parsedBulkRates.rows.length} designs • {parsedBulkRates.rateUpdateCount} rate(s) • {parsedBulkRates.stockUpdateCount} stock • {parsedBulkRates.newCount} new
</p>
{parsedBulkRates.skipped.length > 0 && (
<p className="text-red-600">
Skipped {parsedBulkRates.skipped.length} row(s) (first at line {parsedBulkRates.skipped[0].line}: {parsedBulkRates.skipped[0].reason}).
</p>
)}
</div>
)}

<button
onClick={handleBulkImport}
disabled={bulkUploading || parsedBulkRates.rows.length === 0}
className="w-full py-2.5 rounded-xl bg-[#0097A7] text-white text-xs font-bold disabled:opacity-50"
>
{bulkUploading ? 'Uploading...' : `Import ${parsedBulkRates.rows.length || ''} Rows`}
</button>
</div>

<div className="border-t pt-3">
<p className="text-xs text-slate-500 mb-1">2. Bulk Photos (File name = D.NO, jaise <code>1241.jpg</code>, <code>1242.png</code>)</p>
<input type="file" multiple accept="image/*" onChange={handleBulkPhotos} className="text-xs w-full" />
</div>

{bulkStatus && (
<p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2">
<CheckCircle2 className="w-4 h-4 shrink-0" /> {bulkStatus}
</p>
)}
{bulkError && (
<p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {bulkError}
</p>
)}

<button
onClick={() => { setShowBulkModal(false); setBulkStatus(''); setBulkError(''); }}
className="w-full py-2 rounded-xl bg-slate-100 text-xs font-bold"
>
Close
</button>
</div>
</div>
)}
</div>
);
}







-------------------/;)&@₹:)&""@)(:-:(&@/-------


return () => subscription.unsubscribe();
}, []);

async function fetchUserRole(userId) {
setLoading(true);
const { data, error } = await supabase.from('user_roles').select('role, display_name').eq('user_id', userId).single();
if (error) {
showToast('error', `Could not load user role: ${error.message}`);
}
if (data) {
setRole(data.role);
setDisplayName(data.display_name || data.role);
if (data.role === 'production') setActiveTab('production');
else if (data.role === 'dispatch') setActiveTab('dispatch');
else setActiveTab('dashboard');
await loadAllData(data.role);
}
setLoading(false);
}

async function loadAllData(currentRole = role) {
if (!currentRole) return;
setSyncing(true);
try {
const prodData = await fetchAllRows('products', '*', [{ column: 'd_no', ascending: true }]);
prodData.sort((a, b) => compareDNo(a.d_no, b.d_no));
setProducts(prodData);

if (currentRole === 'owner') {
const rateData = await fetchAllRows('product_rates', '*', [{ column: 'd_no', ascending: true }]);
const rMap = {};
rateData.forEach(r => { rMap[r.d_no] = Number(r.rate); });
setRates(rMap);
}

if (currentRole === 'owner' || currentRole === 'production') {
const lotData = await fetchAllRows('production_lots', '*', [
{ column: 'created_at', ascending: false },
{ column: 'id', ascending: false }
]);
setLots(lotData);

const jugData = await fetchAllRows('jugard_entries', '*', [
{ column: 'created_at', ascending: false },
{ column: 'id', ascending: false }
]);
setJugards(jugData);

if (currentRole === 'owner') {
const jrData = await fetchAllRows('jugard_rates', '*', [{ column: 'jugard_id', ascending: true }]);
const jrMap = {};
jrData.forEach(r => { jrMap[r.jugard_id] = Number(r.rate); });
setJugardRates(jrMap);
}
}

if (currentRole === 'owner' || currentRole === 'dispatch') {
const ordData = await fetchAllRows('party_orders', '*', [
{ column: 'created_at', ascending: false },
{ column: 'id', ascending: false }
]);
const itemData = await fetchAllRows('party_order_items', '*', [{ column: 'id', ascending: true }]);
const itemsByOrder = new Map();
itemData.forEach(it => {
if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
itemsByOrder.get(it.order_id).push(it);
});
setOrders(ordData.map(o => ({ ...o, party_order_items: itemsByOrder.get(o.id) || [] })));
}
} catch (err) {
showToast('error', `Data sync error: ${err?.message || 'Could not load data.'}`);
} finally {
setSyncing(false);
}
}

async function handleLogin(e) {
e.preventDefault();
setAuthError('');
const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
if (error) setAuthError(error.message);
}

async function handleLogout() {
await supabase.auth.signOut();
setSession(null);
setRole(null);
setToast(null);
}

// --- STOCK HELPER (reads fresh DB stock, updates safely) ---
async function applyStockDeltaMap(deltaMap) {
const entries = Object.entries(deltaMap).filter(([, delta]) => Number(delta) !== 0);
if (entries.length === 0) return [];

const dNos = entries.map(([dNo]) => dNo);
const stockMap = {};

for (let i = 0; i < dNos.length; i += 100) {
const chunk = dNos.slice(i, i + 100);
const { data: freshProds, error: fetchErr } = await supabase
.from('products')
.select('d_no, ready_stock')
.in('d_no', chunk);
if (fetchErr) throw fetchErr;
(freshProds || []).forEach(p => { stockMap[p.d_no] = Number(p.ready_stock || 0); });
}

const lowStockWarnings = [];
for (const [dNo, delta] of entries) {
if (!(dNo in stockMap)) continue;
const current = stockMap[dNo];
const rawNext = current + Number(delta);
const next = rawNext < 0 ? 0 : rawNext;
if (rawNext < 0) {
lowStockWarnings.push(`D.NO ${dNo} (had ${current}, needed ${Math.abs(delta)} — set to 0)`);
}
const { error: updErr } = await supabase
.from('products')
.update({ ready_stock: next })
.eq('d_no', dNo);
if (updErr) throw updErr;
}

return lowStockWarnings;
}

function resolveDNoCase(rawDNo) {
const trimmed = String(rawDNo || '').trim();
const match = products.find(p => String(p.d_no).trim().toLowerCase() === trimmed.toLowerCase());
return match ? match.d_no : trimmed;
}

// --- PRODUCTION ACTIONS ---
async function createLot(e) {
e.preventDefault();
if (!lotForm.lot_no.trim() || !lotForm.d_no.trim() || !lotForm.qty) return;
const resolvedDNo = resolveDNoCase(lotForm.d_no);
const exists = products.some(p => p.d_no === resolvedDNo);

if (!exists) {
if (role === 'owner') {
const { error: pErr } = await supabase
.from('products')
.upsert([{ d_no: resolvedDNo, name: `Design ${resolvedDNo}`, size_set: '', ready_stock: 0 }], { onConflict: 'd_no', ignoreDuplicates: true });
if (pErr) {
showToast('error', `Could not create D.NO ${resolvedDNo}: ${pErr.message}`);
return;
}
} else {
showToast('error', `D.NO ${resolvedDNo} is not in Rate List yet. Ask Owner to add it first.`);
return;
}
}

const { error } = await supabase.from('production_lots').insert([{
lot_no: lotForm.lot_no.trim(),
d_no: resolvedDNo,
qty: Number(lotForm.qty),
vendor: lotForm.vendor.trim(),
notes: lotForm.notes.trim(),
stage: 'Fabric Order'
}]);
if (!error) {
showToast('success', `Lot ${lotForm.lot_no.trim()} created for D.NO ${resolvedDNo}.`);
setLotForm({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' });
setShowNewLot(false);
await loadAllData();
} else showToast('error', error.message);
}

async function advanceLotStage(lot) {
const idx = PROD_STAGES.indexOf(lot.stage);
if (idx < 0 || idx >= PROD_STAGES.length - 1) return;
const nextStage = PROD_STAGES[idx + 1];

try {
const { error } = await supabase
.from('production_lots')
.update({ stage: nextStage, updated_at: new Date().toISOString() })
.eq('id', lot.id);
if (error) throw error;

if (nextStage === 'Ready Stock') {
await applyStockDeltaMap({ [lot.d_no]: Number(lot.qty) });
showToast('success', `Lot ${lot.lot_no} moved to Ready Stock (+${lot.qty} pcs added to D.NO ${lot.d_no}).`);
} else {
showToast('success', `Lot ${lot.lot_no} moved to ${nextStage}.`);
}
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not update lot stage.');
}
}

async function undoLotStage(lot) {
const idx = PROD_STAGES.indexOf(lot.stage);
if (idx <= 0) return;
const prevStage = PROD_STAGES[idx - 1];
let subtractStock = false;

if (lot.stage === 'Ready Stock') {
subtractStock = window.confirm(
`Lot ${lot.lot_no} (${lot.qty} pcs) is moving back from Ready Stock to ${prevStage}.\n\nClick OK to also subtract ${lot.qty} pcs from D.NO ${lot.d_no} Ready Stock, or Cancel to leave stock unchanged.`
);
}

try {
const { error } = await supabase
.from('production_lots')
.update({ stage: prevStage, updated_at: new Date().toISOString() })
.eq('id', lot.id);
if (error) throw error;

if (subtractStock) {
const warnings = await applyStockDeltaMap({ [lot.d_no]: -Number(lot.qty) });
if (warnings.length > 0) showToast('warning', `Moved back to ${prevStage}. Low stock adjusted: ${warnings[0]}`);
else showToast('success', `Lot ${lot.lot_no} moved back to ${prevStage} (-${lot.qty} pcs).`);
} else {
showToast('success', `Lot ${lot.lot_no} moved back to ${prevStage}.`);
}
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not move lot back.');
}
}

async function deleteLot(lot) {
if (!window.confirm(`Delete Lot ${lot.lot_no} (D.NO ${lot.d_no}, ${lot.qty} pcs)?`)) return;
let subtractStock = false;
if (lot.stage === 'Ready Stock') {
subtractStock = window.confirm(
`This lot was already added to Ready Stock.\nClick OK to subtract ${lot.qty} pcs from D.NO ${lot.d_no}, or Cancel to leave stock as is.`
);
}
try {
const { error } = await supabase.from('production_lots').delete().eq('id', lot.id);
if (error) throw error;
if (subtractStock) {
await applyStockDeltaMap({ [lot.d_no]: -Number(lot.qty) });
}
showToast('success', `Lot ${lot.lot_no} deleted.`);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not delete lot.');
}
}

async function createJugard(e) {
e.preventDefault();
const resolvedDNo = resolveDNoCase(jugardForm.d_no);
if (!products.some(p => p.d_no === resolvedDNo)) {
showToast('error', `D.NO ${resolvedDNo} is not in Rate List yet.`);
return;
}

const { data, error } = await supabase.from('jugard_entries').insert([{
d_no: resolvedDNo,
lot_no: jugardForm.lot_no.trim(),
item_name: jugardForm.item_name.trim(),
karigar: jugardForm.karigar.trim(),
qty: Number(jugardForm.qty),
unit: jugardForm.unit
}]).select().single();

if (!error && data) {
if (role === 'owner' && jugardForm.rate) {
const { error: rErr } = await supabase.from('jugard_rates').insert([{ jugard_id: data.id, rate: Number(jugardForm.rate) }]);
if (rErr) showToast('warning', `Jugard saved, but rate failed: ${rErr.message}`);
}
showToast('success', `Jugard entry "${jugardForm.item_name.trim()}" saved.`);
setJugardForm({ d_no: '', lot_no: '', item_name: '', karigar: '', qty: '', unit: 'pcs', rate: '' });
setShowNewJugard(false);
await loadAllData();
} else if (error) showToast('error', error.message);
}

async function deleteJugard(j) {
if (!window.confirm(`Delete jugard "${j.item_name}" (D.NO ${j.d_no})?`)) return;
try {
if (role === 'owner') {
await supabase.from('jugard_rates').delete().eq('jugard_id', j.id);
}
const { error } = await supabase.from('jugard_entries').delete().eq('id', j.id);
if (error) throw error;
showToast('success', `Jugard "${j.item_name}" deleted.`);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not delete jugard.');
}
}

// --- DISPATCH ACTIONS ---
function openNewOrderModal(type) {
setEditingOrder(null);
setOrderForm({
party_name: '',
agent_name: '',
stage: type === 'direct' ? 'Carton Packaging' : 'Party Order',
cartons: '',
lr_number: '',
notes: '',
autoCreateMissing: true,
items: [{ d_no: '', qty: '' }]
});
setShowOrderModal(type);
}

function openEditOrderModal(order) {
setEditingOrder(order);
const items = (order.party_order_items || []).map(i => ({ id: i.id, d_no: i.d_no, qty: String(i.qty) }));
setOrderForm({
party_name: order.party_name || '',
agent_name: order.agent_name || '',
stage: order.stage || 'Party Order',
cartons: order.cartons ? String(order.cartons) : '',
lr_number: order.lr_number || '',
notes: order.notes || '',
autoCreateMissing: true,
items: items.length > 0 ? items : [{ d_no: '', qty: '' }]
});
setShowOrderModal('edit');
}

async function ensureProductsExistForOrder(items, autoCreate) {
const existingLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p.d_no]));
const missing = [];
const resolved = items.map(it => {
const key = String(it.d_no).trim().toLowerCase();
if (existingLookup.has(key)) {
return { ...it, d_no: existingLookup.get(key) };
}
missing.push(String(it.d_no).trim());
return it;
});

const uniqueMissing = Array.from(new Set(missing));
if (uniqueMissing.length > 0) {
if (role !== 'owner') {
throw new Error(`Design(s) not in Rate List: ${uniqueMissing.join(', ')}. Ask Owner to add them first.`);
}
if (!autoCreate) {
throw new Error(`Missing design(s): ${uniqueMissing.join(', ')}. Tick "Auto-add missing designs" or add them in Rate List.`);
}
const stubProducts = uniqueMissing.map(d_no => ({
d_no,
name: `Design ${d_no}`,
size_set: '',
ready_stock: 0
}));
const { error: prodErr } = await supabase
.from('products')
.upsert(stubProducts, { onConflict: 'd_no', ignoreDuplicates: true });
if (prodErr) throw prodErr;
}
return resolved;
}

async function saveOrderModal(e) {
e.preventDefault();
if (saving) return;
const rawItems = orderForm.items.filter(i => String(i.d_no).trim() && Number(i.qty) > 0);
if (!orderForm.party_name.trim() || rawItems.length === 0) {
showToast('error', 'Enter Party Name and at least one valid D.NO + Qty.');
return;
}

setSaving(true);
try {
const resolvedRaw = await ensureProductsExistForOrder(rawItems, orderForm.autoCreateMissing);
const validItems = aggregateItems(resolvedRaw);

if (showOrderModal === 'edit' && editingOrder) {
const oldStageIdx = DISPATCH_STAGES.indexOf(editingOrder.stage);
const newStage = orderForm.stage;
const newStageIdx = DISPATCH_STAGES.indexOf(newStage);

const { error: updErr } = await supabase
.from('party_orders')
.update({
party_name: orderForm.party_name.trim(),
agent_name: orderForm.agent_name.trim(),
stage: newStage,
cartons: Number(orderForm.cartons || 0),
lr_number: orderForm.lr_number.trim(),
notes: orderForm.notes.trim(),
updated_at: new Date().toISOString()
})
.eq('id', editingOrder.id);
if (updErr) throw updErr;

// Safely reconcile party_order_items (update existing, insert new, delete removed)
const oldItems = editingOrder.party_order_items || [];
const oldByDNo = new Map();
const extraOldIdsToDelete = [];
oldItems.forEach(it => {
const key = String(it.d_no).trim().toLowerCase();
if (!oldByDNo.has(key)) oldByDNo.set(key, it);
else extraOldIdsToDelete.push(it.id);
});

const matchedOldIds = new Set();
for (const it of validItems) {
const key = String(it.d_no).trim().toLowerCase();
const existing = oldByDNo.get(key);
if (existing) {
matchedOldIds.add(existing.id);
if (Number(existing.qty) !== Number(it.qty)) {
const { error: uErr } = await supabase
.from('party_order_items')
.update({ qty: Number(it.qty) })
.eq('id', existing.id);
if (uErr) throw uErr;
}
} else {
const { error: iErr } = await supabase
.from('party_order_items')
.insert([{ order_id: editingOrder.id, d_no: it.d_no, qty: Number(it.qty) }]);
if (iErr) throw iErr;
}
}

const idsToDelete = [...extraOldIdsToDelete];
oldByDNo.forEach(it => {
if (!matchedOldIds.has(it.id)) idsToDelete.push(it.id);
});
if (idsToDelete.length > 0) {
const { error: dErr } = await supabase.from('party_order_items').delete().in('id', idsToDelete);
if (dErr) throw dErr;
}

// Compute net stock delta (stage >= 1 means deducted)
const deltaMap = {};
if (oldStageIdx >= 1) {
aggregateItems(oldItems).forEach(it => {
deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) + Number(it.qty);
});
}
if (newStageIdx >= 1) {
validItems.forEach(it => {
deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) - Number(it.qty);
});
}

const warnings = await applyStockDeltaMap(deltaMap);
setShowOrderModal(null);
setEditingOrder(null);
await loadAllData();

if (warnings.length > 0) {
showToast('warning', `Order updated! Low stock on: ${warnings.slice(0, 4).join(', ')}${warnings.length > 4 ? '...' : ''}`);
} else {
showToast('success', `Order "${orderForm.party_name.trim()}" updated.`);
}
} else {
const isDirect = showOrderModal === 'direct';
const targetStage = isDirect ? 'Carton Packaging' : 'Party Order';
const { data: orderData, error } = await supabase.from('party_orders').insert([{
order_type: isDirect ? 'direct' : 'order',
party_name: orderForm.party_name.trim(),
agent_name: orderForm.agent_name.trim(),
stage: targetStage,
cartons: Number(orderForm.cartons || 0),
lr_number: orderForm.lr_number.trim(),
notes: orderForm.notes.trim()
}]).select().single();
if (error) throw error;

const itemsToInsert = validItems.map(i => ({
order_id: orderData.id,
d_no: i.d_no,
qty: Number(i.qty)
}));
const { error: itemErr } = await supabase.from('party_order_items').insert(itemsToInsert);
if (itemErr) {
await supabase.from('party_orders').delete().eq('id', orderData.id);
throw itemErr;
}

let warnings = [];
if (isDirect) {
const deltaMap = {};
validItems.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) - Number(it.qty); });
warnings = await applyStockDeltaMap(deltaMap);
}

setShowOrderModal(null);
await loadAllData();

if (warnings.length > 0) {
showToast('warning', `Direct order saved! Low stock on: ${warnings.slice(0, 4).join(', ')}${warnings.length > 4 ? '...' : ''}`);
} else {
showToast('success', isDirect ? `Direct dispatch saved & stock deducted.` : `Order "${orderForm.party_name.trim()}" saved.`);
}
}
} catch (err) {
showToast('error', err?.message || 'Could not save order.');
} finally {
setSaving(false);
}
}

async function advanceOrderStage(order) {
const idx = DISPATCH_STAGES.indexOf(order.stage);
if (idx < 0 || idx >= DISPATCH_STAGES.length - 1) return;
const nextStage = DISPATCH_STAGES[idx + 1];
const items = aggregateItems(order.party_order_items || []);
const willDeduct = idx === 0 && nextStage === 'Carton Packaging';

try {
const { error } = await supabase
.from('party_orders')
.update({ stage: nextStage, updated_at: new Date().toISOString() })
.eq('id', order.id);
if (error) throw error;

let warnings = [];
if (willDeduct && items.length > 0) {
const deltaMap = {};
items.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) - Number(it.qty); });
warnings = await applyStockDeltaMap(deltaMap);
}

await loadAllData();

if (willDeduct) {
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);
if (warnings.length > 0) {
showToast(
'warning',
`${order.party_name} → Carton Packaging (${totalPcs} pcs). Low stock: ${warnings.slice(0, 3).join(', ')}${warnings.length > 3 ? ` +${warnings.length - 3} more` : ''}`
);
} else {
showToast('success', `${order.party_name} → Carton Packaging (stock deducted: ${totalPcs} pcs).`);
}
} else {
showToast('success', `${order.party_name} moved to ${nextStage}.`);
}
} catch (err) {
showToast('error', err?.message || 'Could not update order stage.');
}
}

async function moveOrderStageBack(order) {
const idx = DISPATCH_STAGES.indexOf(order.stage);
if (idx <= 0) return;
const prevStage = DISPATCH_STAGES[idx - 1];
const items = aggregateItems(order.party_order_items || []);
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);

let restoreStock = false;
if (idx === 1 && prevStage === 'Party Order' && items.length > 0) {
restoreStock = window.confirm(
`Move "${order.party_name}" back to Party Order?\n\nClick OK to restore ${totalPcs} pcs back into Ready Stock, or Cancel to keep current stock unchanged.`
);
}

try {
const { error } = await supabase
.from('party_orders')
.update({ stage: prevStage, updated_at: new Date().toISOString() })
.eq('id', order.id);
if (error) throw error;

if (restoreStock) {
const deltaMap = {};
items.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) + Number(it.qty); });
await applyStockDeltaMap(deltaMap);
showToast('success', `${order.party_name} moved back to Party Order (+${totalPcs} pcs restored).`);
} else {
showToast('success', `${order.party_name} moved back to ${prevStage}.`);
}
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not move order back.');
}
}

async function deleteOrder(order) {
const items = aggregateItems(order.party_order_items || []);
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);
if (!window.confirm(`Delete order "${order.party_name}" (${totalPcs} pcs)? This cannot be undone.`)) return;

const stageIdx = DISPATCH_STAGES.indexOf(order.stage);
let restoreStock = false;
if (stageIdx >= 1 && items.length > 0) {
restoreStock = window.confirm(
`This order was already in "${order.stage}" (stock deducted).\n\nClick OK to restore ${totalPcs} pcs back to Ready Stock, or Cancel to leave stock unchanged.`
);
}

try {
const { error: iErr } = await supabase.from('party_order_items').delete().eq('order_id', order.id);
if (iErr) throw iErr;
const { error: oErr } = await supabase.from('party_orders').delete().eq('id', order.id);
if (oErr) throw oErr;

if (restoreStock) {
const deltaMap = {};
items.forEach(it => { deltaMap[it.d_no] = (deltaMap[it.d_no] || 0) + Number(it.qty); });
await applyStockDeltaMap(deltaMap);
}
showToast('success', `Order "${order.party_name}" deleted${restoreStock ? ` (+${totalPcs} pcs restored)` : ''}.`);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not delete order.');
}
}

// --- DISPATCH: BULK ORDER PARSER & UPLOAD ---
const parsedBulkOrders = useMemo(() => {
const prodLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p.d_no]));
const groupsMap = new Map();
const missingDesignsMap = new Map();
const skippedRows = [];
let totalLines = 0;
let totalPcs = 0;

const rawLines = bulkOrderText.split(/\r?\n/);
rawLines.forEach((rawLine, index) => {
if (!rawLine.trim()) return;
const parts = splitDataLine(rawLine);

if (isOrderHeaderRow(parts)) return;

if (parts.length < 5) {
skippedRows.push({ line: index + 1, reason: 'Less than 5 columns (expected: Agent, Party, Location, Design No, Qty)' });
return;
}

const agent = (parts[0] || '').trim();
const party = (parts[1] || '').trim();
const rawLoc = (parts[2] || '').trim();
const location = isPlaceholderLocation(rawLoc) ? '' : rawLoc;
const rawDNo = (parts[3] || '').trim();
const qty = parseCleanNumber(parts[4], true);

if (!party || !rawDNo || qty === null || qty <= 0) {
skippedRows.push({ line: index + 1, reason: 'Missing Party, Design No, or valid Qty' });
return;
}

const dNoKey = rawDNo.toLowerCase();
const resolvedDNo = prodLookup.get(dNoKey) || rawDNo;
if (!prodLookup.has(dNoKey)) {
missingDesignsMap.set(dNoKey, rawDNo);
}

const groupKey = `${party.toLowerCase()}|||${agent.toLowerCase()}`;
if (!groupsMap.has(groupKey)) {
groupsMap.set(groupKey, {
key: groupKey,
party_name: party,
agent_name: agent,
locations: new Set(),
itemsMap: new Map(),
totalQty: 0
});
}

const group = groupsMap.get(groupKey);
if (location) group.locations.add(location);

const prevItem = group.itemsMap.get(dNoKey);
if (prevItem) prevItem.qty += qty;
else group.itemsMap.set(dNoKey, { d_no: resolvedDNo, qty });

group.totalQty += qty;
totalLines++;
totalPcs += qty;
});

const ordersList = Array.from(groupsMap.values()).map(g => ({
key: g.key,
party_name: g.party_name,
agent_name: g.agent_name,
locations: Array.from(g.locations),
items: Array.from(g.itemsMap.values()),
totalQty: g.totalQty
}));

return {
orders: ordersList,
missingDesigns: Array.from(missingDesignsMap.values()),
skippedRows,
totalLines,
totalPcs
};
}, [bulkOrderText, products]);

async function handleBulkOrderFile(e) {
const file = e.target.files?.[0];
if (!file) return;
try {
const text = await file.text();
setBulkOrderText(text);
setBulkOrderStatus('');
setBulkOrderError('');
} catch {
setBulkOrderError('Could not read file. Try copy-pasting directly from Excel.');
}
e.target.value = '';
}

async function handleBulkOrderImport() {
if (parsedBulkOrders.orders.length === 0 || bulkOrderUploading) return;
setBulkOrderUploading(true);
setBulkOrderError('');
setBulkOrderStatus('Preparing upload...');

try {
if (role === 'owner' && autoAddMissingDesigns && parsedBulkOrders.missingDesigns.length > 0) {
setBulkOrderStatus(`Adding ${parsedBulkOrders.missingDesigns.length} missing design(s) to Rate List...`);
const stubProducts = parsedBulkOrders.missingDesigns.map(d_no => ({
d_no,
name: `Design ${d_no}`,
size_set: '',
ready_stock: 0
}));
for (let i = 0; i < stubProducts.length; i += 200) {
const { error: prodErr } = await supabase
.from('products')
.upsert(stubProducts.slice(i, i + 200), { onConflict: 'd_no', ignoreDuplicates: true });
if (prodErr) {
setBulkOrderError(`Could not auto-add missing designs: ${prodErr.message}`);
return;
}
}
}

let importedOrders = 0;
let importedItems = 0;
let importedPcs = 0;
const failed = [];
const deductDelta = {};
const shouldDeduct = DISPATCH_STAGES.indexOf(bulkOrderStage) >= 1;
const tagNote = bulkOrderNote.trim();

for (let i = 0; i < parsedBulkOrders.orders.length; i++) {
const g = parsedBulkOrders.orders[i];
setBulkOrderStatus(`Uploading order ${i + 1} of ${parsedBulkOrders.orders.length}: ${g.party_name}...`);

const noteParts = [];
if (g.locations.length > 0) noteParts.push(`Location: ${g.locations.join(', ')}`);
if (tagNote) noteParts.push(tagNote);

const { data: orderData, error: ordErr } = await supabase
.from('party_orders')
.insert([{
order_type: 'order',
party_name: g.party_name,
agent_name: g.agent_name,
stage: bulkOrderStage,
cartons: 0,
lr_number: '',
notes: noteParts.join(' • ')
}])
.select()
.single();

if (ordErr || !orderData) {
failed.push(`${g.party_name}${g.agent_name ? ` (${g.agent_name})` : ''}: ${ordErr?.message || 'Insert failed'}`);
continue;
}

const itemsToInsert = g.items.map(it => ({
order_id: orderData.id,
d_no: it.d_no,
qty: it.qty
}));

const { error: itemErr } = await supabase.from('party_order_items').insert(itemsToInsert);
if (itemErr) {
await supabase.from('party_orders').delete().eq('id', orderData.id);
failed.push(`${g.party_name}${g.agent_name ? ` (${g.agent_name})` : ''}: ${itemErr.message}`);
continue;
}

if (shouldDeduct) {
g.items.forEach(it => {
deductDelta[it.d_no] = (deductDelta[it.d_no] || 0) - Number(it.qty);
});
}

importedOrders++;
importedItems += g.items.length;
importedPcs += g.totalQty;
}

let lowStockWarnings = [];
if (shouldDeduct && Object.keys(deductDelta).length > 0) {
setBulkOrderStatus('Updating Ready Stock...');
lowStockWarnings = await applyStockDeltaMap(deductDelta);
}

await loadAllData();

if (failed.length === 0) {
const warnSuffix = lowStockWarnings.length > 0 ? ` (${lowStockWarnings.length} designs hit low stock/0)` : '';
setBulkOrderStatus(`Done! ${importedOrders} party orders (${importedItems} design items, ${importedPcs} pcs) imported.${warnSuffix}`);
setBulkOrderText('');
} else {
setBulkOrderStatus(`Partial upload: ${importedOrders} of ${parsedBulkOrders.orders.length} party orders imported.`);
setBulkOrderError(`${failed.length} order(s) failed. First error: ${failed[0]}`);
}
} catch (err) {
setBulkOrderError(err?.message || 'Unexpected error while uploading orders.');
} finally {
setBulkOrderUploading(false);
}
}

// --- OWNER: PRODUCT ADD, EDIT, DELETE & BULK RATE UPLOAD ---
async function createProduct(e) {
e.preventDefault();
const dNo = prodForm.d_no.trim();
if (!dNo) return;

try {
let photoUrl = '';
if (prodForm.photoFile) {
const ext = prodForm.photoFile.name.split('.').pop();
const filePath = `${dNo}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, prodForm.photoFile, { upsert: true });
if (upErr) throw upErr;
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
photoUrl = pub.publicUrl;
}

const { error } = await supabase.from('products').upsert([{
d_no: dNo,
name: prodForm.name.trim() || `Design ${dNo}`,
size_set: prodForm.size_set.trim(),
ready_stock: Number(prodForm.ready_stock || 0),
...(photoUrl ? { photo_url: photoUrl } : {})
}], { onConflict: 'd_no' });
if (error) throw error;

if (prodForm.rate !== '') {
const rNum = Number(prodForm.rate);
if (Number.isFinite(rNum) && rNum >= 0) {
const { error: rErr } = await supabase.from('product_rates').upsert([{ d_no: dNo, rate: rNum }], { onConflict: 'd_no' });
if (rErr) throw rErr;
}
}

showToast('success', `Design D.NO ${dNo} saved.`);
setProdForm({ d_no: '', name: '', size_set: '', rate: '', ready_stock: '0', photoFile: null });
setShowNewProduct(false);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not save design.');
}
}

function openEditProduct(p) {
setEditingProduct(p);
setEditProdForm({
d_no: p.d_no,
name: p.name || '',
size_set: p.size_set || '',
rate: rates[p.d_no] !== undefined ? String(rates[p.d_no]) : '',
ready_stock: String(p.ready_stock ?? 0),
photoFile: null
});
}

async function saveEditedProduct(e) {
e.preventDefault();
if (!editingProduct || saving) return;
setSaving(true);

try {
let photoUrl = '';
if (editProdForm.photoFile) {
const ext = editProdForm.photoFile.name.split('.').pop();
const filePath = `${editingProduct.d_no}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, editProdForm.photoFile, { upsert: true });
if (upErr) throw upErr;
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
photoUrl = pub.publicUrl;
}

const updatePayload = {
name: editProdForm.name.trim() || `Design ${editingProduct.d_no}`,
size_set: editProdForm.size_set.trim(),
ready_stock: Number(editProdForm.ready_stock || 0),
...(photoUrl ? { photo_url: photoUrl } : {})
};
const { error } = await supabase.from('products').update(updatePayload).eq('d_no', editingProduct.d_no);
if (error) throw error;

if (editProdForm.rate !== '') {
const rNum = Number(editProdForm.rate);
if (!Number.isFinite(rNum) || rNum < 0) throw new Error('Rate must be 0 or higher.');
const { error: rErr } = await supabase
.from('product_rates')
.upsert([{ d_no: editingProduct.d_no, rate: rNum }], { onConflict: 'd_no' });
if (rErr) throw rErr;
}

showToast('success', `D.NO ${editingProduct.d_no} updated.`);
setEditingProduct(null);
await loadAllData();
} catch (err) {
showToast('error', err?.message || 'Could not update design.');
} finally {
setSaving(false);
}
}

async function deleteProduct(p) {
if (!window.confirm(`Delete D.NO ${p.d_no}? (If used in any order or lot, deletion will be blocked.)`)) return;
try {
await supabase.from('product_rates').delete().eq('d_no', p.d_no);
const { error } = await supabase.from('products').delete().eq('d_no', p.d_no);
if (error) throw error;
showToast('success', `D.NO ${p.d_no} deleted.`);
setEditingProduct(null);
await loadAllData();
} catch (err) {
showToast('error', `Could not delete D.NO ${p.d_no}: ${err?.message || 'It may be linked to existing orders or lots.'}`);
}
}

const parsedBulkRates = useMemo(() => {
const existingLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p]));
const rowsByKey = new Map();
const skipped = [];

bulkText.split(/\r?\n/).forEach((rawLine, index) => {
if (!rawLine.trim()) return;
const parts = splitDataLine(rawLine);
if (isRateHeaderRow(parts, rateBulkMode)) return;

const rawDNo = (parts[0] || '').trim();
if (!rawDNo) {
skipped.push({ line: index + 1, reason: 'Blank D.NO' });
return;
}

const key = rawDNo.toLowerCase();
const existing = existingLookup.get(key);
const d_no = existing ? existing.d_no : rawDNo;

if (rateBulkMode === 'dno_rate') {
if (parts.length < 2) {
skipped.push({ line: index + 1, reason: 'Expected 2 columns: D.NO, Rate' });
return;
}
const rate = parseCleanNumber(parts[1], true);
if (rate === null) {
skipped.push({ line: index + 1, reason: `Invalid rate "${parts[1]}"` });
return;
}
rowsByKey.set(key, { d_no, exists: !!existing, rate, name: null, size_set: null, ready_stock: null });
} else if (rateBulkMode === 'dno_rate_stock') {
if (parts.length < 2) {
skipped.push({ line: index + 1, reason: 'Expected D.NO, Rate, Stock' });
return;
}
const rate = parts[1] !== undefined && parts[1].trim() !== '' ? parseCleanNumber(parts[1], true) : null;
const ready_stock = parts[2] !== undefined && parts[2].trim() !== '' ? parseCleanNumber(parts[2], false) : null;
rowsByKey.set(key, { d_no, exists: !!existing, rate, name: null, size_set: null, ready_stock });
} else {
// full mode: works with 1 to 5 columns (D.NO, Name, Size, Rate, Stock)
const name = parts[1] !== undefined && parts[1].trim() !== '' ? parts[1].trim() : null;
const size_set = parts[2] !== undefined && parts[2].trim() !== '' ? parts[2].trim() : null;
const rate = parts[3] !== undefined && parts[3].trim() !== '' ? parseCleanNumber(parts[3], true) : null;
const ready_stock = parts[4] !== undefined && parts[4].trim() !== '' ? parseCleanNumber(parts[4], false) : null;
rowsByKey.set(key, { d_no, exists: !!existing, rate, name, size_set, ready_stock });
}
});

const rows = Array.from(rowsByKey.values());
const newCount = rows.filter(r => !r.exists).length;
const rateUpdateCount = rows.filter(r => r.rate !== null).length;
const stockUpdateCount = rows.filter(r => r.ready_stock !== null).length;
return { rows, skipped, newCount, rateUpdateCount, stockUpdateCount };
}, [bulkText, rateBulkMode, products]);

async function handleBulkRateFile(e) {
const file = e.target.files?.[0];
if (!file) return;
try {
const text = await file.text();
setBulkText(text);
setBulkStatus('');
setBulkError('');
} catch {
setBulkError('Could not read file. Try copy-pasting directly from Excel.');
}
e.target.value = '';
}

async function handleBulkImport() {
if (parsedBulkRates.rows.length === 0 || bulkUploading) return;
setBulkUploading(true);
setBulkError('');
setBulkStatus('Uploading...');

try {
const existingLookup = new Map(products.map(p => [String(p.d_no).trim().toLowerCase(), p]));
const newProducts = [];
const existingUpdates = [];
const rateRows = [];

parsedBulkRates.rows.forEach(r => {
const existing = existingLookup.get(r.d_no.toLowerCase());
if (!existing) {
newProducts.push({
d_no: r.d_no,
name: r.name || `Design ${r.d_no}`,
size_set: r.size_set || '',
ready_stock: r.ready_stock !== null ? r.ready_stock : 0
});
} else {
// Only touch fields that were explicitly provided (non-blank)
const hasProdChange = r.name !== null || r.size_set !== null || r.ready_stock !== null;
if (hasProdChange) {
existingUpdates.push({
d_no: existing.d_no,
name: r.name !== null ? r.name : existing.name,
size_set: r.size_set !== null ? r.size_set : (existing.size_set || ''),
ready_stock: r.ready_stock !== null ? r.ready_stock : Number(existing.ready_stock || 0)
});
}
}
if (r.rate !== null) {
rateRows.push({ d_no: r.d_no, rate: r.rate });
}
});

for (let i = 0; i < newProducts.length; i += 200) {
const { error } = await supabase
.from('products')
.upsert(newProducts.slice(i, i + 200), { onConflict: 'd_no', ignoreDuplicates: true });
if (error) throw new Error(`Adding new designs failed: ${error.message}`);
}

for (let i = 0; i < existingUpdates.length; i += 200) {
const { error } = await supabase
.from('products')
.upsert(existingUpdates.slice(i, i + 200), { onConflict: 'd_no' });
if (error) throw new Error(`Updating existing designs failed: ${error.message}`);
}

for (let i = 0; i < rateRows.length; i += 200) {
const { error } = await supabase
.from('product_rates')
.upsert(rateRows.slice(i, i + 200), { onConflict: 'd_no' });
if (error) throw new Error(`Saving rates failed: ${error.message}`);
}

await loadAllData();
setBulkStatus(
`Done! ${rateRows.length} rate(s) saved, ${newProducts.length} new design(s) added, ${existingUpdates.length} design(s) updated.`
);
setBulkText('');
} catch (err) {
setBulkError(err?.message || 'Unexpected error during Rate List import.');
setBulkStatus('');
} finally {
setBulkUploading(false);
}
}

async function handleBulkPhotos(e) {
const files = Array.from(e.target.files || []);
if (files.length === 0) return;
setBulkError('');
setBulkStatus(`Uploading ${files.length} photos...`);
let matched = 0;
const errors = [];

for (const file of files) {
const baseName = file.name.replace(/\.[^/.]+$/, '').trim();
const prod = products.find(p => p.d_no.toLowerCase() === baseName.toLowerCase());
if (!prod) continue;

const ext = file.name.split('.').pop();
const filePath = `${prod.d_no}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, file, { upsert: true });
if (upErr) {
errors.push(`${file.name}: ${upErr.message}`);
continue;
}
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
const { error: dbErr } = await supabase.from('products').update({ photo_url: pub.publicUrl }).eq('d_no', prod.d_no);
if (dbErr) errors.push(`${file.name}: ${dbErr.message}`);
else matched++;
}

setBulkStatus(`Matched & uploaded ${matched} of ${files.length} photos!`);
if (errors.length > 0) setBulkError(`${errors.length} photo(s) failed. First: ${errors[0]}`);
e.target.value = '';
await loadAllData();
}

// --- DERIVED DATA ---
const productByDNo = useMemo(() => {
const map = new Map();
products.forEach(p => map.set(p.d_no, p));
return map;
}, [products]);

const uniqueAgents = useMemo(() => {
const set = new Set(orders.map(o => o.agent_name).filter(Boolean));
return Array.from(set).sort();
}, [orders]);

const filteredOrders = useMemo(() => {
return orders.filter(o => {
if (agentFilter !== 'ALL' && o.agent_name !== agentFilter) return false;
if (stageFilter !== 'ALL' && o.stage !== stageFilter) return false;
return true;
});
}, [orders, agentFilter, stageFilter]);

const pendingRateCount = useMemo(() => {
return products.filter(p => !(rates[p.d_no] > 0)).length;
}, [products, rates]);

const filteredProducts = useMemo(() => {
const q = rateSearch.trim().toLowerCase();
return products.filter(p => {
const r = rates[p.d_no] || 0;
if (rateFilter === 'ZERO' && r > 0) return false;
if (rateFilter === 'SET' && !(r > 0)) return false;
if (q && !p.d_no.toLowerCase().includes(q) && !(p.name || '').toLowerCase().includes(q)) return false;
return true;
});
}, [products, rates, rateFilter, rateSearch]);

const shortageRows = useMemo(() => {
const pendingMap = new Map(); // key(d_no) -> { d_no, qty, ordersCount }
orders
.filter(o => o.stage === 'Party Order')
.forEach(o => {
const seenInOrder = new Set();
(o.party_order_items || []).forEach(it => {
const dNo = it.d_no;
const qty = Number(it.qty || 0);
if (!pendingMap.has(dNo)) pendingMap.set(dNo, { d_no: dNo, qty: 0, ordersCount: 0 });
pendingMap.get(dNo).qty += qty;
if (!seenInOrder.has(dNo)) {
seenInOrder.add(dNo);
pendingMap.get(dNo).ordersCount += 1;
}
});
});

const inProdMap = new Map();
if (role === 'owner') {
lots
.filter(l => l.stage !== 'Ready Stock')
.forEach(l => {
inProdMap.set(l.d_no, (inProdMap.get(l.d_no) || 0) + Number(l.qty || 0));
});
}

const rows = Array.from(pendingMap.values()).map(p => {
const prod = productByDNo.get(p.d_no);
const ready = Number(prod?.ready_stock || 0);
const inProd = inProdMap.get(p.d_no) || 0;
const shortVsReady = Math.max(0, p.qty - ready);
const netShort = Math.max(0, p.qty - ready - inProd);
return {
d_no: p.d_no,
name: prod?.name || `Design ${p.d_no}`,
pendingQty: p.qty,
ordersCount: p.ordersCount,
readyStock: ready,
inProdQty: inProd,
shortVsReady,
netShort
};
});

rows.sort((a, b) => (b.netShort - a.netShort) || (b.shortVsReady - a.shortVsReady) || compareDNo(a.d_no, b.d_no));
return rows;
}, [orders, lots, productByDNo, role]);

const filteredShortageRows = useMemo(() => {
const q = shortageSearch.trim().toLowerCase();
return shortageRows.filter(r => {
if (shortageOnly && (role === 'owner' ? r.netShort <= 0 : r.shortVsReady <= 0)) return false;
if (q && !r.d_no.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false;
return true;
});
}, [shortageRows, shortageOnly, shortageSearch, role]);

const shortageDesignsCount = useMemo(() => {
return shortageRows.filter(r => (role === 'owner' ? r.netShort > 0 : r.shortVsReady > 0)).length;
}, [shortageRows, role]);

const totalPendingOrderPcs = useMemo(() => {
return shortageRows.reduce((s, r) => s + r.pendingQty, 0);
}, [shortageRows]);

const searchResults = useMemo(() => {
const q = globalSearch.trim().toLowerCase();
if (!q) return null;
const matchedProducts = products.filter(p => p.d_no.toLowerCase().includes(q) || (p.name || '').toLowerCase().includes(q));
const matchedLots = lots.filter(l => l.d_no.toLowerCase().includes(q) || l.lot_no.toLowerCase().includes(q) || (l.vendor || '').toLowerCase().includes(q));
const matchedOrders = orders.filter(o =>
o.party_name.toLowerCase().includes(q) ||
(o.agent_name || '').toLowerCase().includes(q) ||
(o.notes || '').toLowerCase().includes(q) ||
(o.lr_number || '').toLowerCase().includes(q) ||
(o.party_order_items || []).some(i => i.d_no.toLowerCase().includes(q))
);
return {
products: matchedProducts.slice(0, 20),
productsTotal: matchedProducts.length,
lots: matchedLots.slice(0, 20),
lotsTotal: matchedLots.length,
orders: matchedOrders.slice(0, 20),
ordersTotal: matchedOrders.length
};
}, [globalSearch, products, lots, orders]);

function openLotFromShortage(row) {
setLotForm({
lot_no: '',
d_no: row.d_no,
qty: String(row.netShort > 0 ? row.netShort : row.shortVsReady),
vendor: '',
notes: 'Against pending orders'
});
setShowNewLot(true);
}

// --- REUSABLE SHORTAGE TABLE ---
function renderShortageView() {
return (
<div className="space-y-3">
<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap items-center gap-2">
<button
onClick={() => setShortageOnly(true)}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${shortageOnly ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}
>
Shortage Only ({shortageDesignsCount})
</button>
<button
onClick={() => setShortageOnly(false)}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${!shortageOnly ? 'bg-[#0097A7] text-white' : 'bg-slate-100 text-slate-600'}`}
>
All Pending Designs ({shortageRows.length})
</button>
</div>
<input
value={shortageSearch}
onChange={e => setShortageSearch(e.target.value)}
placeholder="Filter D.NO..."
className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs w-40 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
</div>

<p className="text-[11px] text-slate-500 px-1">
Calculated from orders in <strong>Party Order</strong> stage (orders already in Carton Packaging or later have already deducted stock).
</p>

<div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">D.NO</th>
<th className="p-3 font-bold text-right">Pending Orders</th>
<th className="p-3 font-bold text-right">Ready Stock</th>
{role === 'owner' && <th className="p-3 font-bold text-right">In Prod</th>}
<th className="p-3 font-bold text-right">{role === 'owner' ? 'Net Short' : 'Short vs Ready'}</th>
{role === 'owner' && <th className="p-3 font-bold text-right">Action</th>}
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{filteredShortageRows.map(r => (
<tr key={r.d_no} className="hover:bg-slate-50">
<td className="p-3">
<p className="font-bold text-slate-900">D.NO {r.d_no}</p>
<p className="text-[11px] text-slate-400">{r.ordersCount} order(s)</p>
</td>
<td className="p-3 text-right font-semibold text-slate-800">{r.pendingQty}</td>
<td className="p-3 text-right font-semibold text-emerald-700">{r.readyStock}</td>
{role === 'owner' && <td className="p-3 text-right font-semibold text-amber-700">{r.inProdQty}</td>}
<td className="p-3 text-right">
{(role === 'owner' ? r.netShort : r.shortVsReady) > 0 ? (
<span className="font-extrabold text-red-600">{role === 'owner' ? r.netShort : r.shortVsReady} pcs</span>
) : (
<span className="text-emerald-600 font-bold">OK</span>
)}
</td>
{role === 'owner' && (
<td className="p-3 text-right">
{r.netShort > 0 && (
<button
onClick={() => openLotFromShortage(r)}
className="px-2.5 py-1 rounded-lg bg-[#0097A7] text-white text-[11px] font-bold hover:opacity-90"
>
+ Lot
</button>
)}
</td>
)}
</tr>
))}
{filteredShortageRows.length === 0 && (
<tr>
<td colSpan={role === 'owner' ? 6 : 4} className="p-8 text-center text-slate-400">
{shortageOnly ? 'No shortages! Ready stock (and active lots) cover pending orders.' : 'No orders currently in Party Order stage.'}
</td>
</tr>
)}
</tbody>
</table>
</div>
</div>
);
}

// --- RENDER: LOADING / LOGIN ---
if (loading) {
return (
<div className="min-h-screen flex items-center justify-center bg-slate-50">
<div className="text-center">
<RefreshCw className="w-8 h-8 animate-spin text-[#0097A7] mx-auto mb-2" />
<p className="text-sm text-slate-600 font-medium">Loading myDeal Tracker...</p>
</div>
</div>
);
}

if (!session) {
return (
<div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0097A7]/10 via-white to-[#D81B60]/10 p-4">
<div className="bg-white w-full max-w-sm rounded-2xl shadow-xl border border-slate-100 p-6">
<div className="text-center mb-6">
{!logoError ? (
<img src="/logo.png" alt="myDeal" onError={() => setLogoError(true)} className="h-16 mx-auto object-contain mb-2" />
) : (
<h1 className="text-3xl font-extrabold tracking-tight">
<span className="text-[#0097A7]">my</span><span className="text-[#D81B60]">Deal</span>
</h1>
)}
<p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Rajaram Product • Office Tracker</p>
</div>

<form onSubmit={handleLogin} className="space-y-4">
<div>
<label className="block text-xs font-semibold text-slate-600 mb-1">Staff / Owner Email</label>
<input
type="email"
required
placeholder="owner@mydeal.in"
value={email}
onChange={e => setEmail(e.target.value)}
className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0097A7] text-sm"
/>
</div>
<div>
<label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
<input
type="password"
required
placeholder="••••••••"
value={password}
onChange={e => setPassword(e.target.value)}
className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0097A7] text-sm"
/>
</div>
{authError && (
<div className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {authError}
</div>
)}
<button
type="submit"
className="w-full py-3 rounded-xl bg-gradient-to-r from-[#0097A7] to-[#D81B60] text-white font-semibold text-sm shadow-md hover:opacity-95 transition"
>
Sign In
</button>
</form>
</div>
</div>
);
}

// --- MAIN APP METRICS ---
const totalReadyStock = products.reduce((sum, p) => sum + (p.ready_stock || 0), 0);
const totalStockValue = products.reduce((sum, p) => sum + (Math.max(0, p.ready_stock || 0) * (rates[p.d_no] || 0)), 0);
const activeLotsCount = lots.filter(l => l.stage !== 'Ready Stock').length;
const pendingOrdersCount = orders.filter(o => o.stage !== 'Out for Dispatch').length;

return (
<div className="min-h-screen bg-slate-50 pb-20">
{/* Shared D.NO Datalist for fast typing across modals */}
<datalist id="dno-datalist">
{products.map(p => (
<option key={p.d_no} value={p.d_no}>
{p.name ? `${p.name} (Stock: ${p.ready_stock})` : `Stock: ${p.ready_stock}`}
</option>
))}
</datalist>
<datalist id="agents-list">
{uniqueAgents.map(a => <option key={a} value={a} />)}
</datalist>

{/* Top Header */}
<header className="bg-white border-b border-slate-200 sticky top-0 z-30">
<div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
<div className="flex items-center gap-2.5">
{!logoError ? (
<img src="/logo.png" alt="myDeal" onError={() => setLogoError(true)} className="h-9 object-contain" />
) : (
<span className="text-xl font-extrabold">
<span className="text-[#0097A7]">my</span><span className="text-[#D81B60]">Deal</span>
</span>
)}
<span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 capitalize">
{displayName}
</span>
</div>
<div className="flex items-center gap-2">
<button onClick={() => loadAllData()} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" title="Refresh">
<RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-[#0097A7]' : ''}`} />
</button>
<button onClick={handleLogout} className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600" title="Logout">
<LogOut className="w-4 h-4" />
</button>
</div>
</div>

{/* Global Auto-Search */}
<div className="max-w-5xl mx-auto px-4 pb-3">
<div className="relative">
<Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
<input
type="text"
value={globalSearch}
onChange={e => setGlobalSearch(e.target.value)}
placeholder="Auto-Search D.NO, Party Name, Agent, Location, LR, or Lot No..."
className="w-full pl-10 pr-4 py-2 bg-slate-100 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
</div>
</div>
</header>

<main className="max-w-5xl mx-auto px-4 pt-4 space-y-4">
{/* Global Feedback Toast Banner */}
{toast && (
<div
className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-start justify-between gap-2 border ${
toast.type === 'error'
? 'bg-red-50 border-red-200 text-red-800'
: toast.type === 'warning'
? 'bg-amber-50 border-amber-200 text-amber-800'
: 'bg-emerald-50 border-emerald-200 text-emerald-800'
}`}
>
<span className="flex items-start gap-2">
{toast.type === 'error' ? (
<AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
) : toast.type === 'warning' ? (
<AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
) : (
<CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
)}
<span>{toast.text}</span>
</span>
<button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100 p-0.5">
<X className="w-4 h-4" />
</button>
</div>
)}

{/* Global Search Overlay Results */}
{searchResults && (
<div className="bg-white rounded-2xl shadow-md border border-[#0097A7]/30 p-4 space-y-4">
<div className="flex justify-between items-center">
<h3 className="text-sm font-bold text-[#0097A7]">Search Results for "{globalSearch}"</h3>
<button onClick={() => setGlobalSearch('')} className="text-xs text-slate-500 underline">Clear</button>
</div>

{searchResults.products.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">
Designs & Stock {searchResults.productsTotal > 20 ? `(showing 20 of ${searchResults.productsTotal})` : ''}
</p>
<div className="grid sm:grid-cols-2 gap-2">
{searchResults.products.map(p => (
<div key={p.d_no} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
{p.photo_url ? (
<img src={p.photo_url} alt={p.d_no} className="w-12 h-12 rounded-lg object-cover" />
) : (
<div className="w-12 h-12 rounded-lg bg-slate-200 flex items-center justify-center text-slate-400"><ImageIcon className="w-5 h-5" /></div>
)}
<div className="text-xs flex-1 min-w-0">
<p className="font-bold text-slate-800 truncate">D.NO {p.d_no} • {p.name}</p>
<p className="text-slate-500">Ready Stock: <strong className="text-emerald-600">{p.ready_stock} pcs</strong></p>
{role === 'owner' && (
<p className="text-[#D81B60] font-bold">Rate: ₹{rates[p.d_no] || 0}</p>
)}
</div>
{role === 'owner' && (
<button onClick={() => openEditProduct(p)} className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#D81B60]" title="Edit">
<Edit2 className="w-3.5 h-3.5" />
</button>
)}
</div>
))}
</div>
</div>
)}

{searchResults.lots.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">
Production Lots {searchResults.lotsTotal > 20 ? `(showing 20 of ${searchResults.lotsTotal})` : ''}
</p>
<div className="space-y-1.5">
{searchResults.lots.map(l => (
<div key={l.id} className="text-xs p-2.5 rounded-xl bg-amber-50/60 border border-amber-100 flex justify-between">
<span><strong>Lot {l.lot_no}</strong> (D.NO {l.d_no}) • {l.qty} pcs • {l.vendor || 'In-house'}</span>
<span className="font-bold text-amber-700">{l.stage}</span>
</div>
))}
</div>
</div>
)}

{searchResults.orders.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">
Party Orders / Dispatches {searchResults.ordersTotal > 20 ? `(showing 20 of ${searchResults.ordersTotal})` : ''}
</p>
<div className="space-y-1.5">
{searchResults.orders.map(o => (
<div key={o.id} className="text-xs p-2.5 rounded-xl bg-sky-50/60 border border-sky-100 flex justify-between items-center gap-2">
<div className="min-w-0">
<span><strong>{o.party_name}</strong> {o.agent_name ? `(Agent: ${o.agent_name})` : ''}</span>
{o.notes && <p className="text-[11px] text-slate-500 truncate">{o.notes}</p>}
</div>
<div className="flex items-center gap-2 shrink-0">
<span className="font-bold text-[#0097A7]">{o.stage}</span>
<button onClick={() => openEditOrderModal(o)} className="p-1 rounded-lg bg-white border border-slate-200 text-slate-600" title="Edit Order">
<Edit2 className="w-3.5 h-3.5" />
</button>
</div>
</div>
))}
</div>
</div>
)}
</div>
)}

{/* OWNER DASHBOARD */}
{activeTab === 'dashboard' && role === 'owner' && (
<div className="space-y-4">
<div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Ready Stock</p>
<p className="text-2xl font-extrabold text-emerald-600 mt-1">{totalReadyStock.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">pieces ready</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Stock Value</p>
<p className="text-2xl font-extrabold text-[#D81B60] mt-1">₹{totalStockValue.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">Owner only</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Pending Order Pcs</p>
<p className="text-2xl font-extrabold text-[#0097A7] mt-1">{totalPendingOrderPcs.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">in Party Order stage</p>
</div>
<button
onClick={() => { setActiveTab('production'); setProdSubTab('shortage'); }}
className="bg-white p-4 rounded-2xl border border-red-200 shadow-sm text-left hover:bg-red-50/40 transition"
>
<p className="text-xs text-red-600 font-semibold">Shortage Designs</p>
<p className="text-2xl font-extrabold text-red-600 mt-1">{shortageDesignsCount}</p>
<p className="text-[11px] text-slate-400">Tap to view shortage →</p>
</button>
<button
onClick={() => { setActiveTab('rates'); setRateFilter('ZERO'); }}
className="bg-white p-4 rounded-2xl border border-amber-200 shadow-sm text-left hover:bg-amber-50/40 transition"
>
<p className="text-xs text-amber-700 font-semibold">Rate Pending (₹0)</p>
<p className="text-2xl font-extrabold text-amber-600 mt-1">{pendingRateCount}</p>
<p className="text-[11px] text-slate-400">Tap to update rates →</p>
</button>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Active Lots / Orders</p>
<p className="text-2xl font-extrabold text-slate-800 mt-1">{activeLotsCount} / {pendingOrdersCount}</p>
<p className="text-[11px] text-slate-400">lots • pending dispatch</p>
</div>
</div>
</div>
)}

{/* PRODUCTION TAB */}
{activeTab === 'production' && (role === 'owner' || role === 'production') && (
<div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex bg-slate-200/70 p-1 rounded-xl flex-wrap">
<button
onClick={() => setProdSubTab('pipeline')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'pipeline' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'}`}
>
<Scissors className="w-3.5 h-3.5 inline mr-1" /> Pipeline
</button>
<button
onClick={() => setProdSubTab('jugard')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'jugard' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'}`}
>
<Wrench className="w-3.5 h-3.5 inline mr-1" /> Jugard
</button>
{role === 'owner' && (
<button
onClick={() => setProdSubTab('shortage')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'shortage' ? 'bg-white text-red-600 shadow-sm' : 'text-slate-600'}`}
>
<AlertTriangle className="w-3.5 h-3.5 inline mr-1" /> Shortage ({shortageDesignsCount})
</button>
)}
</div>

{prodSubTab === 'pipeline' && (
<button onClick={() => { setLotForm({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' }); setShowNewLot(true); }} className="px-3.5 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm">
<Plus className="w-4 h-4" /> New Production Lot
</button>
)}
{prodSubTab === 'jugard' && (
<button onClick={() => setShowNewJugard(true)} className="px-3.5 py-2 rounded-xl bg-[#D81B60] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm">
<Plus className="w-4 h-4" /> Add Jugard Entry
</button>
)}
</div>

{prodSubTab === 'pipeline' ? (
<div className="grid sm:grid-cols-2 gap-3">
{lots.map(lot => {
const stageIdx = PROD_STAGES.indexOf(lot.stage);
const isDone = lot.stage === 'Ready Stock';
return (
<div key={lot.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
<div className="flex justify-between items-start gap-2">
<div>
<span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">Lot {lot.lot_no}</span>
<h4 className="font-bold text-slate-900 mt-1">D.NO {lot.d_no} • {lot.qty} pcs</h4>
<p className="text-xs text-slate-500">Karigar/Vendor: {lot.vendor || 'In-house'}</p>
{lot.notes && <p className="text-[11px] text-slate-400 mt-0.5">{lot.notes}</p>}
</div>
<div className="flex flex-col items-end gap-1.5">
<span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
{lot.stage}
</span>
<button onClick={() => deleteLot(lot)} className="text-slate-400 hover:text-red-600 p-1" title="Delete Lot">
<Trash2 className="w-3.5 h-3.5" />
</button>
</div>
</div>
<div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
<div className="bg-[#0097A7] h-full transition-all" style={{ width: `${((stageIdx + 1) / PROD_STAGES.length) * 100}%` }} />
</div>
<div className="flex gap-2">
{stageIdx > 0 && (
<button
onClick={() => undoLotStage(lot)}
className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-200"
>
<ArrowLeft className="w-3.5 h-3.5" /> Back
</button>
)}
{!isDone && (
<button
onClick={() => advanceLotStage(lot)}
className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800"
>
Move to: {PROD_STAGES[stageIdx + 1]} <ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>
</div>
);
})}
{lots.length === 0 && <p className="text-sm text-slate-400 col-span-2 text-center py-10">No production lots yet.</p>}
</div>
) : prodSubTab === 'jugard' ? (
<div className="space-y-2.5">
{jugards.map(j => {
const r = jugardRates[j.id];
return (
<div key={j.id} className="bg-white p-3.5 rounded-2xl border border-slate-200 flex justify-between items-center gap-2">
<div>
<p className="font-bold text-sm text-slate-800">{j.item_name} <span className="text-xs font-normal text-slate-500">({j.qty} {j.unit})</span></p>
<p className="text-xs text-slate-500">D.NO {j.d_no} {j.lot_no ? `• Lot ${j.lot_no}` : ''} • Karigar: <strong>{j.karigar}</strong></p>
</div>
<div className="flex items-center gap-3">
{role === 'owner' && r !== undefined && (
<div className="text-right">
<p className="text-xs font-bold text-[#D81B60]">₹{r}/{j.unit}</p>
<p className="text-[11px] text-slate-500">Total: ₹{(r * j.qty).toLocaleString('en-IN')}</p>
</div>
)}
<button onClick={() => deleteJugard(j)} className="text-slate-400 hover:text-red-600 p-1" title="Delete Jugard">
<Trash2 className="w-4 h-4" />
</button>
</div>
</div>
);
})}
{jugards.length === 0 && <p className="text-sm text-slate-400 text-center py-10">No jugard entries yet.</p>}
</div>
) : (
renderShortageView()
)}
</div>
)}

{/* DISPATCH TAB */}
{activeTab === 'dispatch' && (role === 'owner' || role === 'dispatch') && (
<div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex flex-wrap items-center gap-2">
<Users className="w-4 h-4 text-slate-400" />
<select
value={agentFilter}
onChange={e => { setAgentFilter(e.target.value); setOrdersVisibleCount(30); }}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none"
>
<option value="ALL">All Agents</option>
{uniqueAgents.map(a => <option key={a} value={a}>{a}</option>)}
</select>
<select
value={stageFilter}
onChange={e => { setStageFilter(e.target.value); setOrdersVisibleCount(30); }}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none"
>
<option value="ALL">All Stages ({orders.length})</option>
{DISPATCH_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
</select>
<button
onClick={() => setShowDispatchShortage(v => !v)}
className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 border ${showDispatchShortage ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-600 border-red-200'}`}
>
<AlertTriangle className="w-3.5 h-3.5" /> Shortage ({shortageDesignsCount})
</button>
</div>
<div className="flex flex-wrap gap-2">
<button
onClick={() => {
setBulkOrderStatus('');
setBulkOrderError('');
setShowBulkOrderModal(true);
}}
className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
>
<FileSpreadsheet className="w-4 h-4" /> Bulk Upload Orders
</button>
<button onClick={() => openNewOrderModal('order')} className="px-3 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center gap-1">
<Plus className="w-4 h-4" /> New Party Order
</button>
<button onClick={() => openNewOrderModal('direct')} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
<Zap className="w-4 h-4" /> Direct / WhatsApp
</button>
</div>
</div>

{showDispatchShortage && renderShortageView()}

<div className="flex items-center justify-between text-xs text-slate-500 px-1">
<span>Showing {Math.min(ordersVisibleCount, filteredOrders.length)} of {filteredOrders.length} orders</span>
<span>
Filtered Pcs:{' '}
<strong className="text-slate-800">
{filteredOrders
.reduce((sum, o) => sum + (o.party_order_items || []).reduce((s, i) => s + Number(i.qty), 0), 0)
.toLocaleString('en-IN')}
</strong>
</span>
</div>

<div className="grid sm:grid-cols-2 gap-3">
{filteredOrders.slice(0, ordersVisibleCount).map(order => {
const stageIdx = DISPATCH_STAGES.indexOf(order.stage);
const isDone = order.stage === 'Out for Dispatch';
const items = order.party_order_items || [];
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);
const totalVal = items.reduce((s, i) => s + (Number(i.qty) * (rates[i.d_no] || 0)), 0);
const isExpanded = !!expandedOrders[order.id];
const visibleItems = isExpanded || items.length <= 6 ? items : items.slice(0, 6);

const shortItemsCount = stageIdx === 0
? aggregateItems(items).filter(it => Number(productByDNo.get(it.d_no)?.ready_stock || 0) < Number(it.qty)).length
: 0;

return (
<div key={order.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
<div className="flex justify-between items-start gap-2">
<div className="min-w-0">
<div className="flex flex-wrap items-center gap-1.5">
{order.order_type === 'direct' && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Direct</span>
)}
{order.agent_name && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">Agent: {order.agent_name}</span>
)}
{stageIdx === 0 && shortItemsCount > 0 && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
Short: {shortItemsCount}
</span>
)}
</div>
<h4 className="font-bold text-slate-900 mt-1 break-words">{order.party_name}</h4>
<p className="text-xs text-slate-500">
Total: {totalPcs} pcs ({items.length} designs){order.cartons ? ` • ${order.cartons} Cartons` : ''}
</p>
{order.notes && (
<p className="text-[11px] text-slate-600 mt-0.5">{order.notes}</p>
)}
{order.lr_number && (
<p className="text-[11px] text-slate-500">LR / Transport: {order.lr_number}</p>
)}
</div>
<div className="flex flex-col items-end gap-1.5 shrink-0">
<span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-800'}`}>
{order.stage}
</span>
<div className="flex gap-1">
<button
onClick={() => openEditOrderModal(order)}
className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
title="Edit Order"
>
<Edit2 className="w-3.5 h-3.5" />
</button>
<button
onClick={() => deleteOrder(order)}
className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-red-50 hover:text-red-600"
title="Delete Order"
>
<Trash2 className="w-3.5 h-3.5" />
</button>
</div>
</div>
</div>

<div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
{visibleItems.map(it => {
const ready = Number(productByDNo.get(it.d_no)?.ready_stock || 0);
const isShort = stageIdx === 0 && ready < Number(it.qty);
return (
<div key={it.id} className="flex justify-between text-xs gap-2">
<span className={`font-semibold ${isShort ? 'text-red-600' : 'text-slate-700'}`}>
D.NO {it.d_no} {isShort ? <span className="text-[10px] font-normal">(stk: {ready})</span> : ''}
</span>
<span className="text-slate-600 shrink-0">
{it.qty} pcs {role === 'owner' && rates[it.d_no] ? `• ₹${(it.qty * rates[it.d_no]).toLocaleString('en-IN')}` : ''}
</span>
</div>
);
})}
{items.length > 6 && (
<button
onClick={() => setExpandedOrders(prev => ({ ...prev, [order.id]: !isExpanded }))}
className="text-[11px] font-bold text-[#0097A7] flex items-center gap-0.5 pt-1"
>
{isExpanded ? <><ChevronUp className="w-3.5 h-3.5" /> Show less</> : <><ChevronDown className="w-3.5 h-3.5" /> Show all {items.length} designs</>}
</button>
)}
{role === 'owner' && totalVal > 0 && (
<div className="border-t border-slate-200 pt-1 mt-1 flex justify-between text-xs font-bold text-[#D81B60]">
<span>Order Value</span>
<span>₹{totalVal.toLocaleString('en-IN')}</span>
</div>
)}
</div>

<div className="flex gap-2">
{stageIdx > 0 && (
<button
onClick={() => moveOrderStageBack(order)}
className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-200"
>
<ArrowLeft className="w-3.5 h-3.5" /> Back
</button>
)}
{!isDone && (
<button
onClick={() => advanceOrderStage(order)}
className={`flex-1 py-2 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 ${stageIdx === 0 ? 'bg-[#0097A7] hover:opacity-95' : 'bg-slate-900 hover:bg-slate-800'}`}
>
{stageIdx === 0 ? 'Carton Packaging (-Stock)' : `Move to: ${DISPATCH_STAGES[stageIdx + 1]}`} <ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>
</div>
);
})}
{filteredOrders.length === 0 && <p className="text-sm text-slate-400 col-span-2 text-center py-10">No orders match your filter.</p>}
</div>

{filteredOrders.length > ordersVisibleCount && (
<div className="flex justify-center gap-2 pt-2">
<button
onClick={() => setOrdersVisibleCount(c => c + 30)}
className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700"
>
Show 30 more ({filteredOrders.length - ordersVisibleCount} left)
</button>
<button
onClick={() => setOrdersVisibleCount(filteredOrders.length)}
className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-white"
>
Show All
</button>
</div>
)}
</div>
)}

{/* RATE LIST & BULK UPLOAD (OWNER ONLY) */}
{activeTab === 'rates' && role === 'owner' && (
<div className="space-y-4">
<div className="flex flex-wrap justify-between items-center gap-2">
<h2 className="font-bold text-slate-800">Product Master & Rate List ({products.length})</h2>
<div className="flex gap-2">
<button
onClick={() => { setBulkStatus(''); setBulkError(''); setShowBulkModal(true); }}
className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
>
<FileSpreadsheet className="w-4 h-4" /> Bulk Upload
</button>
<button onClick={() => setShowNewProduct(true)} className="px-3 py-2 rounded-xl bg-[#D81B60] text-white text-xs font-bold flex items-center gap-1.5">
<Plus className="w-4 h-4" /> Add Design
</button>
</div>
</div>

<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap gap-1.5">
<button
onClick={() => { setRateFilter('ALL'); setRatesVisibleCount(60); }}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${rateFilter === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
>
All ({products.length})
</button>
<button
onClick={() => { setRateFilter('ZERO'); setRatesVisibleCount(60); }}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${rateFilter === 'ZERO' ? 'bg-amber-500 text-white' : 'bg-amber-50 text-amber-800'}`}
>
Rate Pending ₹0 ({pendingRateCount})
</button>
<button
onClick={() => { setRateFilter('SET'); setRatesVisibleCount(60); }}
className={`px-3 py-1.5 rounded-xl text-xs font-bold ${rateFilter === 'SET' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700'}`}
>
Rate Set ({products.length - pendingRateCount})
</button>
</div>
<input
value={rateSearch}
onChange={e => { setRateSearch(e.target.value); setRatesVisibleCount(60); }}
placeholder="Search D.NO or Name..."
className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs w-44 focus:outline-none focus:ring-2 focus:ring-[#D81B60]"
/>
</div>

<div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
{filteredProducts.slice(0, ratesVisibleCount).map(p => (
<div key={p.d_no} className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center gap-3 shadow-sm">
{p.photo_url ? (
<img src={p.photo_url} alt={p.d_no} className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-100" />
) : (
<div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 shrink-0"><ImageIcon className="w-6 h-6" /></div>
)}
<div className="min-w-0 flex-1">
<p className="font-bold text-sm text-slate-900 truncate">D.NO {p.d_no}</p>
<p className="text-xs text-slate-600 truncate">{p.name}</p>
<p className="text-[11px] text-slate-400">Size: {p.size_set || '-'} • Stock: <strong className="text-emerald-600">{p.ready_stock}</strong></p>
<p className={`text-sm font-extrabold mt-0.5 ${(rates[p.d_no] || 0) > 0 ? 'text-[#D81B60]' : 'text-amber-600'}`}>
₹{rates[p.d_no] || 0}
</p>
</div>
<button
onClick={() => openEditProduct(p)}
className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-[#D81B60]/10 hover:text-[#D81B60] shrink-0"
title="Edit Rate / Stock"
>
<Edit2 className="w-4 h-4" />
</button>
</div>
))}
{filteredProducts.length === 0 && (
<p className="text-sm text-slate-400 col-span-full text-center py-10">No designs match this filter.</p>
)}
</div>

{filteredProducts.length > ratesVisibleCount && (
<div className="flex justify-center gap-2 pt-2">
<button
onClick={() => setRatesVisibleCount(c => c + 60)}
className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700"
>
Show 60 more ({filteredProducts.length - ratesVisibleCount} left)
</button>
<button
onClick={() => setRatesVisibleCount(filteredProducts.length)}
className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-white"
>
Show All
</button>
</div>
)}
</div>
)}
</main>

{/* Bottom Navigation Bar */}
<nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 z-30">
<div className="max-w-md mx-auto flex justify-around py-2">
{role === 'owner' && (
<button onClick={() => setActiveTab('dashboard')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'dashboard' ? 'text-[#0097A7]' : 'text-slate-400'}`}>
<Layers className="w-5 h-5 mb-0.5" /> Dashboard
</button>
)}
{(role === 'owner' || role === 'production') && (
<button onClick={() => setActiveTab('production')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'production' ? 'text-[#0097A7]' : 'text-slate-400'}`}>
<Scissors className="w-5 h-5 mb-0.5" /> Production
</button>
)}
{(role === 'owner' || role === 'dispatch') && (
<button onClick={() => setActiveTab('dispatch')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'dispatch' ? 'text-[#0097A7]' : 'text-slate-400'}`}>
<Truck className="w-5 h-5 mb-0.5" /> Dispatch
</button>
)}
{role === 'owner' && (
<button onClick={() => setActiveTab('rates')} className={`flex flex-col items-center text-[11px] font-semibold ${activeTab === 'rates' ? 'text-[#D81B60]' : 'text-slate-400'}`}>
<IndianRupee className="w-5 h-5 mb-0.5" /> Rate List
</button>
)}
</div>
</nav>

{/* MODAL: NEW LOT */}
{showNewLot && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={createLot} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<h3 className="font-bold text-base">New Production Lot</h3>
<input required placeholder="Lot No. (e.g. L-105)" value={lotForm.lot_no} onChange={e => setLotForm({ ...lotForm, lot_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required list="dno-datalist" placeholder="Type or pick D.NO" value={lotForm.d_no} onChange={e => setLotForm({ ...lotForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required type="number" min="1" placeholder="Piece Count (Qty)" value={lotForm.qty} onChange={e => setLotForm({ ...lotForm, qty: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Karigar / Master Name" value={lotForm.vendor} onChange={e => setLotForm({ ...lotForm, vendor: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Notes (optional)" value={lotForm.notes} onChange={e => setLotForm({ ...lotForm, notes: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewLot(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#0097A7] text-white text-sm font-semibold">Save Lot</button>
</div>
</form>
</div>
)}

{/* MODAL: NEW JUGARD */}
{showNewJugard && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={createJugard} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<h3 className="font-bold text-base">Add Jugard (Accessory)</h3>
<input required list="dno-datalist" placeholder="Type or pick D.NO" value={jugardForm.d_no} onChange={e => setJugardForm({ ...jugardForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Lot No. (optional)" value={jugardForm.lot_no} onChange={e => setJugardForm({ ...jugardForm, lot_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Item Name (e.g. Metal Button, Lace)" value={jugardForm.item_name} onChange={e => setJugardForm({ ...jugardForm, item_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Karigar Name" value={jugardForm.karigar} onChange={e => setJugardForm({ ...jugardForm, karigar: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2">
<input required type="number" min="1" placeholder="Qty" value={jugardForm.qty} onChange={e => setJugardForm({ ...jugardForm, qty: e.target.value })} className="flex-1 p-2.5 border rounded-xl text-sm" />
<input placeholder="Unit (pcs/mtr)" value={jugardForm.unit} onChange={e => setJugardForm({ ...jugardForm, unit: e.target.value })} className="w-24 p-2.5 border rounded-xl text-sm" />
</div>
{role === 'owner' && (
<input type="number" min="0" step="0.01" placeholder="Rate per unit ₹ (Owner only)" value={jugardForm.rate} onChange={e => setJugardForm({ ...jugardForm, rate: e.target.value })} className="w-full p-2.5 border border-[#D81B60]/40 rounded-xl text-sm" />
)}
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewJugard(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold">Save</button>
</div>
</form>
</div>
)}

{/* MODAL: NEW / DIRECT / EDIT ORDER */}
{showOrderModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<form onSubmit={saveOrderModal} className="bg-white w-full max-w-md rounded-2xl p-5 space-y-3 my-8 max-h-[90vh] overflow-y-auto">
<h3 className="font-bold text-base">
{showOrderModal === 'edit'
? 'Edit Party Order'
: showOrderModal === 'direct'
? 'Direct / WhatsApp Dispatch (-Stock)'
: 'New Party Order'}
</h3>
<input required placeholder="Party Name" value={orderForm.party_name} onChange={e => setOrderForm({ ...orderForm, party_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input list="agents-list" placeholder="Agent Name (optional)" value={orderForm.agent_name} onChange={e => setOrderForm({ ...orderForm, agent_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />

{showOrderModal === 'edit' && (
<div>
<label className="block text-[11px] font-bold text-slate-500 mb-1">Stage</label>
<select
value={orderForm.stage}
onChange={e => setOrderForm({ ...orderForm, stage: e.target.value })}
className="w-full p-2.5 border rounded-xl text-sm bg-white"
>
{DISPATCH_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
</select>
<p className="text-[10px] text-slate-400 mt-0.5">Switching between Party Order ↔ Carton Packaging+ adjusts stock automatically.</p>
</div>
)}

<div className="space-y-2 pt-1">
<div className="flex justify-between items-center">
<span className="text-xs font-bold text-slate-600">Designs in this Order</span>
<button
type="button"
onClick={() => setOrderForm({ ...orderForm, items: [...orderForm.items, { d_no: '', qty: '' }] })}
className="text-xs font-bold text-[#0097A7]"
>
+ Add Design
</button>
</div>
<div className="space-y-2 max-h-56 overflow-y-auto pr-1">
{orderForm.items.map((item, idx) => (
<div key={idx} className="flex gap-2 items-center">
<input
required
list="dno-datalist"
placeholder="D.NO"
value={item.d_no}
onChange={e => {
const next = [...orderForm.items];
next[idx] = { ...next[idx], d_no: e.target.value };
setOrderForm({ ...orderForm, items: next });
}}
className="flex-1 p-2 border rounded-xl text-xs"
/>
<input
required
type="number"
min="1"
placeholder="Qty"
value={item.qty}
onChange={e => {
const next = [...orderForm.items];
next[idx] = { ...next[idx], qty: e.target.value };
setOrderForm({ ...orderForm, items: next });
}}
className="w-20 p-2 border rounded-xl text-xs"
/>
{orderForm.items.length > 1 && (
<button
type="button"
onClick={() => setOrderForm({ ...orderForm, items: orderForm.items.filter((_, i) => i !== idx) })}
className="text-red-500 p-1"
>
<Trash2 className="w-4 h-4" />
</button>
)}
</div>
))}
</div>
{role === 'owner' && (
<label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer pt-1">
<input
type="checkbox"
checked={orderForm.autoCreateMissing}
onChange={e => setOrderForm({ ...orderForm, autoCreateMissing: e.target.checked })}
/>
Auto-add new/missing D.NOs to Rate List (₹0, 0 stock)
</label>
)}
</div>

<div className="flex gap-2">
<input type="number" min="0" placeholder="Cartons" value={orderForm.cartons} onChange={e => setOrderForm({ ...orderForm, cartons: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
<input placeholder="LR / Transport" value={orderForm.lr_number} onChange={e => setOrderForm({ ...orderForm, lr_number: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
</div>
<input placeholder="Location / Notes (optional)" value={orderForm.notes} onChange={e => setOrderForm({ ...orderForm, notes: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />

<div className="flex gap-2 pt-2">
<button type="button" disabled={saving} onClick={() => { setShowOrderModal(null); setEditingOrder(null); }} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" disabled={saving} className={`flex-1 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 ${showOrderModal === 'direct' ? 'bg-emerald-600' : 'bg-[#0097A7]'}`}>
{saving ? 'Saving...' : showOrderModal === 'edit' ? 'Update Order' : 'Save Order'}
</button>
</div>
</form>
</div>
)}

{/* MODAL: BULK ORDER UPLOAD (DISPATCH) */}
{showBulkOrderModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<div className="bg-white w-full max-w-lg rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
<div>
<h3 className="font-bold text-base flex items-center gap-2">
<FileSpreadsheet className="w-5 h-5 text-[#0097A7]" /> Bulk Upload Orders (Exhibition / Excel)
</h3>
<p className="text-xs text-slate-500 mt-1">
Columns: <code>Agent | Party | Location | Design No | Qty</code> (header optional). Orders group by <strong>Party + Agent</strong>.
</p>
</div>

<div className="grid sm:grid-cols-2 gap-2.5">
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Order Tag / Note (optional)</label>
<input
value={bulkOrderNote}
onChange={e => setBulkOrderNote(e.target.value)}
placeholder="e.g. Eco Park Meet Dec 2026"
className="w-full p-2 border rounded-xl text-xs"
/>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Starting Stage</label>
<select
value={bulkOrderStage}
onChange={e => setBulkOrderStage(e.target.value)}
className="w-full p-2 border rounded-xl text-xs bg-white"
>
{DISPATCH_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
</select>
{DISPATCH_STAGES.indexOf(bulkOrderStage) >= 1 && (
<p className="text-[10px] text-amber-700 mt-0.5">Will automatically deduct Ready Stock.</p>
)}
</div>
</div>

<div className="space-y-1.5">
<div className="flex flex-wrap justify-between items-center gap-2">
<span className="text-xs font-semibold text-slate-700">1. Paste rows from Excel (Ctrl+C → Ctrl+V)</span>
<label className="text-[11px] font-bold text-[#0097A7] cursor-pointer flex items-center gap-1 hover:underline">
<Upload className="w-3.5 h-3.5" /> Or load .CSV file
<input type="file" accept=".csv,.tsv,.txt" onChange={handleBulkOrderFile} className="hidden" />
</label>
</div>
<textarea
rows={6}
value={bulkOrderText}
onChange={e => {
setBulkOrderText(e.target.value);
setBulkOrderStatus('');
setBulkOrderError('');
}}
placeholder={"Agent\tParty\tLocation\tDesign No\tQty\nR.K JAIN\tSHYAMS SONS\tAHMD\t2383\t36"}
className="w-full p-2.5 border rounded-xl text-xs font-mono"
/>
</div>

{bulkOrderText.trim() && (
<div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
<span className="text-xs font-bold text-slate-800 block">
Preview: {parsedBulkOrders.orders.length} orders • {parsedBulkOrders.totalLines} rows • {parsedBulkOrders.totalPcs.toLocaleString('en-IN')} pcs
</span>

{parsedBulkOrders.missingDesigns.length > 0 && (
<div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-800 space-y-1.5">
<p className="font-semibold flex items-start gap-1.5">
<AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
<span>
{parsedBulkOrders.missingDesigns.length} design(s) not in Rate List yet:{' '}
{parsedBulkOrders.missingDesigns.slice(0, 8).join(', ')}
{parsedBulkOrders.missingDesigns.length > 8 ? '...' : ''}
</span>
</p>
{role === 'owner' ? (
<label className="flex items-center gap-2 cursor-pointer font-medium">
<input
type="checkbox"
checked={autoAddMissingDesigns}
onChange={e => setAutoAddMissingDesigns(e.target.checked)}
/>
Auto-add missing designs to Rate List (₹0 rate, 0 stock)
</label>
) : (
<p>Ask Owner to add those designs in Rate List first.</p>
)}
</div>
)}

{parsedBulkOrders.skippedRows.length > 0 && (
<p className="text-[11px] text-red-600">
Skipped {parsedBulkOrders.skippedRows.length} invalid row(s) (first at line {parsedBulkOrders.skippedRows[0].line}: {parsedBulkOrders.skippedRows[0].reason}).
</p>
)}

{parsedBulkOrders.orders.length > 0 && (
<div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
{parsedBulkOrders.orders.map(g => (
<div key={g.key} className="bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-[11px]">
<div className="flex justify-between font-bold text-slate-800 gap-2">
<span className="truncate">
{g.party_name} {g.agent_name ? `(${g.agent_name})` : ''}
{g.locations.length > 0 ? ` • ${g.locations.join(', ')}` : ''}
</span>
<span className="text-[#0097A7] shrink-0">{g.totalQty} pcs</span>
</div>
<p className="text-slate-500 mt-0.5 truncate">
{g.items.map(it => `${it.d_no} (${it.qty})`).join(', ')}
</p>
</div>
))}
</div>
)}
</div>
)}

{bulkOrderStatus && (
<p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2">
<CheckCircle2 className="w-4 h-4 shrink-0" /> {bulkOrderStatus}
</p>
)}
{bulkOrderError && (
<p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {bulkOrderError}
</p>
)}

<div className="flex gap-2 pt-1">
<button
type="button"
disabled={bulkOrderUploading}
onClick={() => { setShowBulkOrderModal(false); setBulkOrderStatus(''); setBulkOrderError(''); }}
className="flex-1 py-2.5 rounded-xl bg-slate-100 text-xs font-bold disabled:opacity-50"
>
Close
</button>
<button
type="button"
disabled={bulkOrderUploading || parsedBulkOrders.orders.length === 0}
onClick={handleBulkOrderImport}
className="flex-1 py-2.5 rounded-xl bg-[#0097A7] text-white text-xs font-bold disabled:opacity-50"
>
{bulkOrderUploading ? 'Uploading...' : `Import ${parsedBulkOrders.orders.length || ''} Orders`}
</button>
</div>
</div>
</div>
)}

{/* MODAL: ADD SINGLE PRODUCT */}
{showNewProduct && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={createProduct} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<h3 className="font-bold text-base">Add Design (Owner Only)</h3>
<input required placeholder="D.NO (e.g. 2655)" value={prodForm.d_no} onChange={e => setProdForm({ ...prodForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Product Name (optional)" value={prodForm.name} onChange={e => setProdForm({ ...prodForm, name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Size Set (e.g. 22-32, optional)" value={prodForm.size_set} onChange={e => setProdForm({ ...prodForm, size_set: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2">
<input type="number" min="0" step="0.01" placeholder="Rate ₹ (optional)" value={prodForm.rate} onChange={e => setProdForm({ ...prodForm, rate: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
<input type="number" min="0" placeholder="Ready Stock" value={prodForm.ready_stock} onChange={e => setProdForm({ ...prodForm, ready_stock: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
</div>
<div>
<label className="block text-xs text-slate-500 mb-1">Product Photo (optional)</label>
<input type="file" accept="image/*" onChange={e => setProdForm({ ...prodForm, photoFile: e.target.files[0] })} className="text-xs w-full" />
</div>
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewProduct(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold">Save Design</button>
</div>
</form>
</div>
)}

{/* MODAL: EDIT PRODUCT (QUICK RATE & STOCK UPDATE) */}
{editingProduct && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<form onSubmit={saveEditedProduct} className="bg-white w-full max-w-sm rounded-2xl p-5 space-y-3">
<div className="flex justify-between items-center">
<h3 className="font-bold text-base">Edit D.NO {editingProduct.d_no}</h3>
<button type="button" onClick={() => deleteProduct(editingProduct)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg" title="Delete Design">
<Trash2 className="w-4 h-4" />
</button>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-500 mb-1">Product Name</label>
<input value={editProdForm.name} onChange={e => setEditProdForm({ ...editProdForm, name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
</div>
<div>
<label className="block text-[11px] font-bold text-slate-500 mb-1">Size Set</label>
<input placeholder="e.g. 22-32" value={editProdForm.size_set} onChange={e => setEditProdForm({ ...editProdForm, size_set: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
</div>
<div className="flex gap-2">
<div className="w-1/2">
<label className="block text-[11px] font-bold text-[#D81B60] mb-1">Rate ₹</label>
<input type="number" min="0" step="0.01" placeholder="Rate ₹" value={editProdForm.rate} onChange={e => setEditProdForm({ ...editProdForm, rate: e.target.value })} className="w-full p-2.5 border border-[#D81B60]/40 rounded-xl text-sm font-bold" />
</div>
<div className="w-1/2">
<label className="block text-[11px] font-bold text-emerald-700 mb-1">Ready Stock</label>
<input type="number" min="0" placeholder="Stock" value={editProdForm.ready_stock} onChange={e => setEditProdForm({ ...editProdForm, ready_stock: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm font-bold" />
</div>
</div>
<div>
<label className="block text-[11px] text-slate-500 mb-1">Replace / Add Photo (optional)</label>
<input type="file" accept="image/*" onChange={e => setEditProdForm({ ...editProdForm, photoFile: e.target.files[0] })} className="text-xs w-full" />
</div>
<div className="flex gap-2 pt-2">
<button type="button" disabled={saving} onClick={() => setEditingProduct(null)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold disabled:opacity-50">
{saving ? 'Saving...' : 'Update Design'}
</button>
</div>
</form>
</div>
)}

{/* MODAL: BULK UPLOAD (RATE LIST & PHOTOS) */}
{showBulkModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<div className="bg-white w-full max-w-lg rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
<h3 className="font-bold text-base">Bulk Upload (Rates, Designs & Photos)</h3>

<div className="space-y-2.5">
<div>
<p className="text-[11px] font-bold text-slate-600 mb-1.5">Choose your Excel column format:</p>
<div className="grid grid-cols-3 gap-1.5">
<button
type="button"
onClick={() => { setRateBulkMode('dno_rate'); setBulkStatus(''); setBulkError(''); }}
className={`p-2 rounded-xl text-[11px] font-bold border ${rateBulkMode === 'dno_rate' ? 'bg-[#D81B60] text-white border-[#D81B60]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
>
D.NO | Rate
</button>
<button
type="button"
onClick={() => { setRateBulkMode('dno_rate_stock'); setBulkStatus(''); setBulkError(''); }}
className={`p-2 rounded-xl text-[11px] font-bold border ${rateBulkMode === 'dno_rate_stock' ? 'bg-[#D81B60] text-white border-[#D81B60]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
>
D.NO | Rate | Stock
</button>
<button
type="button"
onClick={() => { setRateBulkMode('full'); setBulkStatus(''); setBulkError(''); }}
className={`p-2 rounded-xl text-[11px] font-bold border ${rateBulkMode === 'full' ? 'bg-[#D81B60] text-white border-[#D81B60]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
>
Full / D.NO only
</button>
</div>
<p className="text-[11px] text-slate-500 mt-1.5">
{rateBulkMode === 'dno_rate' && 'Updates ONLY rates (existing Name, Size & Stock stay untouched). Adds stub if D.NO is new.'}
{rateBulkMode === 'dno_rate_stock' && 'Updates Rate & Stock (leave a cell blank to keep its existing value).'}
{rateBulkMode === 'full' && 'Format: D.NO, Name, Size, Rate, Stock (works with just 1 column D.NO too; blank cells keep existing values).'}
</p>
</div>

<div className="flex justify-between items-center">
<span className="text-xs font-semibold text-slate-700">1. Paste from Excel (Ctrl+C → Ctrl+V)</span>
<label className="text-[11px] font-bold text-[#0097A7] cursor-pointer flex items-center gap-1 hover:underline">
<Upload className="w-3.5 h-3.5" /> Load .CSV
<input type="file" accept=".csv,.tsv,.txt" onChange={handleBulkRateFile} className="hidden" />
</label>
</div>

<textarea
rows={5}
value={bulkText}
onChange={e => { setBulkText(e.target.value); setBulkStatus(''); setBulkError(''); }}
placeholder={
rateBulkMode === 'dno_rate'
? "1241\t480\n1242\t520\n1940\t450"
: rateBulkMode === 'dno_rate_stock'
? "1241\t480\t120\n1242\t520\t80"
: "401, Denim Frock, 22-32, 480, 120\n2655"
}
className="w-full p-2.5 border rounded-xl text-xs font-mono"
/>

{bulkText.trim() && (
<div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] text-slate-700 space-y-1">
<p className="font-bold">
Preview: {parsedBulkRates.rows.length} designs • {parsedBulkRates.rateUpdateCount} rate(s) • {parsedBulkRates.stockUpdateCount} stock • {parsedBulkRates.newCount} new
</p>
{parsedBulkRates.skipped.length > 0 && (
<p className="text-red-600">
Skipped {parsedBulkRates.skipped.length} row(s) (first at line {parsedBulkRates.skipped[0].line}: {parsedBulkRates.skipped[0].reason}).
</p>
)}
</div>
)}

<button
onClick={handleBulkImport}
disabled={bulkUploading || parsedBulkRates.rows.length === 0}
className="w-full py-2.5 rounded-xl bg-[#0097A7] text-white text-xs font-bold disabled:opacity-50"
>
{bulkUploading ? 'Uploading...' : `Import ${parsedBulkRates.rows.length || ''} Rows`}
</button>
</div>

<div className="border-t pt-3">
<p className="text-xs text-slate-500 mb-1">2. Bulk Photos (File name = D.NO, jaise <code>1241.jpg</code>, <code>1242.png</code>)</p>
<input type="file" multiple accept="image/*" onChange={handleBulkPhotos} className="text-xs w-full" />
</div>

{bulkStatus && (
<p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2">
<CheckCircle2 className="w-4 h-4 shrink-0" /> {bulkStatus}
</p>
)}
{bulkError && (
<p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {bulkError}
</p>
)}

<button
onClick={() => { setShowBulkModal(false); setBulkStatus(''); setBulkError(''); }}
className="w-full py-2 rounded-xl bg-slate-100 text-xs font-bold"
>
Close
</button>
</div>
</div>
)}
</div>
);
}
