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
Calculated from items still in <strong>Party Order</strong> stage (items already split to Carton Packaging or later have already deducted stock).
<div className="flex items-center gap-1.5 shrink-0">
<span className="font-bold text-[#0097A7]">{o.stage}</span>
{o.stage === 'Party Order' && (
<button
onClick={() => openPartialDispatchModal(o)}
className="px-2 py-1 rounded-lg bg-[#0097A7] text-white text-[10px] font-bold"
>
Pack
</button>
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
  
