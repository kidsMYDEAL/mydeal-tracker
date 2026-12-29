import React, { useState, useMemo } from 'react';
import {
Search, Users, Package, IndianRupee, Download,
ArrowLeft, ChevronDown, ChevronUp, X, MapPin, Layers, AlertTriangle
} from 'lucide-react';

function extractLocation(notes) {
if (!notes) return '';
const match = String(notes).match(/Location:\s*([^•]+)/i);
if (!match) return '';
const cleanedParts = match[1]
.split(',')
.map(p => p.trim())
.filter(Boolean);
return cleanedParts.join(', ');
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

function getLotTimestamp(lot) {
const raw = lot?.updated_at || lot?.created_at;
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

function getAccountStrength(totalValue, totalPcs) {
if (totalValue >= 500000 || totalPcs >= 1500) {
return {
code: 'A',
label: 'A • Strong',
shortLabel: 'Strong',
badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
barClass: 'bg-emerald-500'
};
}
if (totalValue >= 150000 || totalPcs >= 500) {
return {
code: 'B',
label: 'B • Medium',
shortLabel: 'Medium',
badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
barClass: 'bg-amber-500'
};
}
return {
code: 'C',
label: 'C • Growing',
shortLabel: 'Growing',
badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
barClass: 'bg-slate-400'
};
}

export default function ReportsPanel({ orders = [], rates = {}, products = [], lots = [], hideAmounts = false }) {
  const formatINR = value => (hideAmounts ? '₹••••' : `₹${Math.round(Number(value || 0)).toLocaleString('en-IN')}`);
  const fmtRate = value => (hideAmounts ? '₹•••' : `₹${value}`);
// 'summary' = #1, 'individual' = #2, 'stock' = #3, 'location' = #4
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

// Report #3 controls (Design No Wise Stock In & Out)
const [stockFilter, setStockFilter] = useState('MOVEMENT'); // 'ALL' | 'MOVEMENT' | 'SHORT' | 'ZERO' | 'UNRATED'
const [stockSearch, setStockSearch] = useState('');
const [stockSort, setStockSort] = useState('SHORTAGE'); // 'SHORTAGE' | 'OUT' | 'IN' | 'READY' | 'VALUE' | 'DNO'
const [stockVisibleCount, setStockVisibleCount] = useState(80);
const [expandedStockDNos, setExpandedStockDNos] = useState({});

// Report #4 controls (Location Wise Party List + Account Strength)
const [locFilterKey, setLocFilterKey] = useState('ALL');
const [strengthFilter, setStrengthFilter] = useState('ALL'); // 'ALL' | 'A' | 'B' | 'C'
const [locSearch, setLocSearch] = useState('');
const [locSort, setLocSort] = useState('VALUE'); // 'VALUE' | 'PCS' | 'PARTIES' | 'NAME'
const [expandedLocations, setExpandedLocations] = useState({});

// Case-insensitive rate lookup
const rateLookup = useMemo(() => {
const map = new Map();
Object.entries(rates || {}).forEach(([dNo, rate]) => {
map.set(String(dNo).trim().toLowerCase(), Number(rate || 0));
});
return map;
}, [rates]);

const getRate = dNo => rateLookup.get(String(dNo || '').trim().toLowerCase()) || 0;

// Date bounds shared by orders and completed production lots
const dateBounds = useMemo(() => {
const now = new Date();
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
return {
startOfToday,
startOf7Days: startOfToday - 6 * 24 * 60 * 60 * 1000,
startOfMonth: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
fromTs: customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : null,
toTs: customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : null
};
}, [customFrom, customTo]);

function matchesDateFilter(ts) {
if (datePreset === 'ALL') return true;
if (!ts) return false;
if (datePreset === 'TODAY' && ts < dateBounds.startOfToday) return false;
if (datePreset === '7D' && ts < dateBounds.startOf7Days) return false;
if (datePreset === 'MONTH' && ts < dateBounds.startOfMonth) return false;
if (datePreset === 'CUSTOM') {
if (dateBounds.fromTs !== null && ts < dateBounds.fromTs) return false;
if (dateBounds.toTs !== null && ts > dateBounds.toTs) return false;
}
return true;
}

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

// Apply stage + date filters to orders
const scopedOrders = useMemo(() => {
return orders.filter(o => {
if (stageScope === 'DISPATCHED' && o.stage !== 'Out for Dispatch') return false;
if (stageScope === 'PACKED_PLUS' && o.stage === 'Party Order') return false;
if (stageScope === 'PENDING' && o.stage !== 'Party Order') return false;
return matchesDateFilter(getOrderTimestamp(o));
});
}, [orders, stageScope, datePreset, dateBounds]);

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

// REPORT #1A: Party-wise Sale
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

// REPORT #1B: Agent-wise Sale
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

// REPORT #2: Individual Party Sale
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

// REPORT #3: Design No Wise Stock In & Out
const stockReportData = useMemo(() => {
const map = new Map();

const ensureEntry = (rawDNo, prodInfo = null) => {
const clean = String(rawDNo || '').trim();
if (!clean) return null;
const key = clean.toLowerCase();
if (!map.has(key)) {
map.set(key, {
key,
d_no: prodInfo?.d_no || clean,
name: prodInfo?.name || `Design ${clean}`,
size_set: prodInfo?.size_set || '',
readyStock: Number(prodInfo?.ready_stock || 0),
rate: getRate(prodInfo?.d_no || clean),
stockIn: 0,
inProd: 0,
pendingOut: 0,
packedOut: 0,
dispatchedOut: 0,
lotEntries: [],
orderEntries: []
});
} else if (prodInfo) {
const entry = map.get(key);
entry.d_no = prodInfo.d_no;
entry.name = prodInfo.name || entry.name;
entry.size_set = prodInfo.size_set || entry.size_set;
entry.readyStock = Number(prodInfo.ready_stock || 0);
entry.rate = getRate(prodInfo.d_no);
}
return map.get(key);
};

products.forEach(p => ensureEntry(p.d_no, p));

// Production lots: Ready Stock lots obey date filter; active pipeline lots always show live
lots.forEach(l => {
const entry = ensureEntry(l.d_no);
if (!entry) return;
const qty = Number(l.qty || 0);
const isReady = l.stage === 'Ready Stock';
if (isReady) {
if (!matchesDateFilter(getLotTimestamp(l))) return;
entry.stockIn += qty;
} else {
entry.inProd += qty;
}
entry.lotEntries.push({
id: l.id,
lot_no: l.lot_no,
stage: l.stage,
qty,
vendor: l.vendor || 'In-house',
rawDate: isReady ? (l.updated_at || l.created_at) : l.created_at
});
});

// Order movements from scoped orders (obeys Stage Scope & Date filters)
scopedOrders.forEach(o => {
const items = o.party_order_items || [];
const isPending = o.stage === 'Party Order';
const isDispatched = o.stage === 'Out for Dispatch';
const orderRawDate = o.created_at || o.updated_at;
const orderTs = getOrderTimestamp(o);
const partyClean = (o.party_name || '').trim() || 'Unknown Party';

items.forEach(it => {
const entry = ensureEntry(it.d_no);
if (!entry) return;
const qty = Number(it.qty || 0);
if (qty <= 0) return;

if (isPending) entry.pendingOut += qty;
else if (isDispatched) entry.dispatchedOut += qty;
else entry.packedOut += qty;

entry.orderEntries.push({
id: `${o.id}-${it.id}`,
party_name: partyClean,
partyKey: partyClean.toLowerCase(),
agent_name: (o.agent_name || '').trim(),
stage: o.stage,
qty,
rawDate: orderRawDate,
ts: orderTs
});
});
});

const allRows = Array.from(map.values()).map(r => {
const totalOut = r.packedOut + r.dispatchedOut;
const totalDemand = r.pendingOut + totalOut;
const netBalance = r.readyStock + r.inProd - r.pendingOut;
const stockValue = Math.max(0, r.readyStock) * r.rate;
const hasMovement = r.stockIn > 0 || r.inProd > 0 || totalDemand > 0;
r.lotEntries.sort((a, b) => new Date(b.rawDate || 0).getTime() - new Date(a.rawDate || 0).getTime());
r.orderEntries.sort((a, b) => b.ts - a.ts);
return {
...r,
totalOut,
totalDemand,
netBalance,
stockValue,
hasMovement
};
});

const counts = {
all: allRows.length,
movement: allRows.filter(r => r.hasMovement).length,
short: allRows.filter(r => r.netBalance < 0).length,
zero: allRows.filter(r => r.readyStock <= 0).length,
unrated: allRows.filter(r => r.rate <= 0).length
};

const q = stockSearch.trim().toLowerCase();
const filtered = allRows.filter(r => {
if (stockFilter === 'MOVEMENT' && !r.hasMovement) return false;
if (stockFilter === 'SHORT' && r.netBalance >= 0) return false;
if (stockFilter === 'ZERO' && r.readyStock > 0) return false;
if (stockFilter === 'UNRATED' && r.rate > 0) return false;
if (q && !r.d_no.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false;
return true;
});

filtered.sort((a, b) => {
if (stockSort === 'OUT') return b.totalDemand - a.totalDemand || compareDNo(a.d_no, b.d_no);
if (stockSort === 'IN') return b.stockIn - a.stockIn || b.inProd - a.inProd || compareDNo(a.d_no, b.d_no);
if (stockSort === 'READY') return b.readyStock - a.readyStock || compareDNo(a.d_no, b.d_no);
if (stockSort === 'VALUE') return b.stockValue - a.stockValue || compareDNo(a.d_no, b.d_no);
if (stockSort === 'DNO') return compareDNo(a.d_no, b.d_no);
return a.netBalance - b.netBalance || b.pendingOut - a.pendingOut || compareDNo(a.d_no, b.d_no);
});

const totals = filtered.reduce(
(acc, r) => ({
ready: acc.ready + r.readyStock,
stockIn: acc.stockIn + r.stockIn,
inProd: acc.inProd + r.inProd,
pendingOut: acc.pendingOut + r.pendingOut,
packedOut: acc.packedOut + r.packedOut,
dispatchedOut: acc.dispatchedOut + r.dispatchedOut,
totalOut: acc.totalOut + r.totalOut,
value: acc.value + r.stockValue
}),
{ ready: 0, stockIn: 0, inProd: 0, pendingOut: 0, packedOut: 0, dispatchedOut: 0, totalOut: 0, value: 0 }
);

return { rows: filtered, counts, totals };
}, [products, lots, scopedOrders, stockFilter, stockSearch, stockSort, rateLookup, datePreset, dateBounds]);

// REPORT #4: Location Wise Party List + Account Strength
const locationReportData = useMemo(() => {
// First find each party's primary known location so manual orders without Location stay attached
const partyLocCounts = new Map();
orders.forEach(o => {
const pKey = (o.party_name || '').trim().toLowerCase();
const loc = extractLocation(o.notes);
if (!pKey || !loc) return;
if (!partyLocCounts.has(pKey)) partyLocCounts.set(pKey, new Map());
const lcMap = partyLocCounts.get(pKey);
const locKey = loc.toLowerCase();
const existing = lcMap.get(locKey);
if (existing) existing.count += 1;
else lcMap.set(locKey, { label: loc.toUpperCase(), count: 1 });
});

const primaryLocByParty = new Map();
partyLocCounts.forEach((lcMap, pKey) => {
let best = null;
lcMap.forEach((val, lKey) => {
if (!best || val.count > best.count) best = { key: lKey, label: val.label, count: val.count };
});
if (best) primaryLocByParty.set(pKey, best);
});

// Aggregate scoped orders by party
const partyAggMap = new Map();
scopedOrders.forEach(o => {
const partyClean = (o.party_name || '').trim() || 'Unknown Party';
const pKey = partyClean.toLowerCase();
const orderLoc = extractLocation(o.notes);
const fallbackLoc = primaryLocByParty.get(pKey);
const locKey = orderLoc
? orderLoc.toLowerCase()
: (fallbackLoc ? fallbackLoc.key : '__unspecified__');
const locLabel = orderLoc
? orderLoc.toUpperCase()
: (fallbackLoc ? fallbackLoc.label : 'Unspecified Location');

if (!partyAggMap.has(pKey)) {
partyAggMap.set(pKey, {
key: pKey,
name: partyClean,
locKey,
locLabel,
locCounts: new Map(),
agents: new Set(),
designs: new Set(),
unratedDesigns: new Set(),
ordersCount: 0,
totalPcs: 0,
pendingPcs: 0,
packedPcs: 0,
dispatchedPcs: 0,
cartons: 0,
totalValue: 0,
lastOrderTs: 0
});
}

const row = partyAggMap.get(pKey);
const sum = summarizeOrder(o);
const prevCount = row.locCounts.get(locKey)?.count || 0;
row.locCounts.set(locKey, { label: locLabel, count: prevCount + 1 });

const cleanAgent = (o.agent_name || '').trim();
if (cleanAgent) row.agents.add(cleanAgent);
(o.party_order_items || []).forEach(it => row.designs.add(String(it.d_no).trim()));
sum.unrated.forEach(d => row.unratedDesigns.add(d));

row.ordersCount += 1;
row.totalPcs += sum.pcs;
if (sum.isPending) row.pendingPcs += sum.pcs;
else if (sum.isDispatched) row.dispatchedPcs += sum.pcs;
else row.packedPcs += sum.pcs;
row.cartons += sum.cartons;
row.totalValue += sum.value;
const ts = getOrderTimestamp(o);
if (ts > row.lastOrderTs) row.lastOrderTs = ts;
});

// Build all location buckets before dropdown/search filters
const allLocMap = new Map();
partyAggMap.forEach(p => {
// Pick party's dominant location in current scope (preferring real over unspecified)
let bestLoc = { key: p.locKey, label: p.locLabel, count: -1 };
p.locCounts.forEach((v, k) => {
if (bestLoc.key === '__unspecified__' && k !== '__unspecified__') {
bestLoc = { key: k, label: v.label, count: v.count };
} else if (k !== '__unspecified__' && v.count > bestLoc.count) {
bestLoc = { key: k, label: v.label, count: v.count };
} else if (bestLoc.key === '__unspecified__' && k === '__unspecified__' && v.count > bestLoc.count) {
bestLoc = { key: k, label: v.label, count: v.count };
}
});

const strength = getAccountStrength(p.totalValue, p.totalPcs);
const partyEntry = {
...p,
locKey: bestLoc.key,
locLabel: bestLoc.label,
agentsText: p.agents.size > 0 ? Array.from(p.agents).join(', ') : 'Direct',
designsCount: p.designs.size,
unratedCount: p.unratedDesigns.size,
strength
};

if (!allLocMap.has(bestLoc.key)) {
allLocMap.set(bestLoc.key, {
key: bestLoc.key,
label: bestLoc.label,
parties: [],
totalPcs: 0,
pendingPcs: 0,
packedPcs: 0,
dispatchedPcs: 0,
cartons: 0,
totalValue: 0,
countA: 0,
countB: 0,
countC: 0
});
}
const bucket = allLocMap.get(bestLoc.key);
bucket.parties.push(partyEntry);
bucket.totalPcs += partyEntry.totalPcs;
bucket.pendingPcs += partyEntry.pendingPcs;
bucket.packedPcs += partyEntry.packedPcs;
bucket.dispatchedPcs += partyEntry.dispatchedPcs;
bucket.cartons += partyEntry.cartons;
bucket.totalValue += partyEntry.totalValue;
if (strength.code === 'A') bucket.countA += 1;
else if (strength.code === 'B') bucket.countB += 1;
else bucket.countC += 1;
});

const locationOptions = Array.from(allLocMap.values())
.map(l => ({ key: l.key, label: l.label, partiesCount: l.parties.length }))
.sort((a, b) => a.label.localeCompare(b.label));

const q = locSearch.trim().toLowerCase();
const filteredLocations = [];
allLocMap.forEach(bucket => {
if (locFilterKey !== 'ALL' && bucket.key !== locFilterKey) return;

const cityMatchesQuery = q && bucket.label.toLowerCase().includes(q);
const visibleParties = bucket.parties
.filter(p => {
if (strengthFilter !== 'ALL' && p.strength.code !== strengthFilter) return false;
if (!q || cityMatchesQuery) return true;
return (
p.name.toLowerCase().includes(q) ||
p.agentsText.toLowerCase().includes(q)
);
})
.map(p => ({
...p,
sharePct: bucket.totalPcs > 0 ? Math.round((p.totalPcs / bucket.totalPcs) * 100) : 0
}))
.sort((a, b) => b.totalValue - a.totalValue || b.totalPcs - a.totalPcs);

if (visibleParties.length === 0) return;

const shownPcs = visibleParties.reduce((s, p) => s + p.totalPcs, 0);
const shownValue = visibleParties.reduce((s, p) => s + p.totalValue, 0);
const shownCartons = visibleParties.reduce((s, p) => s + p.cartons, 0);
const shownA = visibleParties.filter(p => p.strength.code === 'A').length;
const shownB = visibleParties.filter(p => p.strength.code === 'B').length;
const shownC = visibleParties.filter(p => p.strength.code === 'C').length;

filteredLocations.push({
...bucket,
visibleParties,
shownPcs,
shownValue,
shownCartons,
shownA,
shownB,
shownC
});
});

filteredLocations.sort((a, b) => {
if (locSort === 'PCS') return b.shownPcs - a.shownPcs;
if (locSort === 'PARTIES') return b.visibleParties.length - a.visibleParties.length || b.shownValue - a.shownValue;
if (locSort === 'NAME') return a.label.localeCompare(b.label);
return b.shownValue - a.shownValue || b.shownPcs - a.shownPcs;
});

const totals = filteredLocations.reduce(
(acc, l) => ({
locations: acc.locations + 1,
parties: acc.parties + l.visibleParties.length,
countA: acc.countA + l.shownA,
countB: acc.countB + l.shownB,
countC: acc.countC + l.shownC,
pcs: acc.pcs + l.shownPcs,
value: acc.value + l.shownValue
}),
{ locations: 0, parties: 0, countA: 0, countB: 0, countC: 0, pcs: 0, value: 0 }
);

return { locations: filteredLocations, locationOptions, totals };
}, [orders, scopedOrders, locFilterKey, strengthFilter, locSearch, locSort, rateLookup]);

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

function handleExportCsv() {
if (reportTab === 'summary') {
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
} else if (reportTab === 'individual') {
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
} else if (reportTab === 'stock') {
downloadCsv(
'mydeal-design-stock-in-out.csv',
['D.NO', 'Name', 'Size Set', 'Rate (INR)', 'Ready Stock', 'Stock In (Ready Lots)', 'In Production (Active Lots)', 'Pending Orders (Out)', 'Packed Out', 'Dispatched Out', 'Total Out', 'Net Balance (Ready+InProd-Pending)', 'Ready Stock Value (INR)'],
stockReportData.rows.map(r => [
r.d_no, r.name, r.size_set, r.rate, r.readyStock, r.stockIn, r.inProd,
r.pendingOut, r.packedOut, r.dispatchedOut, r.totalOut, r.netBalance, Math.round(r.stockValue)
])
);
} else if (reportTab === 'location') {
const rows = [];
locationReportData.locations.forEach(l => {
l.visibleParties.forEach(p => {
rows.push([
l.label, p.name, p.agentsText, p.strength.label, p.sharePct,
p.ordersCount, p.designsCount, p.totalPcs, p.pendingPcs, p.packedPcs,
p.dispatchedPcs, p.cartons, Math.round(p.totalValue), p.unratedCount,
p.lastOrderTs ? formatShortDate(p.lastOrderTs) : '-'
]);
});
});
downloadCsv(
'mydeal-location-party-strength.csv',
['Location', 'Party', 'Agent(s)', 'Account Strength', 'City Share (%)', 'Orders', 'Unique Designs', 'Total Pcs', 'Pending Pcs', 'Packed Pcs', 'Dispatched Pcs', 'Cartons', 'Value (INR)', 'Unrated Designs', 'Last Order Date'],
rows
);
}
}

function setAllLocationsExpanded(expand) {
const next = {};
locationReportData.locations.forEach(l => { next[l.key] = expand; });
setExpandedLocations(next);
}

const hasLocAutoExpandFilter = locFilterKey !== 'ALL' || strengthFilter !== 'ALL' || !!locSearch.trim();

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
<div className="flex bg-slate-100 p-1 rounded-xl flex-wrap gap-0.5">
<button
type="button"
onClick={() => setReportTab('summary')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
reportTab === 'summary' ? 'bg-white text-[#0097A7] shadow-sm' : 'text-slate-600'
}`}
>
1. Party / Agent Sale
</button>
<button
type="button"
onClick={() => setReportTab('individual')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
reportTab === 'individual' ? 'bg-white text-[#D81B60] shadow-sm' : 'text-slate-600'
}`}
>
2. Individual Party
</button>
<button
type="button"
onClick={() => setReportTab('stock')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
reportTab === 'stock' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'
}`}
>
3. D.NO Stock In/Out
</button>
<button
type="button"
onClick={() => setReportTab('location')}
className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
reportTab === 'location' ? 'bg-white text-purple-700 shadow-sm' : 'text-slate-600'
}`}
>
4. Location & Strength
</button>
</div>

<button
type="button"
onClick={handleExportCsv}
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
Or pick any party directly from <strong>1. Party / Agent Sale</strong> or <strong>4. Location &amp; Strength</strong>.
</p>
</div>
) : (
<div className="space-y-4">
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
{hideAmounts ? '••••' : Math.round(individualPartyData.totalValue).toLocaleString('en-IN')}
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
{fmtRate(it.rate)}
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
{fmtRate(d.rate)}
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

{/* REPORT #3: DESIGN NO WISE STOCK IN & OUT */}
{reportTab === 'stock' && (
<div className="space-y-4">
{products.length === 0 && (
<div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex items-start gap-2">
<AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
<span>
No product master data passed yet — make sure <code>App.jsx</code> passes{' '}
<code>products=&#123;products&#125; lots=&#123;lots&#125;</code> into <code>ReportsPanel</code>.
</span>
</div>
)}

{/* Controls */}
<div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200">
<div className="flex flex-wrap gap-1.5">
{[
{ key: 'MOVEMENT', label: `Moved (${stockReportData.counts.movement})`, active: 'bg-emerald-600 text-white' },
{ key: 'SHORT', label: `Shortage (${stockReportData.counts.short})`, active: 'bg-red-600 text-white' },
{ key: 'ZERO', label: `Zero Stock (${stockReportData.counts.zero})`, active: 'bg-slate-900 text-white' },
{ key: 'UNRATED', label: `Rate ₹0 (${stockReportData.counts.unrated})`, active: 'bg-amber-500 text-white' },
{ key: 'ALL', label: `All (${stockReportData.counts.all})`, active: 'bg-[#0097A7] text-white' }
].map(f => (
<button
key={f.key}
type="button"
onClick={() => { setStockFilter(f.key); setStockVisibleCount(80); }}
className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold ${
stockFilter === f.key ? f.active : 'bg-slate-100 text-slate-600'
}`}
>
{f.label}
</button>
))}
</div>

<div className="flex flex-wrap items-center gap-2">
<div className="relative">
<Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
<input
value={stockSearch}
onChange={e => { setStockSearch(e.target.value); setStockVisibleCount(80); }}
placeholder="Search D.NO / Name..."
className="pl-8 pr-6 py-1.5 border border-slate-200 rounded-xl text-xs w-40 focus:outline-none focus:ring-2 focus:ring-emerald-600"
/>
{stockSearch && (
<button
type="button"
onClick={() => setStockSearch('')}
className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
>
<X className="w-3.5 h-3.5" />
</button>
)}
</div>

<select
value={stockSort}
onChange={e => setStockSort(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
>
<option value="SHORTAGE">Sort: Shortage first</option>
<option value="OUT">Sort: Demand / Out ↓</option>
<option value="IN">Sort: Stock In ↓</option>
<option value="READY">Sort: Ready Stock ↓</option>
<option value="VALUE">Sort: Stock Value ↓</option>
<option value="DNO">Sort: D.NO</option>
</select>
</div>
</div>

{/* KPI strip */}
<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Current Ready Stock</p>
<p className="text-xl font-extrabold text-emerald-600 mt-0.5">{stockReportData.totals.ready.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">Value: {formatINR(stockReportData.totals.value)}</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Stock In (Ready Lots)</p>
<p className="text-xl font-extrabold text-[#0097A7] mt-0.5">{stockReportData.totals.stockIn.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">In production: {stockReportData.totals.inProd.toLocaleString('en-IN')} pcs</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Stock Out (Packed + Disp)</p>
<p className="text-xl font-extrabold text-[#D81B60] mt-0.5">{stockReportData.totals.totalOut.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">
Packed: {stockReportData.totals.packedOut.toLocaleString('en-IN')} • Disp: {stockReportData.totals.dispatchedOut.toLocaleString('en-IN')}
</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Pending Order Demand</p>
<p className="text-xl font-extrabold text-amber-600 mt-0.5">{stockReportData.totals.pendingOut.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">{stockReportData.rows.length} designs shown</p>
</div>
</div>

<p className="text-[11px] text-slate-500 px-1">
<strong>Stock In</strong> counts production lots that reached <em>Ready Stock</em> (date-filtered by completion date).{' '}
<strong>In Prod</strong> shows live active pipeline lots. Click any D.NO row to view lot &amp; party movement details.
</p>

{/* Table */}
<div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-3 font-bold">D.NO</th>
<th className="p-3 font-bold text-right">Stock In</th>
<th className="p-3 font-bold text-right">In Prod</th>
<th className="p-3 font-bold text-right">Pending</th>
<th className="p-3 font-bold text-right">Packed / Disp</th>
<th className="p-3 font-bold text-right">Ready Stock</th>
<th className="p-3 font-bold text-right">Net Balance</th>
<th className="p-3 font-bold text-right">Value (₹)</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{stockReportData.rows.slice(0, stockVisibleCount).map(r => {
const isExp = !!expandedStockDNos[r.d_no];
return (
<React.Fragment key={r.d_no}>
<tr
onClick={() => setExpandedStockDNos(prev => ({ ...prev, [r.d_no]: !isExp }))}
className="hover:bg-slate-50 cursor-pointer"
>
<td className="p-3">
<div className="flex items-center gap-1.5">
{isExp ? <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
<div>
<p className="font-bold text-slate-900">D.NO {r.d_no}</p>
<p className="text-[10px] text-slate-400 truncate max-w-[150px]">
{r.name}{r.size_set ? ` • ${r.size_set}` : ''}
</p>
</div>
</div>
</td>
<td className="p-3 text-right font-semibold text-[#0097A7]">
{r.stockIn > 0 ? `+${r.stockIn}` : '0'}
</td>
<td className="p-3 text-right font-semibold text-amber-700">{r.inProd}</td>
<td className="p-3 text-right font-semibold text-slate-700">{r.pendingOut}</td>
<td className="p-3 text-right text-[11px] whitespace-nowrap">
<span className="text-amber-700 font-semibold">{r.packedOut}</span>
{' / '}
<span className="text-emerald-700 font-semibold">{r.dispatchedOut}</span>
</td>
<td className={`p-3 text-right font-extrabold ${r.readyStock > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
{r.readyStock}
</td>
<td className="p-3 text-right whitespace-nowrap">
{r.netBalance < 0 ? (
<span className="font-extrabold text-red-600">{r.netBalance}</span>
) : (
<span className="font-bold text-emerald-600">+{r.netBalance}</span>
)}
</td>
<td className="p-3 text-right whitespace-nowrap">
<span className={`font-bold ${r.rate > 0 ? 'text-[#D81B60]' : 'text-amber-600'}`}>
{formatINR(r.stockValue)}
</span>
<p className="text-[10px] text-slate-400">{fmtRate(r.rate)}/pc</p>
</td>
</tr>

{isExp && (
<tr className="bg-slate-50/80">
<td colSpan={8} className="p-3">
<div className="grid sm:grid-cols-2 gap-3">
{/* Production Lots (In) */}
<div className="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1.5">
<p className="text-[11px] font-bold text-[#0097A7] flex items-center gap-1">
<Layers className="w-3.5 h-3.5" /> Production Lots ({r.lotEntries.length})
</p>
{r.lotEntries.length === 0 ? (
<p className="text-[11px] text-slate-400">No production lots recorded for D.NO {r.d_no}.</p>
) : (
<div className="space-y-1 max-h-48 overflow-y-auto pr-1">
{r.lotEntries.map(l => (
<div key={l.id} className="flex justify-between items-center text-[11px] border-b border-slate-100 pb-1 last:border-0">
<div>
<strong>Lot {l.lot_no}</strong> • {l.vendor}
<p className="text-[10px] text-slate-400">{formatShortDate(l.rawDate)} • {l.stage}</p>
</div>
<span className={`font-bold ${l.stage === 'Ready Stock' ? 'text-emerald-700' : 'text-amber-700'}`}>
{l.stage === 'Ready Stock' ? `+${l.qty}` : l.qty} pcs
</span>
</div>
))}
</div>
)}
</div>

{/* Orders / Dispatches (Out) */}
<div className="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1.5">
<p className="text-[11px] font-bold text-[#D81B60] flex items-center gap-1">
<Package className="w-3.5 h-3.5" /> Party Orders &amp; Dispatches ({r.orderEntries.length})
</p>
{r.orderEntries.length === 0 ? (
<p className="text-[11px] text-slate-400">No orders match current filters for D.NO {r.d_no}.</p>
) : (
<div className="space-y-1 max-h-48 overflow-y-auto pr-1">
{r.orderEntries.map(o => (
<div key={o.id} className="flex justify-between items-center text-[11px] border-b border-slate-100 pb-1 last:border-0 gap-2">
<div className="min-w-0">
<button
type="button"
onClick={e => { e.stopPropagation(); openPartyReport(o.partyKey, o.party_name); }}
className="font-bold text-slate-800 hover:text-[#0097A7] underline text-left truncate block"
>
{o.party_name}
</button>
<p className="text-[10px] text-slate-400">
{formatShortDate(o.rawDate)} • {o.stage}
{o.agent_name ? ` • ${o.agent_name}` : ''}
</p>
</div>
<span className="font-bold text-slate-900 shrink-0">{o.qty} pcs</span>
</div>
))}
</div>
)}
</div>
</div>
</td>
</tr>
)}
</React.Fragment>
);
})}
{stockReportData.rows.length === 0 && (
<tr>
<td colSpan={8} className="p-8 text-center text-slate-400">
No designs match the selected filters.
</td>
</tr>
)}
</tbody>
</table>
</div>

{stockReportData.rows.length > stockVisibleCount && (
<div className="flex justify-center gap-2">
<button
type="button"
onClick={() => setStockVisibleCount(c => c + 80)}
className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700"
>
Show 80 more ({stockReportData.rows.length - stockVisibleCount} left)
</button>
<button
type="button"
onClick={() => setStockVisibleCount(stockReportData.rows.length)}
className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-white"
>
Show All
</button>
</div>
)}
</div>
)}

{/* REPORT #4: LOCATION WISE PARTY LIST + ACCOUNT STRENGTH */}
{reportTab === 'location' && (
<div className="space-y-4">
{/* Controls */}
<div className="bg-white p-3 rounded-2xl border border-slate-200 space-y-2.5">
<div className="flex flex-wrap items-center justify-between gap-2">
<div className="flex flex-wrap items-center gap-2">
<div className="flex items-center gap-1.5">
<MapPin className="w-3.5 h-3.5 text-purple-600" />
<select
value={locFilterKey}
onChange={e => setLocFilterKey(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 focus:outline-none"
>
<option value="ALL">All Locations ({locationReportData.locationOptions.length})</option>
{locationReportData.locationOptions.map(l => (
<option key={l.key} value={l.key}>{l.label} ({l.partiesCount})</option>
))}
</select>
</div>

<select
value={strengthFilter}
onChange={e => setStrengthFilter(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
>
<option value="ALL">All Strengths</option>
<option value="A">A • Strong (₹5L+ / 1500+ pcs)</option>
<option value="B">B • Medium (₹1.5L+ / 500+ pcs)</option>
<option value="C">C • Growing (&lt;₹1.5L &amp; &lt;500 pcs)</option>
</select>
</div>

<div className="flex flex-wrap items-center gap-2">
<div className="relative">
<Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
<input
value={locSearch}
onChange={e => setLocSearch(e.target.value)}
placeholder="City, party, or agent..."
className="pl-8 pr-6 py-1.5 border border-slate-200 rounded-xl text-xs w-44 focus:outline-none focus:ring-2 focus:ring-purple-600"
/>
{locSearch && (
<button
type="button"
onClick={() => setLocSearch('')}
className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
>
<X className="w-3.5 h-3.5" />
</button>
)}
</div>

<select
value={locSort}
onChange={e => setLocSort(e.target.value)}
className="text-xs font-semibold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5"
>
<option value="VALUE">Sort Cities: Value ↓</option>
<option value="PCS">Sort Cities: Pcs ↓</option>
<option value="PARTIES">Sort Cities: Parties ↓</option>
<option value="NAME">Sort Cities: A–Z</option>
</select>
</div>
</div>

<div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
<div className="flex flex-wrap items-center gap-1.5">
<span className="font-bold text-slate-600">Strength Key:</span>
<span className="px-2 py-0.5 rounded-full border font-bold bg-emerald-100 text-emerald-800 border-emerald-200">
A • Strong (₹5L+ or 1,500+ pcs)
</span>
<span className="px-2 py-0.5 rounded-full border font-bold bg-amber-100 text-amber-800 border-amber-200">
B • Medium (₹1.5L+ or 500+ pcs)
</span>
<span className="px-2 py-0.5 rounded-full border font-bold bg-slate-100 text-slate-700 border-slate-200">
C • Growing
</span>
</div>
<div className="flex gap-2">
<button
type="button"
onClick={() => setAllLocationsExpanded(true)}
className="font-bold text-[#0097A7] hover:underline"
>
Expand All
</button>
<button
type="button"
onClick={() => setAllLocationsExpanded(false)}
className="font-bold text-slate-500 hover:underline"
>
Collapse All
</button>
</div>
</div>
</div>

{/* Summary KPI strip */}
<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Locations / Parties</p>
<p className="text-xl font-extrabold text-purple-700 mt-0.5">
{locationReportData.totals.locations} / {locationReportData.totals.parties}
</p>
<p className="text-[10px] text-slate-400">cities • accounts</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Account Strength Mix</p>
<div className="flex items-center gap-1.5 mt-1 text-xs font-extrabold">
<span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">{locationReportData.totals.countA} A</span>
<span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{locationReportData.totals.countB} B</span>
<span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{locationReportData.totals.countC} C</span>
</div>
<p className="text-[10px] text-slate-400 mt-0.5">by order value / volume</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Total Pcs</p>
<p className="text-xl font-extrabold text-[#0097A7] mt-0.5">{locationReportData.totals.pcs.toLocaleString('en-IN')}</p>
<p className="text-[10px] text-slate-400">across shown cities</p>
</div>
<div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
<p className="text-[11px] font-medium text-slate-500">Total Value</p>
<p className="text-xl font-extrabold text-[#D81B60] mt-0.5">{formatINR(locationReportData.totals.value)}</p>
<p className="text-[10px] text-slate-400">at current Rate List</p>
</div>
</div>

<p className="text-[11px] text-slate-400 px-1">
Strength reflects order value &amp; piece volume (payment/outstanding balances are not tracked yet). Orders without a Location tag inherit their party&apos;s city from other orders when available.
</p>

{/* Location cards */}
<div className="space-y-3">
{locationReportData.locations.map((loc, idx) => {
const isOpen = hasLocAutoExpandFilter
? true
: (expandedLocations[loc.key] !== undefined ? expandedLocations[loc.key] : idx < 2);

return (
<div key={loc.key} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
<button
type="button"
onClick={() => setExpandedLocations(prev => ({ ...prev, [loc.key]: !isOpen }))}
className="w-full p-3.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
>
<div className="flex items-center gap-2.5 min-w-0">
<span className="p-2 rounded-xl bg-purple-50 text-purple-700 shrink-0">
<MapPin className="w-4 h-4" />
</span>
<div className="min-w-0">
<div className="flex flex-wrap items-center gap-1.5">
<h4 className="font-extrabold text-sm text-slate-900">{loc.label}</h4>
<span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
{loc.visibleParties.length} {loc.visibleParties.length === 1 ? 'party' : 'parties'}
</span>
{loc.shownA > 0 && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">{loc.shownA}A</span>}
{loc.shownB > 0 && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{loc.shownB}B</span>}
{loc.shownC > 0 && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{loc.shownC}C</span>}
</div>
<p className="text-[11px] text-slate-500 mt-0.5">
{loc.shownPcs.toLocaleString('en-IN')} pcs • {loc.shownCartons} cartons
</p>
</div>
</div>

<div className="flex items-center gap-3 shrink-0">
<p className="text-sm font-extrabold text-[#D81B60]">{formatINR(loc.shownValue)}</p>
{isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
</div>
</button>

{isOpen && (
<div className="border-t border-slate-100 overflow-x-auto">
<table className="w-full text-xs text-left">
<thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
<tr>
<th className="p-2.5 pl-3.5 font-bold">Party &amp; Agent</th>
<th className="p-2.5 font-bold">Strength &amp; City Share</th>
<th className="p-2.5 font-bold text-right">Orders</th>
<th className="p-2.5 font-bold text-right">Total Pcs</th>
<th className="p-2.5 font-bold text-right">Pend / Pack / Disp</th>
<th className="p-2.5 font-bold text-right">Value (₹)</th>
<th className="p-2.5 pr-3.5 font-bold text-right">Detail</th>
</tr>
</thead>
<tbody className="divide-y divide-slate-100">
{loc.visibleParties.map(p => (
<tr
key={p.key}
onClick={() => openPartyReport(p.key, p.name)}
className="hover:bg-purple-50/40 cursor-pointer"
>
<td className="p-2.5 pl-3.5">
<p className="font-bold text-slate-900">{p.name}</p>
<p className="text-[10px] text-slate-500">
{p.agentsText}{p.unratedCount > 0 ? ` • ${p.unratedCount} unrated` : ''}
</p>
</td>
<td className="p-2.5">
<span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${p.strength.badgeClass}`}>
{p.strength.label}
</span>
<div className="flex items-center gap-1.5 mt-1">
<div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
<div className={`h-full ${p.strength.barClass}`} style={{ width: `${Math.min(100, p.sharePct)}%` }} />
</div>
<span className="text-[10px] text-slate-500 font-semibold">{p.sharePct}%</span>
</div>
</td>
<td className="p-2.5 text-right font-semibold text-slate-700">
{p.ordersCount}
<p className="text-[10px] text-slate-400 font-normal">{p.designsCount} D.NO</p>
</td>
<td className="p-2.5 text-right font-bold text-slate-900">{p.totalPcs.toLocaleString('en-IN')}</td>
<td className="p-2.5 text-right text-[11px] whitespace-nowrap">
<span className="text-slate-500">{p.pendingPcs}</span>
{' / '}
<span className="text-amber-700 font-semibold">{p.packedPcs}</span>
{' / '}
<span className="text-emerald-700 font-semibold">{p.dispatchedPcs}</span>
</td>
<td className="p-2.5 text-right font-extrabold text-[#D81B60] whitespace-nowrap">{formatINR(p.totalValue)}</td>
<td className="p-2.5 pr-3.5 text-right">
<button
type="button"
onClick={e => { e.stopPropagation(); openPartyReport(p.key, p.name); }}
className="px-2 py-1 rounded-lg bg-[#0097A7]/10 text-[#0097A7] text-[10px] font-bold hover:bg-[#0097A7]/20"
>
View
</button>
</td>
</tr>
))}
</tbody>
</table>
</div>
)}
</div>
);
})}

{locationReportData.locations.length === 0 && (
<div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
No locations or parties match the current filters.
</div>
)}
</div>
</div>
)}
</div>
);
}
