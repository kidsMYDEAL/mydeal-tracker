import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from './supabaseClient';
import {
Search, Package, Scissors, Truck, IndianRupee, Plus, LogOut,
CheckCircle2, ArrowRight, Upload, Zap, Layers, Wrench, Users,
RefreshCw, Trash2, Image as ImageIcon, FileSpreadsheet, AlertCircle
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

function isPlaceholderLocation(val) {
const v = (val || '').trim().toLowerCase();
return !v || ['na', 'n/a', '-', 'nil', 'none', 'null'].includes(v);
}

function isOrderHeaderRow(parts) {
const p0 = (parts[0] || '').trim().toLowerCase();
const p1 = (parts[1] || '').trim().toLowerCase();
const p3 = (parts[3] || '').trim().toLowerCase();
const p4 = (parts[4] || '').trim().toLowerCase();
const qtyTest = Number(p4.replace(/[^0-9.]/g, ''));
return (
(p0.includes('agent') || p1.includes('party') || p3.includes('design') || p3.includes('d.no') || p3.includes('d_no')) &&
(!p4 || p4.includes('qty') || p4.includes('quantity') || !Number.isFinite(qtyTest) || qtyTest <= 0)
);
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
const [prodSubTab, setProdSubTab] = useState('pipeline');
const [globalSearch, setGlobalSearch] = useState('');
const [agentFilter, setAgentFilter] = useState('ALL');
const [syncing, setSyncing] = useState(false);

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
const [showOrderModal, setShowOrderModal] = useState(null); // 'order' | 'direct' | null
const [showBulkOrderModal, setShowBulkOrderModal] = useState(false);
const [showNewProduct, setShowNewProduct] = useState(false);
const [showBulkModal, setShowBulkModal] = useState(false);

// Forms
const [lotForm, setLotForm] = useState({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' });
const [jugardForm, setJugardForm] = useState({ d_no: '', lot_no: '', item_name: '', karigar: '', qty: '', unit: 'pcs', rate: '' });
const [orderForm, setOrderForm] = useState({ party_name: '', agent_name: '', cartons: '', lr_number: '', notes: '', items: [{ d_no: '', qty: '' }] });
const [prodForm, setProdForm] = useState({ d_no: '', name: '', size_set: '', rate: '', ready_stock: '0', photoFile: null });
const [bulkText, setBulkText] = useState('');
const [bulkStatus, setBulkStatus] = useState('');

// Bulk Order Upload States
const [bulkOrderText, setBulkOrderText] = useState('');
const [bulkOrderNote, setBulkOrderNote] = useState('Exhibition Order');
const [bulkOrderStage, setBulkOrderStage] = useState('Party Order');
const [autoAddMissingDesigns, setAutoAddMissingDesigns] = useState(true);
const [bulkOrderStatus, setBulkOrderStatus] = useState('');
const [bulkOrderError, setBulkOrderError] = useState('');
const [bulkOrderUploading, setBulkOrderUploading] = useState(false);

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
const { data } = await supabase.from('user_roles').select('role, display_name').eq('user_id', userId).single();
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
const { data: prodData } = await supabase.from('products').select('*').order('d_no');
setProducts(prodData || []);

if (currentRole === 'owner') {
const { data: rateData } = await supabase.from('product_rates').select('*');
const rMap = {};
(rateData || []).forEach(r => { rMap[r.d_no] = Number(r.rate); });
setRates(rMap);
}

if (currentRole === 'owner' || currentRole === 'production') {
const { data: lotData } = await supabase.from('production_lots').select('*').order('created_at', { ascending: false });
setLots(lotData || []);

const { data: jugData } = await supabase.from('jugard_entries').select('*').order('created_at', { ascending: false });
setJugards(jugData || []);

if (currentRole === 'owner') {
const { data: jrData } = await supabase.from('jugard_rates').select('*');
const jrMap = {};
(jrData || []).forEach(r => { jrMap[r.jugard_id] = Number(r.rate); });
setJugardRates(jrMap);
}
}

if (currentRole === 'owner' || currentRole === 'dispatch') {
const { data: ordData } = await supabase
.from('party_orders')
.select('*, party_order_items(*)')
.order('created_at', { ascending: false });
setOrders(ordData || []);
}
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
}

// --- PRODUCTION ACTIONS ---
async function createLot(e) {
e.preventDefault();
if (!lotForm.lot_no || !lotForm.d_no || !lotForm.qty) return;
const { error } = await supabase.from('production_lots').insert([{
lot_no: lotForm.lot_no.trim(),
d_no: lotForm.d_no,
qty: Number(lotForm.qty),
vendor: lotForm.vendor.trim(),
notes: lotForm.notes.trim(),
stage: 'Fabric Order'
}]);
if (!error) {
setLotForm({ lot_no: '', d_no: '', qty: '', vendor: '', notes: '' });
setShowNewLot(false);
loadAllData();
} else alert(error.message);
}

async function advanceLotStage(lot) {
const idx = PROD_STAGES.indexOf(lot.stage);
if (idx < 0 || idx >= PROD_STAGES.length - 1) return;
const nextStage = PROD_STAGES[idx + 1];

const { error } = await supabase
.from('production_lots')
.update({ stage: nextStage, updated_at: new Date().toISOString() })
.eq('id', lot.id);

if (!error) {
if (nextStage === 'Ready Stock') {
const prod = products.find(p => p.d_no === lot.d_no);
if (prod) {
await supabase
.from('products')
.update({ ready_stock: (prod.ready_stock || 0) + Number(lot.qty) })
.eq('d_no', lot.d_no);
}
}
loadAllData();
}
}

async function createJugard(e) {
e.preventDefault();
const { data, error } = await supabase.from('jugard_entries').insert([{
d_no: jugardForm.d_no,
lot_no: jugardForm.lot_no.trim(),
item_name: jugardForm.item_name.trim(),
karigar: jugardForm.karigar.trim(),
qty: Number(jugardForm.qty),
unit: jugardForm.unit
}]).select().single();

if (!error && data) {
if (role === 'owner' && jugardForm.rate) {
await supabase.from('jugard_rates').insert([{ jugard_id: data.id, rate: Number(jugardForm.rate) }]);
}
setJugardForm({ d_no: '', lot_no: '', item_name: '', karigar: '', qty: '', unit: 'pcs', rate: '' });
setShowNewJugard(false);
loadAllData();
} else if (error) alert(error.message);
}

// --- DISPATCH ACTIONS ---
async function createOrder(e) {
e.preventDefault();
const validItems = orderForm.items.filter(i => i.d_no && Number(i.qty) > 0);
if (!orderForm.party_name || validItems.length === 0) return;

const isDirect = showOrderModal === 'direct';
const { data: orderData, error } = await supabase.from('party_orders').insert([{
order_type: isDirect ? 'direct' : 'order',
party_name: orderForm.party_name.trim(),
agent_name: orderForm.agent_name.trim(),
stage: isDirect ? 'Carton Packaging' : 'Party Order',
cartons: Number(orderForm.cartons || 0),
lr_number: orderForm.lr_number.trim(),
notes: orderForm.notes.trim()
}]).select().single();

if (!error && orderData) {
const itemsToInsert = validItems.map(i => ({
order_id: orderData.id,
d_no: i.d_no,
qty: Number(i.qty)
}));
const { error: itemErr } = await supabase.from('party_order_items').insert(itemsToInsert);
if (itemErr) {
await supabase.from('party_orders').delete().eq('id', orderData.id);
alert(itemErr.message);
return;
}

if (isDirect) {
for (const item of validItems) {
const prod = products.find(p => p.d_no === item.d_no);
if (prod) {
const newStock = Math.max(0, (prod.ready_stock || 0) - Number(item.qty));
await supabase.from('products').update({ ready_stock: newStock }).eq('d_no', item.d_no);
}
}
}

setOrderForm({ party_name: '', agent_name: '', cartons: '', lr_number: '', notes: '', items: [{ d_no: '', qty: '' }] });
setShowOrderModal(null);
loadAllData();
} else if (error) alert(error.message);
}

async function advanceOrderStage(order) {
const idx = DISPATCH_STAGES.indexOf(order.stage);
if (idx < 0 || idx >= DISPATCH_STAGES.length - 1) return;
const nextStage = DISPATCH_STAGES[idx + 1];
const { error } = await supabase
.from('party_orders')
.update({ stage: nextStage, updated_at: new Date().toISOString() })
.eq('id', order.id);
if (!error) loadAllData();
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
const cleanLine = rawLine.replace(/\r$/, '');
const parts = cleanLine.includes('\t') ? cleanLine.split('\t') : splitCsvLine(cleanLine);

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
const rawQty = (parts[4] || '').trim();
const qty = Number(rawQty.replace(/[^0-9.]/g, ''));

if (!party || !rawDNo || !Number.isFinite(qty) || qty <= 0) {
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
if (prevItem) {
prevItem.qty += qty;
} else {
group.itemsMap.set(dNoKey, { d_no: resolvedDNo, qty });
}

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
const { error: prodErr } = await supabase
.from('products')
.upsert(stubProducts, { onConflict: 'd_no', ignoreDuplicates: true });

if (prodErr) {
setBulkOrderError(`Could not auto-add missing designs: ${prodErr.message}`);
return;
}
}

let importedOrders = 0;
let importedItems = 0;
let importedPcs = 0;
const failed = [];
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

importedOrders++;
importedItems += g.items.length;
importedPcs += g.totalQty;
}

await loadAllData();

if (failed.length === 0) {
setBulkOrderStatus(`Done! ${importedOrders} party orders (${importedItems} design items, ${importedPcs} pcs) imported.`);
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

// --- OWNER: PRODUCT & BULK UPLOAD ---
async function createProduct(e) {
e.preventDefault();
let photoUrl = '';
if (prodForm.photoFile) {
const ext = prodForm.photoFile.name.split('.').pop();
const filePath = `${prodForm.d_no.trim()}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, prodForm.photoFile, { upsert: true });
if (!upErr) {
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
photoUrl = pub.publicUrl;
}
}

const dNo = prodForm.d_no.trim();
const { error } = await supabase.from('products').upsert([{
d_no: dNo,
name: prodForm.name.trim(),
size_set: prodForm.size_set.trim(),
ready_stock: Number(prodForm.ready_stock || 0),
...(photoUrl ? { photo_url: photoUrl } : {})
}]);

if (!error) {
if (prodForm.rate) {
await supabase.from('product_rates').upsert([{ d_no: dNo, rate: Number(prodForm.rate) }]);
}
setProdForm({ d_no: '', name: '', size_set: '', rate: '', ready_stock: '0', photoFile: null });
setShowNewProduct(false);
loadAllData();
} else alert(error.message);
}

async function handleBulkImport() {
const lines = bulkText.split('\n').map(l => l.trim()).filter(Boolean);
if (lines.length === 0) return;
setBulkStatus('Uploading...');
let count = 0;

for (const line of lines) {
const parts = line.includes('\t') ? line.split('\t') : line.split(',');
if (parts.length < 2) continue;
const d_no = parts[0].trim();
if (d_no.toLowerCase() === 'd.no' || d_no.toLowerCase() === 'd_no') continue;
const name = (parts[1] || '').trim();
const size_set = (parts[2] || '').trim();
const rate = Number((parts[3] || '0').replace(/[^0-9.]/g, '')) || 0;
const ready_stock = Number((parts[4] || '0').replace(/[^0-9]/g, '')) || 0;

await supabase.from('products').upsert([{ d_no, name, size_set, ready_stock }]);
if (rate > 0) await supabase.from('product_rates').upsert([{ d_no, rate }]);
count++;
}

setBulkStatus(`Done! ${count} designs imported.`);
setBulkText('');
loadAllData();
}

async function handleBulkPhotos(e) {
const files = Array.from(e.target.files || []);
if (files.length === 0) return;
setBulkStatus(`Uploading ${files.length} photos...`);
let matched = 0;

for (const file of files) {
const baseName = file.name.replace(/\.[^/.]+$/, '').trim();
const prod = products.find(p => p.d_no.toLowerCase() === baseName.toLowerCase());
if (!prod) continue;

const ext = file.name.split('.').pop();
const filePath = `${prod.d_no}-${Date.now()}.${ext}`;
const { error: upErr } = await supabase.storage.from('product-photos').upload(filePath, file, { upsert: true });
if (!upErr) {
const { data: pub } = supabase.storage.from('product-photos').getPublicUrl(filePath);
await supabase.from('products').update({ photo_url: pub.publicUrl }).eq('d_no', prod.d_no);
matched++;
}
}
setBulkStatus(`Matched & uploaded ${matched} of ${files.length} photos!`);
loadAllData();
}

// --- DERIVED DATA ---
const uniqueAgents = useMemo(() => {
const set = new Set(orders.map(o => o.agent_name).filter(Boolean));
return Array.from(set).sort();
}, [orders]);

const searchResults = useMemo(() => {
const q = globalSearch.trim().toLowerCase();
if (!q) return null;
return {
products: products.filter(p => p.d_no.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)),
lots: lots.filter(l => l.d_no.toLowerCase().includes(q) || l.lot_no.toLowerCase().includes(q) || (l.vendor || '').toLowerCase().includes(q)),
orders: orders.filter(o =>
o.party_name.toLowerCase().includes(q) ||
(o.agent_name || '').toLowerCase().includes(q) ||
(o.notes || '').toLowerCase().includes(q) ||
(o.lr_number || '').toLowerCase().includes(q) ||
(o.party_order_items || []).some(i => i.d_no.toLowerCase().includes(q))
)
};
}, [globalSearch, products, lots, orders]);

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

// --- MAIN APP ---
const totalReadyStock = products.reduce((sum, p) => sum + (p.ready_stock || 0), 0);
const totalStockValue = products.reduce((sum, p) => sum + ((p.ready_stock || 0) * (rates[p.d_no] || 0)), 0);
const activeLotsCount = lots.filter(l => l.stage !== 'Ready Stock').length;
const pendingOrdersCount = orders.filter(o => o.stage !== 'Out for Dispatch').length;

return (
<div className="min-h-screen bg-slate-50 pb-20">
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
placeholder="Auto-Search D.NO, Party Name, Agent, Location, or Lot No..."
className="w-full pl-10 pr-4 py-2 bg-slate-100 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
</div>
</div>
</header>

<main className="max-w-5xl mx-auto px-4 pt-4">
{/* Global Search Overlay Results */}
{searchResults && (
<div className="bg-white rounded-2xl shadow-md border border-[#0097A7]/30 p-4 mb-5 space-y-4">
<div className="flex justify-between items-center">
<h3 className="text-sm font-bold text-[#0097A7]">Search Results for "{globalSearch}"</h3>
<button onClick={() => setGlobalSearch('')} className="text-xs text-slate-500 underline">Clear</button>
</div>

{searchResults.products.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">Designs & Stock</p>
<div className="grid sm:grid-cols-2 gap-2">
{searchResults.products.map(p => (
<div key={p.d_no} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
{p.photo_url ? (
<img src={p.photo_url} alt={p.d_no} className="w-12 h-12 rounded-lg object-cover" />
) : (
<div className="w-12 h-12 rounded-lg bg-slate-200 flex items-center justify-center text-slate-400"><ImageIcon className="w-5 h-5" /></div>
)}
<div className="text-xs">
<p className="font-bold text-slate-800">D.NO {p.d_no} • {p.name}</p>
<p className="text-slate-500">Ready Stock: <strong className="text-emerald-600">{p.ready_stock} pcs</strong></p>
{role === 'owner' && rates[p.d_no] && <p className="text-[#D81B60] font-bold">Rate: ₹{rates[p.d_no]}</p>}
</div>
</div>
))}
</div>
</div>
)}

{searchResults.lots.length > 0 && (
<div>
<p className="text-xs font-bold text-slate-400 uppercase mb-2">Production Lots</p>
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
<p className="text-xs font-bold text-slate-400 uppercase mb-2">Party Orders / Dispatches</p>
<div className="space-y-1.5">
{searchResults.orders.map(o => (
<div key={o.id} className="text-xs p-2.5 rounded-xl bg-sky-50/60 border border-sky-100 flex justify-between gap-2">
<div>
<span><strong>{o.party_name}</strong> {o.agent_name ? `(Agent: ${o.agent_name})` : ''}</span>
{o.notes && <p className="text-[11px] text-slate-500">{o.notes}</p>}
</div>
<span className="font-bold text-[#0097A7] shrink-0">{o.stage}</span>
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
<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Ready Stock</p>
<p className="text-2xl font-extrabold text-emerald-600 mt-1">{totalReadyStock}</p>
<p className="text-[11px] text-slate-400">pieces ready</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Stock Value</p>
<p className="text-2xl font-extrabold text-[#D81B60] mt-1">₹{totalStockValue.toLocaleString('en-IN')}</p>
<p className="text-[11px] text-slate-400">Owner only</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Active Production</p>
<p className="text-2xl font-extrabold text-amber-600 mt-1">{activeLotsCount}</p>
<p className="text-[11px] text-slate-400">lots in pipeline</p>
</div>
<div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-xs text-slate-500 font-medium">Pending Dispatch</p>
<p className="text-2xl font-extrabold text-[#0097A7] mt-1">{pendingOrdersCount}</p>
<p className="text-[11px] text-slate-400">party orders</p>
</div>
</div>
</div>
)}

{/* PRODUCTION TAB */}
{activeTab === 'production' && (role === 'owner' || role === 'production') && (
<div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex bg-slate-200/70 p-1 rounded-xl">
<button
onClick={() => setProdSubTab('pipeline')}
className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'pipeline' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'}`}
>
<Scissors className="w-3.5 h-3.5 inline mr-1" /> Production Pipeline
</button>
<button
onClick={() => setProdSubTab('jugard')}
className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${prodSubTab === 'jugard' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'}`}
>
<Wrench className="w-3.5 h-3.5 inline mr-1" /> Jugard (Accessories)
</button>
</div>

{prodSubTab === 'pipeline' ? (
<button onClick={() => setShowNewLot(true)} className="px-3.5 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm">
<Plus className="w-4 h-4" /> New Production Lot
</button>
) : (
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
<div className="flex justify-between items-start">
<div>
<span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">Lot {lot.lot_no}</span>
<h4 className="font-bold text-slate-900 mt-1">D.NO {lot.d_no} • {lot.qty} pcs</h4>
<p className="text-xs text-slate-500">Karigar/Vendor: {lot.vendor || 'In-house'}</p>
</div>
<span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
{lot.stage}
</span>
</div>
<div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
<div className="bg-[#0097A7] h-full transition-all" style={{ width: `${((stageIdx + 1) / PROD_STAGES.length) * 100}%` }} />
</div>
{!isDone && (
<button
onClick={() => advanceLotStage(lot)}
className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800"
>
Move to: {PROD_STAGES[stageIdx + 1]} <ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>
);
})}
{lots.length === 0 && <p className="text-sm text-slate-400 col-span-2 text-center py-10">No production lots yet.</p>}
</div>
) : (
<div className="space-y-2.5">
{jugards.map(j => {
const r = jugardRates[j.id];
return (
<div key={j.id} className="bg-white p-3.5 rounded-2xl border border-slate-200 flex justify-between items-center">
<div>
<p className="font-bold text-sm text-slate-800">{j.item_name} <span className="text-xs font-normal text-slate-500">({j.qty} {j.unit})</span></p>
<p className="text-xs text-slate-500">D.NO {j.d_no} {j.lot_no ? `• Lot ${j.lot_no}` : ''} • Karigar: <strong>{j.karigar}</strong></p>
</div>
{role === 'owner' && r !== undefined && (
<div className="text-right">
<p className="text-xs font-bold text-[#D81B60]">₹{r}/{j.unit}</p>
<p className="text-[11px] text-slate-500">Total: ₹{(r * j.qty).toLocaleString('en-IN')}</p>
</div>
)}
</div>
);
})}
{jugards.length === 0 && <p className="text-sm text-slate-400 text-center py-10">No jugard entries yet.</p>}
</div>
)}
</div>
)}

{/* DISPATCH TAB */}
{activeTab === 'dispatch' && (role === 'owner' || role === 'dispatch') && (
<div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex items-center gap-2">
<Users className="w-4 h-4 text-slate-400" />
<select
value={agentFilter}
onChange={e => setAgentFilter(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none"
>
<option value="ALL">All Agents</option>
{uniqueAgents.map(a => <option key={a} value={a}>{a}</option>)}
</select>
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
<button onClick={() => setShowOrderModal('order')} className="px-3 py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center gap-1">
<Plus className="w-4 h-4" /> New Party Order
</button>
<button onClick={() => setShowOrderModal('direct')} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
<Zap className="w-4 h-4" /> Direct / WhatsApp
</button>
</div>
</div>

<div className="grid sm:grid-cols-2 gap-3">
{orders
.filter(o => agentFilter === 'ALL' || o.agent_name === agentFilter)
.map(order => {
const stageIdx = DISPATCH_STAGES.indexOf(order.stage);
const isDone = order.stage === 'Out for Dispatch';
const items = order.party_order_items || [];
const totalPcs = items.reduce((s, i) => s + Number(i.qty), 0);
const totalVal = items.reduce((s, i) => s + (Number(i.qty) * (rates[i.d_no] || 0)), 0);

return (
<div key={order.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
<div className="flex justify-between items-start gap-2">
<div>
<div className="flex flex-wrap items-center gap-1.5">
{order.order_type === 'direct' && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Direct</span>
)}
{order.agent_name && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">Agent: {order.agent_name}</span>
)}
</div>
<h4 className="font-bold text-slate-900 mt-1">{order.party_name}</h4>
<p className="text-xs text-slate-500">Total: {totalPcs} pcs {order.cartons ? `• ${order.cartons} Cartons` : ''}</p>
{order.notes && (
<p className="text-[11px] text-slate-600 mt-0.5">{order.notes}</p>
)}
{order.lr_number && (
<p className="text-[11px] text-slate-500">LR / Transport: {order.lr_number}</p>
)}
</div>
<span className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-800'}`}>
{order.stage}
</span>
</div>

<div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
{items.map(it => (
<div key={it.id} className="flex justify-between text-xs">
<span className="font-semibold text-slate-700">D.NO {it.d_no}</span>
<span className="text-slate-600">{it.qty} pcs {role === 'owner' && rates[it.d_no] ? `• ₹${(it.qty * rates[it.d_no]).toLocaleString('en-IN')}` : ''}</span>
</div>
))}
{role === 'owner' && totalVal > 0 && (
<div className="border-t border-slate-200 pt-1 mt-1 flex justify-between text-xs font-bold text-[#D81B60]">
<span>Order Value</span>
<span>₹{totalVal.toLocaleString('en-IN')}</span>
</div>
)}
</div>

{!isDone && (
<button
onClick={() => advanceOrderStage(order)}
className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
>
Move to: {DISPATCH_STAGES[stageIdx + 1]} <ArrowRight className="w-3.5 h-3.5" />
</button>
)}
</div>
);
})}
{orders.length === 0 && <p className="text-sm text-slate-400 col-span-2 text-center py-10">No orders yet.</p>}
</div>
</div>
)}

{/* RATE LIST & BULK UPLOAD (OWNER ONLY) */}
{activeTab === 'rates' && role === 'owner' && (
<div className="space-y-4">
<div className="flex flex-wrap justify-between items-center gap-2">
<h2 className="font-bold text-slate-800">Product Master & Rate List ({products.length})</h2>
<div className="flex gap-2">
<button onClick={() => setShowBulkModal(true)} className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5">
<FileSpreadsheet className="w-4 h-4" /> Bulk Upload
</button>
<button onClick={() => setShowNewProduct(true)} className="px-3 py-2 rounded-xl bg-[#D81B60] text-white text-xs font-bold flex items-center gap-1.5">
<Plus className="w-4 h-4" /> Add Design
</button>
</div>
</div>

<div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
{products.map(p => (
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
<p className="text-sm font-extrabold text-[#D81B60] mt-0.5">₹{rates[p.d_no] || 0}</p>
</div>
</div>
))}
</div>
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
<select required value={lotForm.d_no} onChange={e => setLotForm({ ...lotForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm">
<option value="">Select D.NO</option>
{products.map(p => <option key={p.d_no} value={p.d_no}>D.NO {p.d_no} - {p.name}</option>)}
</select>
<input required type="number" placeholder="Piece Count (Qty)" value={lotForm.qty} onChange={e => setLotForm({ ...lotForm, qty: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Karigar / Master Name" value={lotForm.vendor} onChange={e => setLotForm({ ...lotForm, vendor: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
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
<select required value={jugardForm.d_no} onChange={e => setJugardForm({ ...jugardForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm">
<option value="">Select D.NO</option>
{products.map(p => <option key={p.d_no} value={p.d_no}>D.NO {p.d_no}</option>)}
</select>
<input placeholder="Lot No. (optional)" value={jugardForm.lot_no} onChange={e => setJugardForm({ ...jugardForm, lot_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Item Name (e.g. Metal Button, Lace)" value={jugardForm.item_name} onChange={e => setJugardForm({ ...jugardForm, item_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Karigar Name" value={jugardForm.karigar} onChange={e => setJugardForm({ ...jugardForm, karigar: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2">
<input required type="number" placeholder="Qty" value={jugardForm.qty} onChange={e => setJugardForm({ ...jugardForm, qty: e.target.value })} className="flex-1 p-2.5 border rounded-xl text-sm" />
<input placeholder="Unit (pcs/mtr)" value={jugardForm.unit} onChange={e => setJugardForm({ ...jugardForm, unit: e.target.value })} className="w-24 p-2.5 border rounded-xl text-sm" />
</div>
{role === 'owner' && (
<input type="number" placeholder="Rate per unit ₹ (Owner only)" value={jugardForm.rate} onChange={e => setJugardForm({ ...jugardForm, rate: e.target.value })} className="w-full p-2.5 border border-[#D81B60]/40 rounded-xl text-sm" />
)}
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewJugard(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold">Save</button>
</div>
</form>
</div>
)}

{/* MODAL: NEW MULTI-DESIGN PARTY ORDER / DIRECT DISPATCH */}
{showOrderModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
<form onSubmit={createOrder} className="bg-white w-full max-w-md rounded-2xl p-5 space-y-3 my-8">
<h3 className="font-bold text-base">
{showOrderModal === 'direct' ? 'Direct / WhatsApp Dispatch' : 'New Party Order'}
</h3>
<input required placeholder="Party Name" value={orderForm.party_name} onChange={e => setOrderForm({ ...orderForm, party_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input list="agents-list" placeholder="Agent Name (optional)" value={orderForm.agent_name} onChange={e => setOrderForm({ ...orderForm, agent_name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<datalist id="agents-list">
{uniqueAgents.map(a => <option key={a} value={a} />)}
</datalist>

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
{orderForm.items.map((item, idx) => (
<div key={idx} className="flex gap-2 items-center">
<select
required
value={item.d_no}
onChange={e => {
const next = [...orderForm.items];
next[idx].d_no = e.target.value;
setOrderForm({ ...orderForm, items: next });
}}
className="flex-1 p-2 border rounded-xl text-xs"
>
<option value="">Select D.NO</option>
{products.map(p => <option key={p.d_no} value={p.d_no}>D.NO {p.d_no} (Stock: {p.ready_stock})</option>)}
</select>
<input
required
type="number"
placeholder="Qty"
value={item.qty}
onChange={e => {
const next = [...orderForm.items];
next[idx].qty = e.target.value;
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

<div className="flex gap-2">
<input type="number" placeholder="Cartons" value={orderForm.cartons} onChange={e => setOrderForm({ ...orderForm, cartons: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
<input placeholder="LR / Transport" value={orderForm.lr_number} onChange={e => setOrderForm({ ...orderForm, lr_number: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
</div>
<input placeholder="Location / Notes (optional)" value={orderForm.notes} onChange={e => setOrderForm({ ...orderForm, notes: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />

<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowOrderModal(null)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className={`flex-1 py-2.5 rounded-xl text-white text-sm font-semibold ${showOrderModal === 'direct' ? 'bg-emerald-600' : 'bg-[#0097A7]'}`}>
Save Order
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
Columns: <code>Agent | Party | Location | Design No | Qty</code> (header row optional). Orders automatically group by <strong>Party + Agent</strong>.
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
placeholder={"Agent\tParty\tLocation\tDesign No\tQty\nR.K JAIN\tSHYAMS SONS\tAHMD\t2383\t36\nR.K JAIN\tSHYAMS SONS\tAHMD\t2489\t36\nshree gmt\tSHYAMS SONS\tAHMD\t2337\t36"}
className="w-full p-2.5 border rounded-xl text-xs font-mono"
/>
</div>

{/* Live Preview */}
{bulkOrderText.trim() && (
<div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
<div className="flex flex-wrap justify-between items-center gap-2 text-xs">
<span className="font-bold text-slate-800">
Preview: {parsedBulkOrders.orders.length} orders • {parsedBulkOrders.totalLines} rows • {parsedBulkOrders.totalPcs} pcs
</span>
</div>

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
<p>Note: If upload fails on missing D.NO, ask Owner to add those designs in Rate List first.</p>
)}
</div>
)}

{parsedBulkOrders.skippedRows.length > 0 && (
<p className="text-[11px] text-red-600">
Skipped {parsedBulkOrders.skippedRows.length} invalid row(s) (first at line {parsedBulkOrders.skippedRows[0].line}: {parsedBulkOrders.skippedRows[0].reason}).
</p>
)}

{parsedBulkOrders.orders.length > 0 && (
<div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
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
onClick={() => {
setShowBulkOrderModal(false);
setBulkOrderStatus('');
setBulkOrderError('');
}}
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
{bulkOrderUploading
? 'Uploading...'
: `Import ${parsedBulkOrders.orders.length || ''} Orders`}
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
<input required placeholder="D.NO (e.g. 401)" value={prodForm.d_no} onChange={e => setProdForm({ ...prodForm, d_no: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input required placeholder="Product Name" value={prodForm.name} onChange={e => setProdForm({ ...prodForm, name: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<input placeholder="Size Set (e.g. 22-32)" value={prodForm.size_set} onChange={e => setProdForm({ ...prodForm, size_set: e.target.value })} className="w-full p-2.5 border rounded-xl text-sm" />
<div className="flex gap-2">
<input required type="number" placeholder="Rate ₹" value={prodForm.rate} onChange={e => setProdForm({ ...prodForm, rate: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
<input type="number" placeholder="Ready Stock" value={prodForm.ready_stock} onChange={e => setProdForm({ ...prodForm, ready_stock: e.target.value })} className="w-1/2 p-2.5 border rounded-xl text-sm" />
</div>
<div>
<label className="block text-xs text-slate-500 mb-1">Product Photo</label>
<input type="file" accept="image/*" onChange={e => setProdForm({ ...prodForm, photoFile: e.target.files[0] })} className="text-xs w-full" />
</div>
<div className="flex gap-2 pt-2">
<button type="button" onClick={() => setShowNewProduct(false)} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-sm font-semibold">Cancel</button>
<button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-semibold">Save Design</button>
</div>
</form>
</div>
)}

{/* MODAL: BULK UPLOAD (RATE LIST) */}
{showBulkModal && (
<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
<div className="bg-white w-full max-w-md rounded-2xl p-5 space-y-4">
<h3 className="font-bold text-base">Bulk Upload (Excel & Photos)</h3>
<div>
<p className="text-xs text-slate-500 mb-1">1. Excel se copy-paste karo (Format: <code>D.NO, Name, Size, Rate, Stock</code>)</p>
<textarea
rows={5}
value={bulkText}
onChange={e => setBulkText(e.target.value)}
placeholder={"401, Denim Frock, 22-32, 480, 120\n402, Cargo Set, 24-34, 520, 80"}
className="w-full p-2.5 border rounded-xl text-xs font-mono"
/>
<button onClick={handleBulkImport} className="mt-2 w-full py-2 rounded-xl bg-[#0097A7] text-white text-xs font-bold">
Import Designs & Rates
</button>
</div>

<div className="border-t pt-3">
<p className="text-xs text-slate-500 mb-1">2. Bulk Photos (File name = D.NO, jaise <code>401.jpg</code>, <code>402.png</code>)</p>
<input type="file" multiple accept="image/*" onChange={handleBulkPhotos} className="text-xs w-full" />
</div>

{bulkStatus && <p className="text-xs font-bold text-emerald-600 bg-emerald-50 p-2 rounded-lg">{bulkStatus}</p>}

<button onClick={() => { setShowBulkModal(false); setBulkStatus(''); }} className="w-full py-2 rounded-xl bg-slate-100 text-xs font-bold">
Close
</button>
</div>
</div>
)}
</div>
);
}
