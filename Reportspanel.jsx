import React, { useState, useMemo } from 'react';
import {
Search, Users, Package, IndianRupee, Download,
ArrowLeft, ChevronDown, ChevronUp, X
} from 'lucide-react';

function extractLocation(notes) {
if (!notes) return '';
const match = String(notes).match(/Location:\s*([^•]+)/i);
return match ? match[1].trim() : '';
}

function compareDNo(a, b) {
return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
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

function getOrderTimestamp(order) {
const raw = order?.created_at || order?.updated_at;
if (!raw) return 0;
const ts = new Date(raw).getTime();
return Number.isFinite(ts) ? ts : 0;
}

function formatShortDate(raw) {
if (!raw) return '-';
const d = new Date(raw);
if (Number.isNaN(d.getTime())) return '-';
return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatINR(value) {
return `₹${Math.round(Number(value || 0)).toLocaleString('en-IN')}`;
}

export default function ReportsPanel({ orders = [], rates = {} }) {
// 'summary' = #1 Party/Agent wise, 'individual' = #2 Individual Party Sale
const [reportTab, setReportTab] = useState('summary');
const [groupMode, setGroupMode] = useState('party'); // 'party' | 'agent'

// Shared filters
const [stageScope, setStageScope] = useState('ALL'); // 'ALL' | 'PACKED_PLUS' | 'DISPATCHED' | 'PENDING'
const [datePreset, setDatePreset] = useState('ALL'); // 'ALL' | 'TODAY' | '7D' | 'MONTH' | 'CUSTOM'
const [customFrom, setCustomFrom] = useState('');
const [customTo, setCustomTo] = useState('');

// Report #1 controls
const [searchText, setSearchText] = useState('');
const [agentFilterKey, setAgentFilterKey] = useState('ALL');
const [sortBy, setSortBy] = useState('VALUE'); // 'VALUE' | 'PCS' | 'ORDERS' | 'NAME'

// Report #2 controls
const [selectedPartyKey, setSelectedPartyKey] = useState('');
const [partyPickerInput, setPartyPickerInput] = useState('');
const [partySubView, setPartySubView] = useState('orders'); // 'orders' | 'designs'
const [partyDesignSort, setPartyDesignSort] = useState('DNO'); // 'DNO' | 'VALUE' | 'PCS'
const [expandedOrderIds, setExpandedOrderIds] = useState({});

// Case-insensitive rate lookup
const rateLookup = useMemo(() => {
const map = new Map();
Object.entries(rates || {}).forEach(([dNo, rate]) => {
map.set(String(dNo).trim().toLowerCase(), Number(rate || 0));
});
return map;
}, [rates]);

const getRate = dNo => rateLookup.get(String(dNo || '').trim().toLowerCase()) || 0;

// Agent options from all orders
const agentOptions = useMemo(() => {
const map = new Map();
orders.forEach(o => {
const clean = (o.agent_name || '').trim();
const key = clean ? clean.toLowerCase() : '__direct__';
if (!map.has(key)) {
map.set(key, { key, label: clean || 'Direct / No Agent' });
}
});
return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
}, [orders]);

// All party options for Individual Party Sale selector
const partyOptions = useMemo(() => {
const map = new Map();
orders.forEach(o => {
const clean = (o.party_name || '').trim();
if (!clean) return;
const key = clean.toLowerCase();
if (!map.has(key)) {
map.set(key, { key, label: clean });
}
});
return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
}, [orders]);

// Apply stage + date filters
const scopedOrders = useMemo(() => {
const now = new Date();
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
const startOf7Days = startOfToday - 6 * 24 * 60 * 60 * 1000;
const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
const fromTs = customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : null;
const toTs = customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : null;

return orders.filter(o => {
if (stageScope === 'DISPATCHED' && o.stage !== 'Out for Dispatch') return false;
if (stageScope === 'PACKED_PLUS' && o.stage === 'Party Order') return false;
if (stageScope === 'PENDING' && o.stage !== 'Party Order') return false;

if (datePreset !== 'ALL') {
const ts = getOrderTimestamp(o);
if (!ts) return false;
if (datePreset === 'TODAY' && ts < startOfToday) return false;
if (datePreset === '7D' && ts < startOf7Days) return false;
if (datePreset === 'MONTH' && ts < startOfMonth) return false;
if (datePreset === 'CUSTOM') {
if (fromTs !== null && ts < fromTs) return false;
if (toTs !== null && ts > toTs) return false;
}
}
return true;
});
}, [orders, stageScope, datePreset, customFrom, customTo]);

function summarizeOrder(o) {
const items = o.party_order_items || [];
let pcs = 0;
let value = 0;
const unrated = [];
items.forEach(it => {
const q = Number(it.qty || 0);
const r = getRate(it.d_no);
pcs += q;
value += q * r;
if (r <= 0 && q > 0) unrated.push(String(it.d_no).trim());
});
return {
pcs,
value,
unrated,
cartons: Number(o.cartons || 0),
isPending: o.stage === 'Party Order',
isDispatched: o.stage === 'Out for Dispatch',
isPacked: o.stage !== 'Party Order' && o.stage !== 'Out for Dispatch'
};
}

// Report #1A: Party-wise Sale
const partyWiseRows = useMemo(() => {
const map = new Map();
scopedOrders.forEach(o => {
const agentClean = (o.agent_name || '').trim();
const aKey = agentClean ? agentClean.toLowerCase() : '__direct__';
if (agentFilterKey !== 'ALL' && aKey !== agentFilterKey) return;

const partyClean = (o.party_name || '').trim() || 'Unknown Party';
const pKey = partyClean.toLowerCase();
if (!map.has(pKey)) {
map.set(pKey, {
key: pKey,
name: partyClean,
agents: new Set(),
locations: new Set(),
designs: new Set(),
unratedDesigns: new Set(),
ordersCount: 0,
totalPcs: 0,
pendingPcs: 0,
packedPcs: 0,
dispatchedPcs: 0,
cartons: 0,
totalValue: 0
});
}

const row = map.get(pKey);
const sum = summarizeOrder(o);
if (agentClean) row.agents.add(agentClean);
const loc = extractLocation(o.notes);
if (loc) row.locations.add(loc);
(o.party_order_items || []).forEach(it => row.designs.add(String(it.d_no).trim()));
sum.unrated.forEach(d => row.unratedDesigns.add(d));

row.ordersCount += 1;
row.totalPcs += sum.pcs;
if (sum.isPending) row.pendingPcs += sum.pcs;
else if (sum.isDispatched) row.dispatchedPcs += sum.pcs;
else row.packedPcs += sum.pcs;
row.cartons += sum.cartons;
row.totalValue += sum.value;
});

const q = searchText.trim().toLowerCase();
const list = Array.from(map.values())
.map(r => ({
...r,
agentsText: r.agents.size > 0 ? Array.from(r.agents).join(', ') : 'Direct',
locationText: Array.from(r.locations).join(', '),
designsCount: r.designs.size,
unratedCount: r.unratedDesigns.size
}))
.filter(r => {
if (!q) return true;
return (
r.name.toLowerCase().includes(q) ||
r.agentsText.toLowerCase().includes(q) ||
r.locationText.toLowerCase().includes(q)
);
});

list.sort((a, b) => {
if (sortBy === 'PCS') return b.totalPcs - a.totalPcs;
if (sortBy === 'ORDERS') return b.ordersCount - a.ordersCount;
if (sortBy === 'NAME') return a.name.localeCompare(b.name);
return b.totalValue - a.totalValue || b.totalPcs - a.totalPcs;
});

return list;
}, [scopedOrders, agentFilterKey, searchText, sortBy, rateLookup]);

// Report #1B: Agent-wise Sale
const agentWiseRows = useMemo(() => {
const map = new Map();
scopedOrders.forEach(o => {
const agentClean = (o.agent_name || '').trim();
const aKey = agentClean ? agentClean.toLowerCase() : '__direct__';
const label = agentClean || 'Direct / No Agent';
if (!map.has(aKey)) {
map.set(aKey, {
key: aKey,
name: label,
parties: new Set(),
unratedDesigns: new Set(),
ordersCount: 0,
totalPcs: 0,
pendingPcs: 0,
packedPcs: 0,
dispatchedPcs: 0,
cartons: 0,
totalValue: 0
});
}

const row = map.get(aKey);
const sum = summarizeOrder(o);
const partyClean = (o.party_name || '').trim().toLowerCase();
if (partyClean) row.parties.add(partyClean);
sum.unrated.forEach(d => row.unratedDesigns.add(d));

row.ordersCount += 1;
row.totalPcs += sum.pcs;
if (sum.isPending) row.pendingPcs += sum.pcs;
else if (sum.isDispatched) row.dispatchedPcs += sum.pcs;
else row.packedPcs += sum.pcs;
row.cartons += sum.cartons;
row.totalValue += sum.value;
});

const q = searchText.trim().toLowerCase();
const list = Array.from(map.values())
.map(r => ({
...r,
partiesCount: r.parties.size,
unratedCount: r.unratedDesigns.size
}))
.filter(r => !q || r.name.toLowerCase().includes(q));

list.sort((a, b) => {
if (sortBy === 'PCS') return b.totalPcs - a.totalPcs;
if (sortBy === 'ORDERS') return b.ordersCount - a.ordersCount;
if (sortBy === 'NAME') return a.name.localeCompare(b.name);
return b.totalValue - a.totalValue || b.totalPcs - a.totalPcs;
});

return list;
}, [scopedOrders, searchText, sortBy, rateLookup]);

const summaryTotals = useMemo(() => {
const active = groupMode === 'party' ? partyWiseRows : agentWiseRows;
return active.reduce(
(acc, r) => ({
groups: acc.groups + 1,
orders: acc.orders + r.ordersCount,
pcs: acc.pcs + r.totalPcs,
pendingPcs: acc.pendingPcs + r.pendingPcs,
packedPcs: acc.packedPcs + r.packedPcs,
dispatchedPcs: acc.dispatchedPcs + r.dispatchedPcs,
cartons: acc.cartons + r.cartons,
value: acc.value + r.totalValue
}),
{ groups: 0, orders: 0, pcs: 0, pendingPcs: 0, packedPcs: 0, dispatchedPcs: 0, cartons: 0, value: 0 }
);
}, [groupMode, partyWiseRows, agentWiseRows]);

// Report #2: Individual Party Sale
const individualPartyData = useMemo(() => {
if (!selectedPartyKey) return null;
const matched = scopedOrders
.filter(o => (o.party_name || '').trim().toLowerCase() === selectedPartyKey)
.sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));

const fallbackName = partyOptions.find(p => p.key === selectedPartyKey)?.label || selectedPartyKey;
const agents = new Set();
const locations = new Set();
const designMap = new Map();
const unratedDesigns = new Set();

let totalPcs = 0;
let pendingPcs = 0;
let packedPcs = 0;
let dispatchedPcs = 0;
let cartons = 0;
let totalValue = 0;

const orderList = matched.map(o => {
const cleanAgent = (o.agent_name || '').trim();
if (cleanAgent) agents.add(cleanAgent);
const loc = extractLocation(o.notes);
if (loc) locations.add(loc);

const sum = summarizeOrder(o);
totalPcs += sum.pcs;
if (sum.isPending) pendingPcs += sum.pcs;
else if (sum.isDispatched) dispatchedPcs += sum.pcs;
else packedPcs += sum.pcs;
cartons += sum.cartons;
totalValue += sum.value;
sum.unrated.forEach(d => unratedDesigns.add(d));

const detailedItems = (o.party_order_items || []).map(it => {
const dNo = String(it.d_no || '').trim();
const qty = Number(it.qty || 0);
const rate = getRate(dNo);
const amount = qty * rate;

const dKey = dNo.toLowerCase();
if (!designMap.has(dKey)) {
designMap.set(dKey, {
d_no: dNo,
rate,
orderedPcs: 0,
pendingPcs: 0,
packedPcs: 0,
dispatchedPcs: 0,
totalValue: 0
});
}
const dRow = designMap.get(dKey);
dRow.orderedPcs += qty;
if (sum.isPending) dRow.pendingPcs += qty;
else if (sum.isDispatched) dRow.dispatchedPcs += qty;
else dRow.packedPcs += qty;
dRow.totalValue += amount;

return { id: it.id, d_no: dNo, qty, rate, amount };
});

detailedItems.sort((a, b) => compareDNo(a.d_no, b.d_no));

return {
...o,
totalPcs: sum.pcs,
totalValue: sum.value,
detailedItems,
unratedCount: sum.unrated.length
};
});

const designSummary = Array.from(designMap.values());
designSummary.sort((a, b) => {
if (partyDesignSort === 'VALUE') return b.totalValue - a.totalValue || b.orderedPcs - a.orderedPcs;
if (partyDesignSort === 'PCS') return b.orderedPcs - a.orderedPcs;
return compareDNo(a.d_no, b.d_no);
});

return {
partyName: matched[0]?.party_name?.trim() || fallbackName,
agentsText: agents.size > 0 ? Array.from(agents).join(', ') : 'Direct',
locationText: Array.from(locations).join(', '),
ordersCount: matched.length,
totalPcs,
pendingPcs,
packedPcs,
dispatchedPcs,
cartons,
totalValue,
uniqueDesigns: designSummary.length,
unratedCount: unratedDesigns.size,
orderList,
designSummary
};
}, [selectedPartyKey, scopedOrders, partyOptions, partyDesignSort, rateLookup]);

function openPartyReport(partyKey, partyLabel) {
setSelectedPartyKey(partyKey);
setPartyPickerInput(partyLabel);
setExpandedOrderIds({});
setReportTab('individual');
}

function handlePartyInputChange(val) {
setPartyPickerInput(val);
const match = partyOptions.find(p => p.label.toLowerCase() === val.trim().toLowerCase());
if (match) {
setSelectedPartyKey(match.key);
setExpandedOrderIds({});
} else if (!val.trim()) {
setSelectedPartyKey('');
}
}

function handleExportSummaryCsv() {
if (groupMode === 'party') {
downloadCsv(
'mydeal-party-wise-sale.csv',
['Party', 'Agent(s)', 'Location', 'Orders', 'Designs', 'Total Pcs', 'Pending Pcs', 'Packed Pcs', 'Dispatched Pcs', 'Cartons', 'Sale Value (INR)', 'Unrated Designs'],
partyWiseRows.map(r => [
r.name, r.agentsText, r.locationText, r.ordersCount, r.designsCount,
r.totalPcs, r.pendingPcs, r.packedPcs, r.dispatchedPcs, r.cartons,
Math.round(r.totalValue), r.unratedCount
])
);
} else {
downloadCsv(
'mydeal-agent-wise-sale.csv',
['Agent', 'Parties', 'Orders', 'Total Pcs', 'Pending Pcs', 'Packed Pcs', 'Dispatched Pcs', 'Cartons', 'Sale Value (INR)', 'Unrated Designs'],
agentWiseRows.map(r => [
r.name, r.partiesCount, r.ordersCount,
r.totalPcs, r.pendingPcs, r.packedPcs, r.dispatchedPcs, r.cartons,
Math.round(r.totalValue), r.unratedCount
])
);
}
}

function handleExportIndividualCsv() {
if (!individualPartyData) return;
const safeName = individualPartyData.partyName.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
if (partySubView === 'designs') {
downloadCsv(
`mydeal-${safeName}-designs.csv`,
['D.NO', 'Total Pcs', 'Pending Pcs', 'Packed Pcs', 'Dispatched Pcs', 'Rate (INR)', 'Value (INR)'],
individualPartyData.designSummary.map(d => [
d.d_no, d.orderedPcs, d.pendingPcs, d.packedPcs, d.dispatchedPcs, d.rate, Math.round(d.totalValue)
])
);
} else {
const rows = [];
individualPartyData.orderList.forEach(o => {
o.detailedItems.forEach(it => {
rows.push([
formatShortDate(o.created_at), o.stage, o.agent_name || 'Direct',
o.cartons || 0, o.lr_number || '', o.notes || '',
it.d_no, it.qty, it.rate, Math.round(it.amount)
]);
});
});
downloadCsv(
`mydeal-${safeName}-orders.csv`,
['Date', 'Stage', 'Agent', 'Cartons', 'LR / Transport', 'Notes', 'D.NO', 'Qty', 'Rate (INR)', 'Amount (INR)'],
rows
);
}
}

const stageLabelMap = {
ALL: 'All Orders (Booked + Packed + Dispatched)',
PACKED_PLUS: 'Packed & Dispatched (Carton Packaging+)',
DISPATCHED: 'Dispatched Only (Out for Dispatch)',
PENDING: 'Pending Only (Party Order)'
};

return (
<div className="space-y-4">
{/* Report Sub-tabs + Shared Filters */}
<div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-3">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex bg-slate-100 p-1 rounded-xl flex-wrap">
<button
type="button"
onClick={() => setReportTab('summary')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
reportTab === 'summary' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'
}`}
>
1. Party / Agent Wise Sale
</button>
<button
type="button"
onClick={() => setReportTab('individual')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
reportTab === 'individual' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'
}`}
>
2. Individual Party Sale
</button>
</div>

<button
type="button"
onClick={reportTab === 'summary' ? handleExportSummaryCsv : handleExportIndividualCsv}
disabled={reportTab === 'individual' && !individualPartyData}
className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
>
<Download className="w-3.5 h-3.5" /> Export CSV
</button>
</div>

{/* Stage Scope & Date Filters */}
<div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
<select
value={stageScope}
onChange={e => setStageScope(e.target.value)}
className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
>
<option value="ALL">Stage: All Orders</option>
<option value="PACKED_PLUS">Stage: Packed + Dispatched</option>
<option value="DISPATCHED">Stage: Dispatched Only</option>
<option value="PENDING">Stage: Pending Only</option>
</select>

<select
value={datePreset}
onChange={e => setDatePreset(e.target.value)}
className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
>
<option value="ALL">Date: All Time</option>
<option value="TODAY">Date: Today</option>
<option value="7D">Date: Last 7 Days</option>
<option value="MONTH">Date: This Month</option>
<option value="CUSTOM">Date: Custom Range</option>
</select>

{datePreset === 'CUSTOM' && (
<div className="flex flex-wrap items-center gap-1.5">
<input
type="date"
value={customFrom}
onChange={e => setCustomFrom(e.target.value)}
className="text-xs border border-slate-200 rounded-xl px-2 py-1.5 bg-white"
/>
<span className="text-[11px] text-slate-400">to</span>
<input
type="date"
value={customTo}
onChange={e => setCustomTo(e.target.value)}
className="text-xs border border-slate-200 rounded-xl px-2 py-1.5 bg-white"
/>
</div>
)}

<span className="text-[11px] text-slate-400 ml-auto hidden sm:inline">
{stageLabelMap[stageScope]}
</span>
</div>
</div>

{/* REPORT #1: PARTY-WISE / AGENT-WISE SALE */}
{reportTab === 'summary' && (
<div className="space-y-4">
{/* Controls bar */}
<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap items-center gap-2">
<div className="flex bg-slate-100 p-0.5 rounded-xl">
<button
type="button"
onClick={() => setGroupMode('party')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
groupMode === 'party' ? 'bg-[#0097A7] text-white' : 'text-slate-600'
}`}
>
Party Wise
</button>
<button
type="button"
onClick={() => { setGroupMode('agent'); setAgentFilterKey('ALL'); }}
className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
groupMode === 'agent' ? 'bg-[#D81B60] text-white' : 'text-slate-600'
}`}
>
Agent Wise
</button>
</div>

{groupMode === 'party' && (
<div className="flex items-center gap-1.5">
<Users className="w-3.5 h-3.5 text-slate-400" />
<select
value={agentFilterKey}
onChange={e => setAgentFilterKey(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 focus:outline-none"
>
<option value="ALL">All Agents</option>
{agentOptions.map(a => (
<option key={a.key} value={a.key}>{a.label}</option>
))}
</select>
</div>
)}
</div>

<div className="flex flex-wrap items-center gap-2">
<div className="relative">
<Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
<input
value={searchText}
onChange={e => setSearchText(e.target.value)}
placeholder={groupMode === 'party' ? 'Search party / city...' : 'Search agent...'}
className="pl-8 pr-6 py-1.5 border border-slate-200 rounded-xl text-xs w-44 focus:outline-none focus:ring-2 focus:ring-[#0097A7]"
/>
{searchText && (
<button
type="button"
onClick={() => setSearchText('')}
className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
>
<X className="w-3.5 h-3.5" />
</button>
)}
</div>

<select
value={sortBy}
onChange={e => setSortBy(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
>
<option value="VALUE">Sort: Value ↓</option>
<option value="PCS">Sort: Pcs ↓</option>
<option value="ORDERS">Sort: Orders ↓</option>
<option value="NAME">Sort: Name A–Z</option>
</select>
</div>
</div>

{/* Summary KPI strip */}
<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">
{groupMode === 'party' ? 'Total Parties' : 'Total Agents'}
</p>
<p className="text-xl font-extrabold text-slate-900 mt-0.5">{summaryTotals.groups}</p>
<p className="text-[11px] text-slate-400">{summaryTotals.orders} orders/batches</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Total Pcs</p>
<p className="text-xl font-extrabold text-[#0097A7] mt-0.5">{summaryTotals.pcs.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">
Disp: {summaryTotals.dispatchedPcs.toLocaleString('en-IN')} • Pend: {summaryTotals.pendingPcs.toLocaleString('en-IN')}
</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Total Cartons</p>
<p className="text-xl font-extrabold text-amber-600 mt-0.5">{summaryTotals.cartons.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">Packed pcs: {summaryTotals.packedPcs.toLocaleString('en-IN')}</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Total Sale Value</p>
<p className="text-xl font-extrabold text-[#D81B60] mt-0.5">{formatINR(summaryTotals.value)}</p>
<p className="text-[10px] text-slate-400">At current Rate List</p>
</div>
</div>

{/* Table */}
<div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
{groupMode === 'party' ? (
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">Party & Agent</th>
<th className="p-3 font-bold text-right">Orders</th>
<th className="p-3 font-bold text-right">Total Pcs</th>
<th className="p-3 font-bold text-right">Pending / Packed / Disp</th>
<th className="p-3 font-bold text-right">Cartons</th>
<th className="p-3 font-bold text-right">Value (₹)</th>
<th className="p-3 font-bold text-right">Detail</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{partyWiseRows.map(r => (
<tr
key={r.key}
onClick={() => openPartyReport(r.key, r.name)}
className="hover:bg-[#0097A7]/5 cursor-pointer"
>
<td className="p-3">
<p className="font-bold text-slate-900">{r.name}</p>
<p className="text-[11px] text-slate-500">
{r.agentsText}{r.locationText ? ` • ${r.locationText}` : ''}
</p>
{r.unratedCount > 0 && (
<p className="text-[10px] text-amber-700 font-semibold">
{r.unratedCount} unrated D.NO (₹0)
</p>
)}
</td>
<td className="p-3 text-right font-semibold text-slate-700">
{r.ordersCount}
<p className="text-[10px] text-slate-400 font-normal">{r.designsCount} D.NO</p>
</td>
<td className="p-3 text-right font-bold text-slate-900">{r.totalPcs.toLocaleString('en-IN')}</td>
<td className="p-3 text-right text-[11px] whitespace-nowrap">
<span className="text-slate-500">{r.pendingPcs}</span>
{' / '}
<span className="text-amber-700 font-semibold">{r.packedPcs}</span>
{' / '}
<span className="text-emerald-700 font-semibold">{r.dispatchedPcs}</span>
</td>
<td className="p-3 text-right font-semibold text-slate-700">{r.cartons}</td>
<td className="p-3 text-right font-extrabold text-[#D81B60] whitespace-nowrap">{formatINR(r.totalValue)}</td>
<td className="p-3 text-right">
<button
type="button"
onClick={e => { e.stopPropagation(); openPartyReport(r.key, r.name); }}
className="px-2.5 py-1 rounded-lg bg-[#0097A7]/10 text-[#0097A7] text-[11px] font-bold hover:bg-[#0097A7]/20"
>
View
</button>
</td>
</tr>
))}
{partyWiseRows.length === 0 && (
<tr>
<td colSpan={7} className="p-8 text-center text-slate-400">
No party sales match the current filters.
</td>
</tr>
)}
</tbody>
</table>
) : (
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">Agent</th>
<th className="p-3 font-bold text-right">Parties</th>
<th className="p-3 font-bold text-right">Orders</th>
<th className="p-3 font-bold text-right">Total Pcs</th>
<th className="p-3 font-bold text-right">Pending / Packed / Disp</th>
<th className="p-3 font-bold text-right">Cartons</th>
<th className="p-3 font-bold text-right">Value (₹)</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{agentWiseRows.map(r => (
<tr
key={r.key}
onClick={() => { setAgentFilterKey(r.key); setGroupMode('party'); }}
className="hover:bg-[#D81B60]/5 cursor-pointer"
title="Click to see all parties under this agent"
>
<td className="p-3">
<p className="font-bold text-slate-900">{r.name}</p>
{r.unratedCount > 0 && (
<p className="text-[10px] text-amber-700 font-semibold">
{r.unratedCount} unrated D.NO (₹0)
</p>
)}
</td>
<td className="p-3 text-right font-semibold text-slate-700">{r.partiesCount}</td>
<td className="p-3 text-right font-semibold text-slate-700">{r.ordersCount}</td>
<td className="p-3 text-right font-bold text-slate-900">{r.totalPcs.toLocaleString('en-IN')}</td>
<td className="p-3 text-right text-[11px] whitespace-nowrap">
<span className="text-slate-500">{r.pendingPcs}</span>
{' / '}
<span className="text-amber-700 font-semibold">{r.packedPcs}</span>
{' / '}
<span className="text-emerald-700 font-semibold">{r.dispatchedPcs}</span>
</td>
<td className="p-3 text-right font-semibold text-slate-700">{r.cartons}</td>
<td className="p-3 text-right font-extrabold text-[#D81B60] whitespace-nowrap">{formatINR(r.totalValue)}</td>
</tr>
))}
{agentWiseRows.length === 0 && (
<tr>
<td colSpan={7} className="p-8 text-center text-slate-400">
No agent sales match the current filters.
</td>
</tr>
)}
</tbody>
</table>
)}
</div>
<p className="text-[11px] text-slate-400 px-1">
Tip: Click any <strong>Party</strong> to open its Individual Party Sale report, or click any <strong>Agent</strong> to filter parties under that agent.
</p>
</div>
)}

{/* REPORT #2: INDIVIDUAL PARTY SALE */}
{reportTab === 'individual' && (
<div className="space-y-4">
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center gap-2.5">
<button
type="button"
onClick={() => setReportTab('summary')}
className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1 hover:bg-slate-200"
>
<ArrowLeft className="w-3.5 h-3.5" /> Back
</button>

<div className="flex-1 min-w-[200px] relative">
<input
list="reports-party-datalist"
value={partyPickerInput}
onChange={e => handlePartyInputChange(e.target.value)}
placeholder="Type or pick Party Name (e.g. VINIT JAIN)..."
className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#D81B60]"
/>
<datalist id="reports-party-datalist">
{partyOptions.map(p => <option key={p.key} value={p.label} />)}
</datalist>
</div>

<select
value={selectedPartyKey}
onChange={e => {
const k = e.target.value;
setSelectedPartyKey(k);
const opt = partyOptions.find(p => p.key === k);
setPartyPickerInput(opt ? opt.label : '');
setExpandedOrderIds({});
}}
className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 max-w-[200px]"
>
<option value="">Quick pick party...</option>
{partyOptions.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
</select>
</div>

{!individualPartyData ? (
<div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
<Package className="w-8 h-8 text-slate-300 mx-auto" />
<p className="text-sm font-bold text-slate-700">Select a party to see their complete sale report</p>
<p className="text-xs text-slate-400">
Or pick any party directly from <strong>1. Party / Agent Wise Sale</strong>.
</p>
</div>
) : (
<div className="space-y-4">
{/* Party Summary Card */}
<div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
<div className="flex flex-wrap items-start justify-between gap-2">
<div>
<h3 className="text-lg font-extrabold text-slate-900">{individualPartyData.partyName}</h3>
<p className="text-xs text-slate-500">
Agent: <strong>{individualPartyData.agentsText}</strong>
{individualPartyData.locationText ? ` • Location: ${individualPartyData.locationText}` : ''}
</p>
{individualPartyData.unratedCount > 0 && (
<p className="text-[11px] text-amber-700 font-semibold mt-0.5">
Note: {individualPartyData.unratedCount} design(s) currently have ₹0 rate in Rate List.
</p>
)}
</div>
<div className="text-right">
<p className="text-[11px] text-slate-500 font-medium">Total Sale Value</p>
<p className="text-2xl font-extrabold text-[#D81B60] flex items-center justify-end gap-0.5">
<IndianRupee className="w-5 h-5" />
{Math.round(individualPartyData.totalValue).toLocaleString('en-IN')}
</p>
</div>
</div>

<div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
<div className="bg-slate-50 rounded-xl p-2.5">
<p className="text-[10px] text-slate-500 font-medium">Orders / Batches</p>
<p className="text-base font-extrabold text-slate-900">{individualPartyData.ordersCount}</p>
</div>
<div className="bg-slate-50 rounded-xl p-2.5">
<p className="text-[10px] text-slate-500 font-medium">Unique Designs</p>
<p className="text-base font-extrabold text-slate-900">{individualPartyData.uniqueDesigns}</p>
</div>
<div className="bg-sky-50 rounded-xl p-2.5">
<p className="text-[10px] text-[#0097A7] font-medium">Total Pcs</p>
<p className="text-base font-extrabold text-[#0097A7]">{individualPartyData.totalPcs.toLocaleString('en-IN')}</p>
</div>
<div className="bg-emerald-50 rounded-xl p-2.5">
<p className="text-[10px] text-emerald-700 font-medium">Dispatched / Packed</p>
<p className="text-base font-extrabold text-emerald-700">
{individualPartyData.dispatchedPcs} / {individualPartyData.packedPcs}
</p>
</div>
<div className="bg-amber-50 rounded-xl p-2.5">
<p className="text-[10px] text-amber-800 font-medium">Pending / Cartons</p>
<p className="text-base font-extrabold text-amber-800">
{individualPartyData.pendingPcs} / {individualPartyData.cartons} ctn
</p>
</div>
</div>
</div>

{/* Sub-view Toggle */}
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex bg-slate-200/70 p-1 rounded-xl">
<button
type="button"
onClick={() => setPartySubView('orders')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
partySubView === 'orders' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'
}`}
>
Order / Batch History ({individualPartyData.ordersCount})
</button>
<button
type="button"
onClick={() => setPartySubView('designs')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
partySubView === 'designs' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'
}`}
>
Design-wise Summary ({individualPartyData.uniqueDesigns})
</button>
</div>

{partySubView === 'designs' && (
<select
value={partyDesignSort}
onChange={e => setPartyDesignSort(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
>
<option value="DNO">Sort: D.NO</option>
<option value="VALUE">Sort: Value ↓</option>
<option value="PCS">Sort: Pcs ↓</option>
</select>
)}
</div>

{/* View A: Order / Batch History */}
{partySubView === 'orders' ? (
<div className="space-y-2.5">
{individualPartyData.orderList.map(o => {
const isExp = !!expandedOrderIds[o.id];
return (
<div key={o.id} className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-2">
<div className="flex flex-wrap items-start justify-between gap-2">
<div>
<div className="flex flex-wrap items-center gap-1.5">
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">{o.stage}</span>
<span className="text-[11px] font-semibold text-slate-500">{formatShortDate(o.created_at)}</span>
{o.agent_name && (
<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">Agent: {o.agent_name}</span>
)}
</div>
<p className="text-xs text-slate-600 mt-1">
<strong>{o.totalPcs} pcs</strong> ({o.detailedItems.length} designs)
{o.cartons ? ` • ${o.cartons} Cartons` : ''}
{o.lr_number ? ` • LR: ${o.lr_number}` : ''}
</p>
{o.notes && <p className="text-[11px] text-slate-500 mt-0.5">{o.notes}</p>}
</div>
<div className="text-right">
<p className="text-sm font-extrabold text-[#D81B60]">{formatINR(o.totalValue)}</p>
{o.unratedCount > 0 && (
<p className="text-[10px] text-amber-700">{o.unratedCount} unrated</p>
)}
</div>
</div>

<button
type="button"
onClick={() => setExpandedOrderIds(prev => ({ ...prev, [o.id]: !isExp }))}
className="text-[11px] font-bold text-[#0097A7] flex items-center gap-0.5"
>
{isExp ? <><ChevronUp className="w-3.5 h-3.5" /> Hide designs</> : <><ChevronDown className="w-3.5 h-3.5" /> Show {o.detailedItems.length} designs</>}
</button>

{isExp && (
<div className="bg-slate-50 rounded-xl p-2.5 overflow-x-auto">
<table className="w-full text-xs">
<thead className="text-slate-500 border-b border-slate-200">
<tr>
<th className="py-1 text-left font-bold">D.NO</th>
<th className="py-1 text-right font-bold">Qty</th>
<th className="py-1 text-right font-bold">Rate</th>
<th className="py-1 text-right font-bold">Amount</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-200/60">
{o.detailedItems.map(it => (
<tr key={it.id}>
<td className="py-1 font-semibold text-slate-800">D.NO {it.d_no}</td>
<td className="py-1 text-right text-slate-700">{it.qty}</td>
<td className={`py-1 text-right ${it.rate > 0 ? 'text-slate-600' : 'text-amber-700 font-semibold'}`}>
₹{it.rate}
</td>
<td className="py-1 text-right font-bold text-slate-900">{formatINR(it.amount)}</td>
</tr>
))}
</tbody>
</table>
</div>
)}
</div>
);
})}
{individualPartyData.orderList.length === 0 && (
<p className="text-xs text-slate-400 text-center py-8 bg-white rounded-2xl border border-slate-200">
No orders for this party match the selected Stage/Date filter.
</p>
)}
</div>
) : (
/* View B: Design-wise Summary */
<div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">D.NO</th>
<th className="p-3 font-bold text-right">Total Pcs</th>
<th className="p-3 font-bold text-right">Pending</th>
<th className="p-3 font-bold text-right">Packed</th>
<th className="p-3 font-bold text-right">Dispatched</th>
<th className="p-3 font-bold text-right">Rate (₹)</th>
<th className="p-3 font-bold text-right">Value (₹)</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{individualPartyData.designSummary.map(d => (
<tr key={d.d_no} className="hover:bg-slate-50">
<td className="p-3 font-bold text-slate-900">D.NO {d.d_no}</td>
<td className="p-3 text-right font-bold text-slate-900">{d.orderedPcs}</td>
<td className="p-3 text-right text-slate-500">{d.pendingPcs}</td>
<td className="p-3 text-right text-amber-700 font-semibold">{d.packedPcs}</td>
<td className="p-3 text-right text-emerald-700 font-semibold">{d.dispatchedPcs}</td>
<td className={`p-3 text-right ${d.rate > 0 ? 'text-slate-700' : 'text-amber-700 font-bold'}`}>
₹{d.rate}
</td>
<td className="p-3 text-right font-extrabold text-[#D81B60]">{formatINR(d.totalValue)}</td>
</tr>
))}
{individualPartyData.designSummary.length === 0 && (
<tr>
<td colSpan={7} className="p-8 text-center text-slate-400">
No design items for this party match the selected Stage/Date filter.
</td>
</tr>
)}
</tbody>
</table>
</div>
)}
</div>
)}
</div>
)}
</div>
);
}
