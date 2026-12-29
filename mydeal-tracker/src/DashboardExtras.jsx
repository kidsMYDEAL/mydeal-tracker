import React, { useState, useMemo } from 'react';
import { supabase } from './supabaseClient';
import {
Package, Plus, Upload, Search, Download, Trash2,
CheckCircle2, AlertCircle, Calendar, ChevronDown, ChevronUp, X
} from 'lucide-react';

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
const clean = line.replace(/\r$/, '');
return clean.includes('\t') ? clean.split('\t') : splitCsvLine(clean);
}

function escapeCsvCell(val) {
const str = String(val ?? '');
if (/[",\n\r]/.test(str)) {
return `"${str.replace(/"/g, '""')}"`;
}
return str;
}

function downloadCsv(filename, headers, rows) {
const lines = [
headers.map(escapeCsvCell).join(','),
...rows.map(row => row.map(escapeCsvCell).join(','))
];
const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
const url = URL.createObjectURL(blob);
const link = document.createElement('a');
link.href = url;
link.download = filename;
document.body.appendChild(link);
link.click();
document.body.removeChild(link);
URL.revokeObjectURL(url);
}

function getTodayDateInput() {
const now = new Date();
const y = now.getFullYear();
const m = String(now.getMonth() + 1).padStart(2, '0');
const d = String(now.getDate()).padStart(2, '0');
return `${y}-${m}-${d}`;
}

function toLocalDateKey(dt) {
const y = dt.getFullYear();
const m = String(dt.getMonth() + 1).padStart(2, '0');
const d = String(dt.getDate()).padStart(2, '0');
return `${y}-${m}-${d}`;
}

function getWeekStart(dt) {
const copy = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
const day = copy.getDay();
const diff = day === 0 ? -6 : 1 - day; // Monday start
copy.setDate(copy.getDate() + diff);
return copy;
}

function dateInputToIso(dateStr) {
if (!dateStr) return new Date().toISOString();
const dt = new Date(`${dateStr}T12:00:00`);
if (Number.isNaN(dt.getTime())) return new Date().toISOString();
return dt.toISOString();
}

function parseFlexibleDate(raw) {
const str = String(raw || '').trim();
if (!str) return null;

// YYYY-MM-DD or YYYY/MM/DD
let m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
if (m) {
const y = Number(m[1]);
const mo = Number(m[2]);
const d = Number(m[3]);
const dt = new Date(y, mo - 1, d);
if (dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d) {
return toLocalDateKey(dt);
}
return null;
}

// DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY (Indian format)
m = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
if (m) {
const d = Number(m[1]);
const mo = Number(m[2]);
let y = Number(m[3]);
if (y < 100) y += 2000;
const dt = new Date(y, mo - 1, d);
if (dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d) {
return toLocalDateKey(dt);
}
return null;
}

const parsed = new Date(str);
if (!Number.isNaN(parsed.getTime())) {
return toLocalDateKey(parsed);
}
return null;
}

function parseCleanInt(val) {
const cleaned = String(val ?? '').trim().replace(/[^0-9]/g, '');
if (!cleaned) return null;
const num = Number(cleaned);
return Number.isFinite(num) ? num : null;
}

function formatShortDate(raw) {
if (!raw) return '-';
const d = new Date(raw);
if (Number.isNaN(d.getTime())) return '-';
return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isStockHeaderRow(parts) {
const p0 = (parts[0] || '').trim().toLowerCase();
const p1 = (parts[1] || '').trim().toLowerCase();
const p2 = (parts[2] || '').trim().toLowerCase();
const p3 = (parts[3] || '').trim().toLowerCase();
const qtyTest = parseCleanInt(p3);
return (
(p0.includes('date') || p1.includes('lot') || p2.includes('design') || p2.includes('d.no') || p2.includes('d_no')) &&
(!p3 || p3.includes('qty') || p3.includes('quantity') || p3.includes('pcs') || qtyTest === null || qtyTest <= 0)
);
}

// ============================================================================
// 1. DASHBOARD VIEW OF NO. OF CARTONS (DAILY / WEEKLY / MONTHLY)
// ============================================================================
export function CartonSummaryCard({ orders = [] }) {
const [period, setPeriod] = useState('daily'); // 'daily' | 'weekly' | 'monthly'
const [dateField, setDateField] = useState('updated'); // 'updated' | 'created'
const [stageScope, setStageScope] = useState('ALL'); // 'ALL' | 'DISPATCHED'
const [showAllPeriods, setShowAllPeriods] = useState(false);
const [expandedKey, setExpandedKey] = useState(null);

const cartonData = useMemo(() => {
const now = new Date();
const todayKey = toLocalDateKey(now);
const weekStart = getWeekStart(now);
const weekStartKey = toLocalDateKey(weekStart);
const weekEnd = new Date(weekStart);
weekEnd.setDate(weekEnd.getDate() + 6);
const weekEndKey = toLocalDateKey(weekEnd);
const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

const scoped = orders.filter(o => (stageScope === 'DISPATCHED' ? o.stage === 'Out for Dispatch' : true));
const missingCartonCount = orders.filter(
o => o.stage !== 'Party Order' && Number(o.cartons || 0) <= 0
).length;

const getDateObj = o => {
const raw = dateField === 'updated' ? (o.updated_at || o.created_at) : (o.created_at || o.updated_at);
if (!raw) return null;
const dt = new Date(raw);
return Number.isNaN(dt.getTime()) ? null : dt;
};

let today = { cartons: 0, orders: 0, pcs: 0 };
let week = { cartons: 0, orders: 0, pcs: 0 };
let month = { cartons: 0, orders: 0, pcs: 0 };
let totalAll = { cartons: 0, orders: 0, pcs: 0 };

const bucketMap = new Map();

const makeBucket = (key, label, subLabel, sortTs) => ({
key,
label,
subLabel,
sortTs,
cartons: 0,
orders: 0,
pcs: 0,
items: []
});

// Pre-seed recent periods so bars show clean continuity even on 0-carton days
if (!showAllPeriods) {
if (period === 'daily') {
for (let i = 0; i < 14; i++) {
const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
const key = toLocalDateKey(dt);
bucketMap.set(
key,
makeBucket(
key,
dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
i === 0 ? 'Today' : dt.toLocaleDateString('en-IN', { weekday: 'short' }),
dt.getTime()
)
);
}
} else if (period === 'weekly') {
for (let i = 0; i < 8; i++) {
const ws = new Date(weekStart);
ws.setDate(ws.getDate() - i * 7);
const we = new Date(ws);
we.setDate(we.getDate() + 6);
const key = toLocalDateKey(ws);
const label = `${ws.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${we.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`;
bucketMap.set(key, makeBucket(key, label, i === 0 ? 'This week' : '', ws.getTime()));
}
} else {
for (let i = 0; i < 12; i++) {
const ms = new Date(now.getFullYear(), now.getMonth() - i, 1);
const key = `${ms.getFullYear()}-${String(ms.getMonth() + 1).padStart(2, '0')}`;
bucketMap.set(
key,
makeBucket(
key,
ms.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
i === 0 ? 'This month' : '',
ms.getTime()
)
);
}
}
}

scoped.forEach(o => {
const cartons = Number(o.cartons || 0);
if (cartons <= 0) return;
const dt = getDateObj(o);
if (!dt) return;
const pcs = (o.party_order_items || []).reduce((s, it) => s + Number(it.qty || 0), 0);

const dKey = toLocalDateKey(dt);
const mKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;

totalAll.cartons += cartons;
totalAll.orders += 1;
totalAll.pcs += pcs;

if (dKey === todayKey) {
today.cartons += cartons;
today.orders += 1;
today.pcs += pcs;
}
if (dKey >= weekStartKey && dKey <= weekEndKey) {
week.cartons += cartons;
week.orders += 1;
week.pcs += pcs;
}
if (mKey === monthKey) {
month.cartons += cartons;
month.orders += 1;
month.pcs += pcs;
}

let bKey = dKey;
let bLabel = '';
let bSub = '';
let bSort = dt.getTime();

if (period === 'daily') {
bKey = dKey;
bLabel = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
bSub = dKey === todayKey ? 'Today' : dt.toLocaleDateString('en-IN', { weekday: 'short' });
bSort = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
} else if (period === 'weekly') {
const ws = getWeekStart(dt);
const we = new Date(ws);
we.setDate(we.getDate() + 6);
bKey = toLocalDateKey(ws);
bLabel = `${ws.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${we.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`;
bSub = bKey === weekStartKey ? 'This week' : '';
bSort = ws.getTime();
} else {
const ms = new Date(dt.getFullYear(), dt.getMonth(), 1);
bKey = mKey;
bLabel = ms.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
bSub = bKey === monthKey ? 'This month' : '';
bSort = ms.getTime();
}

if (!showAllPeriods && !bucketMap.has(bKey)) return;
if (!bucketMap.has(bKey)) {
bucketMap.set(bKey, makeBucket(bKey, bLabel, bSub, bSort));
}

const bucket = bucketMap.get(bKey);
bucket.cartons += cartons;
bucket.orders += 1;
bucket.pcs += pcs;
bucket.items.push({
id: o.id,
party_name: o.party_name,
agent_name: o.agent_name || '',
stage: o.stage,
cartons,
pcs,
lr_number: o.lr_number || '',
dateLabel: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
});
});

const rows = Array.from(bucketMap.values()).sort((a, b) => b.sortTs - a.sortTs);
const maxCartons = rows.reduce((m, r) => Math.max(m, r.cartons), 0);

return { today, week, month, totalAll, rows, maxCartons, missingCartonCount };
}, [orders, period, dateField, stageScope, showAllPeriods]);

function handleExportCartonsCsv() {
downloadCsv(
`mydeal-cartons-${period}.csv`,
['Period', 'Note', 'Orders / Batches', 'Pieces', 'Cartons'],
cartonData.rows.map(r => [r.label, r.subLabel, r.orders, r.pcs, r.cartons])
);
}

return (
<div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2">
<div>
<h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
<Package className="w-4 h-4 text-[#0097A7]" /> Carton Tracker (Daily / Weekly / Monthly)
</h3>
<p className="text-[11px] text-slate-500 mt-0.5">
Total tracked: <strong>{cartonData.totalAll.cartons.toLocaleString('en-IN')} cartons</strong> across {cartonData.totalAll.orders} order(s)/batch(es)
</p>
</div>

<button
type="button"
onClick={handleExportCartonsCsv}
className="px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-[11px] font-bold flex items-center gap-1"
>
<Download className="w-3.5 h-3.5" /> CSV
</button>
</div>

{/* Summary Cards: Today / Week / Month */}
<div className="grid grid-cols-3 gap-2.5">
<div className="rounded-xl bg-sky-50 border border-sky-100 p-3">
<p className="text-[10px] font-bold text-[#0097A7] uppercase">Today</p>
<p className="text-xl font-extrabold text-slate-900 mt-0.5">{cartonData.today.cartons}</p>
<p className="text-[10px] text-slate-500">{cartonData.today.orders} batch • {cartonData.today.pcs} pcs</p>
</div>
<div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3">
<p className="text-[10px] font-bold text-emerald-700 uppercase">This Week</p>
<p className="text-xl font-extrabold text-slate-900 mt-0.5">{cartonData.week.cartons}</p>
<p className="text-[10px] text-slate-500">{cartonData.week.orders} batch • {cartonData.week.pcs} pcs</p>
</div>
<div className="rounded-xl bg-pink-50 border border-pink-100 p-3">
<p className="text-[10px] font-bold text-[#D81B60] uppercase">This Month</p>
<p className="text-xl font-extrabold text-slate-900 mt-0.5">{cartonData.month.cartons}</p>
<p className="text-[10px] text-slate-500">{cartonData.month.orders} batch • {cartonData.month.pcs} pcs</p>
</div>
</div>

{/* Filters & Period Tabs */}
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex bg-slate-100 p-1 rounded-xl">
{[
{ id: 'daily', label: 'Daily' },
{ id: 'weekly', label: 'Weekly' },
{ id: 'monthly', label: 'Monthly' }
].map(t => (
<button
key={t.id}
type="button"
onClick={() => { setPeriod(t.id); setExpandedKey(null); }}
className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
period === t.id ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'
}`}
>
{t.label}
</button>
))}
</div>

<div className="flex flex-wrap items-center gap-1.5">
<select
value={dateField}
onChange={e => setDateField(e.target.value)}
className="text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5"
>
<option value="updated">By Packed / Updated Date</option>
<option value="created">By Order Created Date</option>
</select>
<select
value={stageScope}
onChange={e => setStageScope(e.target.value)}
className="text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5"
>
<option value="ALL">All Stages (Cartons &gt; 0)</option>
<option value="DISPATCHED">Out for Dispatch Only</option>
</select>
<button
type="button"
onClick={() => setShowAllPeriods(v => !v)}
className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
showAllPeriods ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'
}`}
>
{showAllPeriods ? 'All Dates' : period === 'daily' ? 'Last 14d' : period === 'weekly' ? 'Last 8w' : 'Last 12m'}
</button>
</div>
</div>

{cartonData.missingCartonCount > 0 && (
<p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
Note: {cartonData.missingCartonCount} order(s)/batch(es) in Carton Packaging+ still have 0 cartons entered — update their carton count in Dispatch → Edit.
</p>
)}

{/* Breakdown Rows */}
<div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
{cartonData.rows.length === 0 ? (
<p className="text-xs text-slate-400 text-center py-8">
No cartons recorded for this filter yet.
</p>
) : (
cartonData.rows.map(row => {
const pct = cartonData.maxCartons > 0 ? Math.round((row.cartons / cartonData.maxCartons) * 100) : 0;
const isExp = expandedKey === row.key;
const canExpand = row.items.length > 0;
return (
<div key={row.key}>
<button
type="button"
disabled={!canExpand}
onClick={() => setExpandedKey(isExp ? null : row.key)}
className={`w-full px-3 py-2.5 flex items-center gap-3 text-left transition ${canExpand ? 'hover:bg-slate-50 cursor-pointer' : 'cursor-default'}`}
>
<div className="w-28 sm:w-36 shrink-0">
<p className="text-xs font-bold text-slate-800">{row.label}</p>
{row.subLabel && <p className="text-[10px] text-slate-400">{row.subLabel}</p>}
</div>
<div className="flex-1 min-w-0">
<div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
<div
className={`h-full rounded-full transition-all ${row.cartons > 0 ? 'bg-gradient-to-r from-[#0097A7] to-[#D81B60]' : 'bg-transparent'}`}
style={{ width: `${row.cartons > 0 ? Math.max(4, pct) : 0}%` }}
/>
</div>
</div>
<div className="w-24 text-right shrink-0">
<p className={`text-xs font-extrabold ${row.cartons > 0 ? 'text-slate-900' : 'text-slate-300'}`}>
{row.cartons} ctn
</p>
{row.orders > 0 && (
<p className="text-[10px] text-slate-400">{row.orders} • {row.pcs} pcs</p>
)}
</div>
<div className="w-4 shrink-0 text-slate-400">
{canExpand ? (isExp ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />) : null}
</div>
</button>

{isExp && row.items.length > 0 && (
<div className="bg-slate-50 px-3 py-2 space-y-1.5 border-t border-slate-100">
{row.items.map(it => (
<div key={it.id} className="flex justify-between items-center text-[11px] bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/70 gap-2">
<div className="min-w-0">
<p className="font-bold text-slate-800 truncate">
{it.party_name}{it.agent_name ? ` (${it.agent_name})` : ''}
</p>
<p className="text-[10px] text-slate-500">
{it.dateLabel} • {it.stage}{it.lr_number ? ` • LR: ${it.lr_number}` : ''}
</p>
</div>
<span className="font-extrabold text-[#0097A7] shrink-0">
{it.cartons} ctn <span className="font-normal text-slate-400">({it.pcs} pcs)</span>
</span>
</div>
))}
</div>
)}
</div>
);
})
)}
</div>
</div>
);
}

// ============================================================================
// 2. DESIGN STOCK UPDATE (DATE / LOT NO / D.NO / QTY) + HISTORY LOG
// ============================================================================
export function StockUpdatePanel({ products = [], lots = [], onDataChanged }) {
const [entryMode, setEntryMode] = useState('single'); // 'single' | 'bulk'
const [form, setForm] = useState({
date: getTodayDateInput(),
lot_no: '',
d_no: '',
qty: '',
vendor: '',
notes: ''
});
const [submitting, setSubmitting] = useState(false);
const [statusMsg, setStatusMsg] = useState('');
const [errorMsg, setErrorMsg] = useState('');

// Bulk paste states
const [bulkText, setBulkText] = useState('');

// Log filters
const [logSearch, setLogSearch] = useState('');
const [logDatePreset, setLogDatePreset] = useState('ALL'); // 'ALL' | 'TODAY' | '7D' | 'MONTH' | 'CUSTOM'
const [logFrom, setLogFrom] = useState('');
const [logTo, setLogTo] = useState('');
const [logVisible, setLogVisible] = useState(50);

const productLookup = useMemo(() => {
const map = new Map();
products.forEach(p => map.set(String(p.d_no).trim().toLowerCase(), p));
return map;
}, [products]);

const singleMatchedProduct = useMemo(() => {
const k = form.d_no.trim().toLowerCase();
return k ? productLookup.get(k) || null : null;
}, [form.d_no, productLookup]);

const parsedBulk = useMemo(() => {
const rows = [];
const skipped = [];
const missingDNos = new Set();

bulkText.split(/\r?\n/).forEach((rawLine, idx) => {
if (!rawLine.trim()) return;
const parts = splitDataLine(rawLine);
if (isStockHeaderRow(parts)) return;

if (parts.length < 4) {
skipped.push({ line: idx + 1, reason: 'Expected 4 columns: Date | Lot No | D.NO | Qty' });
return;
}

const dateKey = parseFlexibleDate(parts[0]);
const lot_no = (parts[1] || '').trim();
const rawDNo = (parts[2] || '').trim();
const qty = parseCleanInt(parts[3]);

if (!dateKey) {
skipped.push({ line: idx + 1, reason: `Invalid date "${parts[0]}"` });
return;
}
if (!lot_no || !rawDNo || qty === null || qty <= 0) {
skipped.push({ line: idx + 1, reason: 'Missing Lot No, D.NO, or valid Qty > 0' });
return;
}

const existing = productLookup.get(rawDNo.toLowerCase());
const d_no = existing ? existing.d_no : rawDNo;
if (!existing) missingDNos.add(d_no);

rows.push({
dateKey,
lot_no,
d_no,
qty,
vendor: (parts[4] || '').trim(),
notes: (parts[5] || '').trim(),
exists: !!existing,
currentStock: Number(existing?.ready_stock || 0)
});
});

const totalQty = rows.reduce((s, r) => s + r.qty, 0);
return { rows, skipped, missingDNos: Array.from(missingDNos), totalQty };
}, [bulkText, productLookup]);

async function applyFreshStockDeltas(deltaObj) {
const entries = Object.entries(deltaObj).filter(([, d]) => Number(d) !== 0);
if (entries.length === 0) return;

const dNos = entries.map(([dNo]) => dNo);
const freshMap = {};
for (let i = 0; i < dNos.length; i += 100) {
const chunk = dNos.slice(i, i + 100);
const { data, error } = await supabase
.from('products')
.select('d_no, ready_stock')
.in('d_no', chunk);
if (error) throw error;
(data || []).forEach(p => { freshMap[p.d_no] = Number(p.ready_stock || 0); });
}

for (const [dNo, delta] of entries) {
const curr = freshMap[dNo] ?? 0;
const next = Math.max(0, curr + Number(delta));
const { error } = await supabase
.from('products')
.update({ ready_stock: next })
.eq('d_no', dNo);
if (error) throw error;
}
}

async function handleSingleSubmit(e) {
e.preventDefault();
if (submitting) return;
setErrorMsg('');
setStatusMsg('');

const lot_no = form.lot_no.trim();
const rawDNo = form.d_no.trim();
const qty = parseCleanInt(form.qty);
if (!form.date || !lot_no || !rawDNo || !qty || qty <= 0) {
setErrorMsg('Enter Date, Lot No, D.NO, and Qty greater than 0.');
return;
}

setSubmitting(true);
try {
const existing = productLookup.get(rawDNo.toLowerCase());
const resolvedDNo = existing ? existing.d_no : rawDNo;

if (!existing) {
const { error: prodErr } = await supabase
.from('products')
.upsert([{ d_no: resolvedDNo, name: `Design ${resolvedDNo}`, size_set: '', ready_stock: 0 }], {
onConflict: 'd_no',
ignoreDuplicates: true
});
if (prodErr) throw prodErr;
}

const isoDate = dateInputToIso(form.date);
const { error: lotErr } = await supabase.from('production_lots').insert([{
lot_no,
d_no: resolvedDNo,
qty,
vendor: form.vendor.trim(),
notes: form.notes.trim() || 'Direct Stock Update',
stage: 'Ready Stock',
created_at: isoDate,
updated_at: isoDate
}]);
if (lotErr) throw lotErr;

await applyFreshStockDeltas({ [resolvedDNo]: qty });
if (onDataChanged) await onDataChanged();

setStatusMsg(`Added +${qty} pcs to D.NO ${resolvedDNo} (Lot ${lot_no} • ${formatShortDate(isoDate)}).`);
setForm(prev => ({ ...prev, lot_no: '', d_no: '', qty: '', notes: '' }));
} catch (err) {
setErrorMsg(err?.message || 'Could not update stock.');
} finally {
setSubmitting(false);
}
}

async function handleBulkFile(e) {
const file = e.target.files?.[0];
if (!file) return;
try {
const text = await file.text();
setBulkText(text);
setStatusMsg('');
setErrorMsg('');
} catch {
setErrorMsg('Could not read file. Try copy-pasting directly from Excel.');
}
e.target.value = '';
}

async function handleBulkImport() {
if (parsedBulk.rows.length === 0 || submitting) return;
setSubmitting(true);
setErrorMsg('');
setStatusMsg('Saving stock updates...');

try {
if (parsedBulk.missingDNos.length > 0) {
const stubs = parsedBulk.missingDNos.map(d_no => ({
d_no,
name: `Design ${d_no}`,
size_set: '',
ready_stock: 0
}));
for (let i = 0; i < stubs.length; i += 200) {
const { error: prodErr } = await supabase
.from('products')
.upsert(stubs.slice(i, i + 200), { onConflict: 'd_no', ignoreDuplicates: true });
if (prodErr) throw prodErr;
}
}

const deltaObj = {};
let okCount = 0;
let okQty = 0;
const failed = [];

for (const r of parsedBulk.rows) {
const isoDate = dateInputToIso(r.dateKey);
const { error: insErr } = await supabase.from('production_lots').insert([{
lot_no: r.lot_no,
d_no: r.d_no,
qty: r.qty,
vendor: r.vendor,
notes: r.notes || 'Direct Stock Update (Bulk)',
stage: 'Ready Stock',
created_at: isoDate,
updated_at: isoDate
}]);
if (insErr) {
failed.push(`${r.lot_no} / D.NO ${r.d_no}: ${insErr.message}`);
continue;
}
deltaObj[r.d_no] = (deltaObj[r.d_no] || 0) + r.qty;
okCount++;
okQty += r.qty;
}

if (okCount > 0) {
await applyFreshStockDeltas(deltaObj);
}
if (onDataChanged) await onDataChanged();

if (failed.length === 0) {
setStatusMsg(`Done! ${okCount} stock update(s) logged (+${okQty.toLocaleString('en-IN')} pcs added to Ready Stock).`);
setBulkText('');
} else {
setStatusMsg(`Partial import: ${okCount} of ${parsedBulk.rows.length} rows saved (+${okQty} pcs).`);
setErrorMsg(`${failed.length} row(s) failed. First: ${failed[0]}`);
}
} catch (err) {
setErrorMsg(err?.message || 'Unexpected error during bulk stock update.');
} finally {
setSubmitting(false);
}
}

async function handleDeleteEntry(entry) {
if (!window.confirm(`Delete stock entry Lot ${entry.lot_no} (D.NO ${entry.d_no}, +${entry.qty} pcs)?`)) return;
const subtract = window.confirm(
`Click OK to also subtract ${entry.qty} pcs back from D.NO ${entry.d_no} Ready Stock, or Cancel to leave stock unchanged.`
);
setErrorMsg('');
setStatusMsg('');
try {
const { error } = await supabase.from('production_lots').delete().eq('id', entry.id);
if (error) throw error;
if (subtract) {
await applyFreshStockDeltas({ [entry.d_no]: -Number(entry.qty) });
}
if (onDataChanged) await onDataChanged();
setStatusMsg(`Deleted Lot ${entry.lot_no} (D.NO ${entry.d_no})${subtract ? ` and subtracted ${entry.qty} pcs.` : '.'}`);
} catch (err) {
setErrorMsg(err?.message || 'Could not delete stock entry.');
}
}

const readyLogs = useMemo(() => {
const now = new Date();
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
const startOf7d = startOfToday - 6 * 24 * 60 * 60 * 1000;
const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
const fromTs = logFrom ? new Date(`${logFrom}T00:00:00`).getTime() : null;
const toTs = logTo ? new Date(`${logTo}T23:59:59.999`).getTime() : null;
const q = logSearch.trim().toLowerCase();

const filtered = lots
.filter(l => l.stage === 'Ready Stock')
.map(l => {
const rawDate = l.updated_at || l.created_at;
const ts = rawDate ? new Date(rawDate).getTime() : 0;
return { ...l, rawDate, ts };
})
.filter(l => {
if (logDatePreset === 'TODAY' && l.ts < startOfToday) return false;
if (logDatePreset === '7D' && l.ts < startOf7d) return false;
if (logDatePreset === 'MONTH' && l.ts < startOfMonth) return false;
if (logDatePreset === 'CUSTOM') {
if (fromTs !== null && l.ts < fromTs) return false;
if (toTs !== null && l.ts > toTs) return false;
}
if (q) {
return (
String(l.lot_no || '').toLowerCase().includes(q) ||
String(l.d_no || '').toLowerCase().includes(q) ||
String(l.vendor || '').toLowerCase().includes(q) ||
String(l.notes || '').toLowerCase().includes(q)
);
}
return true;
})
.sort((a, b) => b.ts - a.ts);

const uniqueDNos = new Set(filtered.map(r => String(r.d_no).toLowerCase()));
const uniqueLots = new Set(filtered.map(r => String(r.lot_no).toLowerCase()));
const totalQty = filtered.reduce((s, r) => s + Number(r.qty || 0), 0);

return { rows: filtered, totalQty, uniqueDNos: uniqueDNos.size, uniqueLots: uniqueLots.size };
}, [lots, logSearch, logDatePreset, logFrom, logTo]);

function handleExportLogCsv() {
downloadCsv(
'mydeal-design-stock-updates.csv',
['Date', 'Lot No', 'D.NO', 'Qty (pcs)', 'Vendor / Master', 'Notes'],
readyLogs.rows.map(r => [formatShortDate(r.rawDate), r.lot_no, r.d_no, r.qty, r.vendor || '', r.notes || ''])
);
}

return (
<div className="space-y-4">
<datalist id="stock-update-dno-list">
{products.map(p => (
<option key={p.d_no} value={p.d_no}>
{p.name ? `${p.name} (Stk: ${p.ready_stock})` : `Stk: ${p.ready_stock}`}
</option>
))}
</datalist>

{/* Entry Card */}
<div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
<div className="flex flex-wrap items-center justify-between gap-2">
<div>
<h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
<Calendar className="w-4 h-4 text-[#0097A7]" /> Design Stock Update (Date / Lot No / D.NO / Qty)
</h3>
<p className="text-[11px] text-slate-500 mt-0.5">
Adds directly to <strong>Ready Stock</strong> and logs the entry under <strong>Ready Stock</strong> lots for Report #3.
</p>
</div>
<div className="flex bg-slate-100 p-1 rounded-xl">
<button
type="button"
onClick={() => { setEntryMode('single'); setStatusMsg(''); setErrorMsg(''); }}
className={`px-3 py-1 rounded-lg text-xs font-bold ${entryMode === 'single' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'}`}
>
Single Entry
</button>
<button
type="button"
onClick={() => { setEntryMode('bulk'); setStatusMsg(''); setErrorMsg(''); }}
className={`px-3 py-1 rounded-lg text-xs font-bold ${entryMode === 'bulk' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'}`}
>
Bulk Paste (Excel)
</button>
</div>
</div>

{entryMode === 'single' ? (
<form onSubmit={handleSingleSubmit} className="space-y-3">
<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Date *</label>
<input
type="date"
required
value={form.date}
onChange={e => setForm({ ...form, date: e.target.value })}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs bg-white"
/>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Lot No *</label>
<input
required
placeholder="e.g. L-205"
value={form.lot_no}
onChange={e => setForm({ ...form, lot_no: e.target.value })}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs"
/>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Design No (D.NO) *</label>
<input
required
list="stock-update-dno-list"
placeholder="e.g. 2383"
value={form.d_no}
onChange={e => setForm({ ...form, d_no: e.target.value })}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs"
/>
</div>
<div>
<label className="block text-[11px] font-bold text-slate-600 mb-1">Qty (pcs) *</label>
<input
required
type="number"
min="1"
placeholder="e.g. 120"
value={form.qty}
onChange={e => setForm({ ...form, qty: e.target.value })}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-bold"
/>
</div>
</div>

<div className="grid sm:grid-cols-2 gap-2.5">
<input
placeholder="Karigar / Vendor (optional)"
value={form.vendor}
onChange={e => setForm({ ...form, vendor: e.target.value })}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs"
/>
<input
placeholder="Notes (optional, e.g. Opening Stock / Fresh Lot)"
value={form.notes}
onChange={e => setForm({ ...form, notes: e.target.value })}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs"
/>
</div>

{form.d_no.trim() && (
<div className="text-[11px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap justify-between gap-2">
{singleMatchedProduct ? (
<span>
<strong>D.NO {singleMatchedProduct.d_no}</strong> ({singleMatchedProduct.name}) • Current Stock:{' '}
<strong className="text-emerald-700">{singleMatchedProduct.ready_stock} pcs</strong>
</span>
) : (
<span className="text-amber-700 font-semibold">
D.NO {form.d_no.trim()} is new — will be auto-added to Rate List (₹0 rate) and stock updated.
</span>
)}
{parseCleanInt(form.qty) > 0 && (
<span className="font-bold text-[#0097A7]">
New Stock: {(Number(singleMatchedProduct?.ready_stock || 0) + parseCleanInt(form.qty)).toLocaleString('en-IN')} pcs
</span>
)}
</div>
)}

<button
type="submit"
disabled={submitting}
className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0097A7] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
>
<Plus className="w-4 h-4" /> {submitting ? 'Updating Stock...' : 'Add Stock Update'}
</button>
</form>
) : (
<div className="space-y-3">
<div className="flex flex-wrap items-center justify-between gap-2">
<p className="text-xs text-slate-600">
Paste columns: <code>Date | Lot No | D.NO | Qty</code> (optional: <code>Vendor | Notes</code>). Supports <code>DD/MM/YYYY</code> or <code>YYYY-MM-DD</code>.
</p>
<label className="text-[11px] font-bold text-[#0097A7] cursor-pointer flex items-center gap-1 hover:underline">
<Upload className="w-3.5 h-3.5" /> Load .CSV
<input type="file" accept=".csv,.tsv,.txt" onChange={handleBulkFile} className="hidden" />
</label>
</div>

<textarea
rows={5}
value={bulkText}
onChange={e => { setBulkText(e.target.value); setStatusMsg(''); setErrorMsg(''); }}
placeholder={"Date\tLot No\tD.NO\tQty\n29/12/2026\tL-205\t2383\t120\n29/12/2026\tL-206\t2489\t60"}
className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-mono"
/>

{bulkText.trim() && (
<div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-[11px]">
<p className="font-bold text-slate-800">
Preview: {parsedBulk.rows.length} valid row(s) • +{parsedBulk.totalQty.toLocaleString('en-IN')} pcs total
{parsedBulk.missingDNos.length > 0 && (
<span className="text-amber-700 font-semibold"> • {parsedBulk.missingDNos.length} new D.NO(s) will be auto-added</span>
)}
</p>
{parsedBulk.skipped.length > 0 && (
<p className="text-red-600">
Skipped {parsedBulk.skipped.length} row(s) (first at line {parsedBulk.skipped[0].line}: {parsedBulk.skipped[0].reason}).
</p>
)}
{parsedBulk.rows.length > 0 && (
<div className="max-h-36 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
{parsedBulk.rows.slice(0, 30).map((r, i) => (
<div key={i} className="px-2.5 py-1.5 flex justify-between gap-2">
<span>
<strong>{r.dateKey}</strong> • Lot {r.lot_no} • D.NO {r.d_no}
</span>
<span className="font-bold text-emerald-700">
+{r.qty} pcs <span className="font-normal text-slate-400">({r.currentStock}→{r.currentStock + r.qty})</span>
</span>
</div>
))}
</div>
)}
</div>
)}

<button
type="button"
disabled={submitting || parsedBulk.rows.length === 0}
onClick={handleBulkImport}
className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#D81B60] text-white text-xs font-bold disabled:opacity-50"
>
{submitting ? 'Importing...' : `Import ${parsedBulk.rows.length || ''} Stock Update(s)`}
</button>
</div>
)}

{statusMsg && (
<p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2">
<CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}
</p>
)}
{errorMsg && (
<p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-center gap-2">
<AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
</p>
)}
</div>

{/* History Log KPIs + Filters */}
<div className="grid grid-cols-3 gap-2.5">
<div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[10px] text-slate-500 font-medium">Stock Updates</p>
<p className="text-xl font-extrabold text-slate-900 mt-0.5">{readyLogs.rows.length}</p>
<p className="text-[10px] text-slate-400">{readyLogs.uniqueLots} lot(s)</p>
</div>
<div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[10px] text-slate-500 font-medium">Qty Added</p>
<p className="text-xl font-extrabold text-emerald-600 mt-0.5">+{readyLogs.totalQty.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">pieces inward</p>
</div>
<div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[10px] text-slate-500 font-medium">Unique Designs</p>
<p className="text-xl font-extrabold text-[#0097A7] mt-0.5">{readyLogs.uniqueDNos}</p>
<p className="text-[10px] text-slate-400">updated</p>
</div>
</div>

<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap items-center gap-2">
<select
value={logDatePreset}
onChange={e => { setLogDatePreset(e.target.value); setLogVisible(50); }}
className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5"
>
<option value="ALL">Date: All Time</option>
<option value="TODAY">Date: Today</option>
<option value="7D">Date: Last 7 Days</option>
<option value="MONTH">Date: This Month</option>
<option value="CUSTOM">Date: Custom Range</option>
</select>
{logDatePreset === 'CUSTOM' && (
<div className="flex items-center gap-1.5">
<input type="date" value={logFrom} onChange={e => setLogFrom(e.target.value)} className="text-xs border border-slate-200 rounded-xl px-2 py-1.5" />
<span className="text-[11px] text-slate-400">to</span>
<input type="date" value={logTo} onChange={e => setLogTo(e.target.value)} className="text-xs border border-slate-200 rounded-xl px-2 py-1.5" />
</div>
)}
</div>

<div className="flex items-center gap-2">
<div className="relative">
<Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
<input
value={logSearch}
onChange={e => { setLogSearch(e.target.value); setLogVisible(50); }}
placeholder="Search Lot, D.NO..."
className="pl-8 pr-6 py-1.5 border border-slate-200 rounded-xl text-xs w-40 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
{logSearch && (
<button type="button" onClick={() => setLogSearch('')} className="absolute right-2 top-2 text-slate-400">
<X className="w-3.5 h-3.5" />
</button>
)}
</div>
<button
type="button"
onClick={handleExportLogCsv}
className="px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1"
>
<Download className="w-3.5 h-3.5" /> CSV
</button>
</div>
</div>

{/* History Log Table */}
<div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">Date</th>
<th className="p-3 font-bold">Lot No</th>
<th className="p-3 font-bold">D.NO</th>
<th className="p-3 font-bold text-right">Qty</th>
<th className="p-3 font-bold">Vendor / Notes</th>
<th className="p-3 font-bold text-right">Del</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{readyLogs.rows.slice(0, logVisible).map(r => (
<tr key={r.id} className="hover:bg-slate-50">
<td className="p-3 text-slate-600 whitespace-nowrap">{formatShortDate(r.rawDate)}</td>
<td className="p-3 font-bold text-slate-800">{r.lot_no}</td>
<td className="p-3 font-bold text-[#0097A7]">D.NO {r.d_no}</td>
<td className="p-3 text-right font-extrabold text-emerald-700 whitespace-nowrap">+{r.qty} pcs</td>
<td className="p-3 text-[11px] text-slate-500">
{[r.vendor, r.notes].filter(Boolean).join(' • ') || '-'}
</td>
<td className="p-3 text-right">
<button
type="button"
onClick={() => handleDeleteEntry(r)}
className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
title="Delete Entry"
>
<Trash2 className="w-3.5 h-3.5" />
</button>
</td>
</tr>
))}
{readyLogs.rows.length === 0 && (
<tr>
<td colSpan={6} className="p-8 text-center text-slate-400">
No stock updates logged yet. Use the form above to add stock by Date / Lot No / D.NO / Qty.
</td>
</tr>
)}
</tbody>
</table>
</div>

{readyLogs.rows.length > logVisible && (
<div className="flex justify-center">
<button
type="button"
onClick={() => setLogVisible(v => v + 50)}
className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700"
>
Show 50 more ({readyLogs.rows.length - logVisible} left)
</button>
</div>
)}
</div>
);
}
