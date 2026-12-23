import { useEffect, useMemo, useState } from "react";
import { useDebouncedState } from "../lib/useDebounced.js";
import { Plus, Search, Pencil, Trash2, Building2, Calendar, MapPin, Wallet } from "lucide-react";
import { api } from "../api.js";
import Card from "../components/Card.jsx";
import Modal from "../components/Modal.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import DraftBanner from "../components/DraftBanner.jsx";
import { Field, Input, Textarea, Button } from "../components/Field.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import Pagination from "../components/Pagination.jsx";
import { fmtMoney, fmtDate } from "../lib/format.js";
import { useFormDraft, useDraftReopen } from "../lib/formDraft.js";

const PAGE_SIZE = 20;
const BILL_TYPES = ["Rent", "Electricity", "Water", "Internet", "Gas", "Maintenance", "Other"].map((v) => ({ value: v, label: v }));
const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank Transfer" },
  { value: "online", label: "UPI / Online" }
];

const monthNow = () => new Date().toISOString().slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = () => ({
  location_id: "",
  location_name: "",
  bill_type: "Rent",
  period_month: monthNow(),
  amount_due: "",
  amount_paid: "",
  due_date: "",
  paid_date: "",
  payment_method: "cash",
  reference_no: "",
  note: ""
});

function statusOf(due, paid) {
  const d = Number(due) || 0;
  const p = Number(paid) || 0;
  if (p <= 0) return "unpaid";
  if (p + 0.009 < d) return "partial";
  return "paid";
}

const STATUS_META = {
  paid: { label: "Paid", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  partial: { label: "Partial", cls: "bg-amber-50 text-amber-700 ring-amber-200" },
  unpaid: { label: "Unpaid", cls: "bg-rose-50 text-rose-700 ring-rose-200" }
};

export default function FacilityBills() {
  const [rows, setRows] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch, debouncedSearch] = useDebouncedState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [toast, setToast] = useState(null);

  const [locOpen, setLocOpen] = useState(false);
  const [locName, setLocName] = useState("");
  const [locEditing, setLocEditing] = useState(null);
  const [locSaving, setLocSaving] = useState(false);
  const [locError, setLocError] = useState(null);

  const draft = useFormDraft({
    key: editing ? `facility-bills:edit:${editing.id}` : "facility-bills:new",
    value: { form, editingId: editing?.id || null },
    apply: (v) => { if (v.form) setForm(v.form); },
    active: open
  });
  useDraftReopen({ prefix: "facility-bills", open, onReopen: () => { if (!editing) setOpen(true); } });

  const load = async () => {
    setLoading(true);
    try {
      const [bills, locs] = await Promise.all([api.facilityBills(), api.facilityLocations()]);
      setRows(Array.isArray(bills) ? bills : []);
      setLocations(Array.isArray(locs) ? locs : []);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2400); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { setPage(1); }, [debouncedSearch, typeFilter, statusFilter, locationFilter]);

  const locationOptions = useMemo(
    () => [{ value: "", label: "Select location" }, ...locations.map((l) => ({ value: String(l.id), label: l.name }))],
    [locations]
  );
  const filterLocationOptions = useMemo(
    () => [{ value: "", label: "All locations" }, ...locations.map((l) => ({ value: String(l.id), label: l.name }))],
    [locations]
  );

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return rows.filter((r) => {
      const hay = [r.location_name, r.bill_type, r.period_month, r.reference_no, r.note, r.status].filter(Boolean).join(" ").toLowerCase();
      const matchesQ = !q || hay.includes(q);
      const matchesType = !typeFilter || r.bill_type === typeFilter;
      const matchesStatus = !statusFilter || r.status === statusFilter;
      const matchesLoc = !locationFilter || String(r.location_id || "") === String(locationFilter);
      return matchesQ && matchesType && matchesStatus && matchesLoc;
    });
  }, [rows, debouncedSearch, typeFilter, statusFilter, locationFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const stats = useMemo(() => {
    const due = rows.reduce((a, r) => a + (Number(r.amount_due) || 0), 0);
    const paid = rows.reduce((a, r) => a + (Number(r.amount_paid) || 0), 0);
    const outstanding = Math.max(0, due - paid);
    const unpaidCount = rows.filter((r) => (Number(r.amount_paid) || 0) < (Number(r.amount_due) || 0)).length;
    return { due, paid, outstanding, unpaidCount };
  }, [rows]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY());
    setFormError(null);
    setOpen(true);
  };

  const openEdit = (r) => {
    setEditing(r);
    setForm({
      location_id: r.location_id ? String(r.location_id) : "",
      location_name: r.location_name || "",
      bill_type: r.bill_type || "Rent",
      period_month: r.period_month ? String(r.period_month).slice(0, 7) : monthNow(),
      amount_due: r.amount_due ?? "",
      amount_paid: r.amount_paid ?? "",
      due_date: r.due_date ? String(r.due_date).slice(0, 10) : "",
      paid_date: r.paid_date ? String(r.paid_date).slice(0, 10) : "",
      payment_method: r.payment_method || "cash",
      reference_no: r.reference_no || "",
      note: r.note || ""
    });
    setFormError(null);
    setOpen(true);
  };

  const setField = (k, v) => setForm((prev) => {
    const next = { ...prev, [k]: v };
    if ((k === "amount_paid" || k === "amount_due") && !next.paid_date) {
      const st = statusOf(next.amount_due, next.amount_paid);
      if (st !== "unpaid") next.paid_date = today();
    }
    return next;
  });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    const payload = {
      ...form,
      location_id: form.location_id ? Number(form.location_id) : null,
      amount_due: Number(form.amount_due) || 0,
      amount_paid: Number(form.amount_paid) || 0,
      period_month: form.period_month ? `${form.period_month}-01` : ""
    };
    try {
      if (editing) await api.updateFacilityBill(editing.id, payload);
      else await api.createFacilityBill(payload);
      setOpen(false);
      setEditing(null);
      await draft.clear();
      setToast(editing ? "Bill updated" : "Bill added");
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    try {
      await api.deleteFacilityBill(toDelete.id);
      setToDelete(null);
      setToast("Bill deleted");
      await load();
    } catch (err) {
      setError(err.message);
      setToDelete(null);
    }
  };

  const saveLocation = async () => {
    const name = locName.trim();
    if (!name) { setLocError("Location name is required"); return; }
    setLocSaving(true);
    setLocError(null);
    try {
      if (locEditing) await api.updateFacilityLocation(locEditing.id, { name });
      else await api.createFacilityLocation({ name });
      const locs = await api.facilityLocations();
      setLocations(Array.isArray(locs) ? locs : []);
      const match = (Array.isArray(locs) ? locs : []).find((l) => l.name.toLowerCase() === name.toLowerCase());
      if (match && !editing) setForm((f) => ({ ...f, location_id: String(match.id), location_name: match.name }));
      setLocEditing(null);
      setLocName("");
      setLocOpen(false);
      setToast(locEditing ? "Location updated" : "Location added");
    } catch (err) {
      setLocError(err.message);
    } finally {
      setLocSaving(false);
    }
  };

  const removeLocation = async (loc) => {
    if (!window.confirm(`Delete location "${loc.name}"? Existing bills will keep the location name.`)) return;
    try {
      await api.deleteFacilityLocation(loc.id);
      setLocations(await api.facilityLocations());
      if (String(form.location_id) === String(loc.id)) setForm((f) => ({ ...f, location_id: "" }));
    } catch (err) {
      setLocError(err.message);
    }
  };

  const computedStatus = statusOf(form.amount_due, form.amount_paid);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="!p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Total Due</p><p className="mt-1 text-xl font-bold text-slate-800">{fmtMoney(stats.due)}</p></Card>
        <Card className="!p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Paid</p><p className="mt-1 text-xl font-bold text-emerald-600">{fmtMoney(stats.paid)}</p></Card>
        <Card className="!p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Outstanding</p><p className="mt-1 text-xl font-bold text-rose-600">{fmtMoney(stats.outstanding)}</p></Card>
        <Card className="!p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Unpaid / Partial</p><p className="mt-1 text-xl font-bold text-amber-600">{stats.unpaidCount}</p></Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search rent/bills…" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
        </div>
        <SearchableSelect value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} options={filterLocationOptions} placeholder="All locations" searchPlaceholder="Search locations..." className="w-full sm:w-44" />
        <SearchableSelect value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} options={[{ value: "", label: "All types" }, ...BILL_TYPES]} placeholder="All types" searchPlaceholder="Search types..." className="w-full sm:w-40" />
        <SearchableSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} options={[{ value: "", label: "All status" }, { value: "unpaid", label: "Unpaid" }, { value: "partial", label: "Partial" }, { value: "paid", label: "Paid" }]} placeholder="All status" searchPlaceholder="Search..." className="w-full sm:w-36" />
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={() => { setLocEditing(null); setLocName(""); setLocError(null); setLocOpen(true); }}><MapPin className="h-4 w-4" /> Locations</Button>
          <Button onClick={openCreate}><Plus className="h-4 w-4" /> Add Bill</Button>
        </div>
      </div>

      <Card className="!p-0">
        {loading ? (
          <div className="space-y-3 p-5">{[0,1,2,3,4].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-50" />)}</div>
        ) : error ? (
          <p className="p-5 text-sm text-rose-600">Failed to load bills: {error}</p>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Building2 className="h-7 w-7" /></div>
            <p className="mt-3 text-sm font-semibold text-slate-800">No rent or bills yet</p>
            <p className="mt-1 text-sm text-slate-500">Track store/godown rent, electricity and other monthly bills here.</p>
            <div className="mt-4"><Button onClick={openCreate}><Plus className="h-4 w-4" /> Add first bill</Button></div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <th className="px-5 py-3">Location / Type</th>
                    <th className="px-3 py-3">Month</th>
                    <th className="px-3 py-3 text-right">Due</th>
                    <th className="px-3 py-3 text-right">Paid</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Due date</th>
                    <th className="px-3 py-3">Note</th>
                    <th className="w-20 px-5 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((r) => {
                    const st = STATUS_META[r.status] || STATUS_META.unpaid;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-800">{r.location_name || "—"}</p>
                          <p className="text-xs text-slate-500">{r.bill_type}</p>
                        </td>
                        <td className="px-3 py-3 text-slate-600">{String(r.period_month || "").slice(0, 7) || "—"}</td>
                        <td className="px-3 py-3 text-right font-medium text-slate-800">{fmtMoney(r.amount_due)}</td>
                        <td className="px-3 py-3 text-right text-slate-700">{fmtMoney(r.amount_paid)}</td>
                        <td className="px-3 py-3"><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${st.cls}`}>{st.label}</span></td>
                        <td className="px-3 py-3 text-slate-500">{r.due_date ? fmtDate(r.due_date) : "—"}</td>
                        <td className="max-w-[220px] truncate px-3 py-3 text-slate-500" title={r.note || r.reference_no || ""}>{r.note || r.reference_no || "—"}</td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button type="button" onClick={() => openEdit(r)} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600" aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                            <button type="button" onClick={() => setToDelete(r)} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 px-4 py-2">
              <Pagination page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} />
            </div>
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "Edit Rent / Bill" : "Add Rent / Bill"}
        subtitle="Track monthly rent, electricity and other facility bills."
        footer={
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">Paid bills sync into Expenses automatically.</p>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" form="facility-bill-form" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add bill"}</Button>
            </div>
          </div>
        }
      >
        <DraftBanner draft={draft} />
        <form id="facility-bill-form" onSubmit={save} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Location" required>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <SearchableSelect value={form.location_id} onChange={(e) => { const id = e.target.value; const loc = locations.find((l) => String(l.id) === String(id)); setForm((f) => ({ ...f, location_id: id, location_name: loc?.name || f.location_name })); }} options={locationOptions} placeholder="Select location" searchPlaceholder="Search locations..." />
                </div>
                <button type="button" onClick={() => { setLocEditing(null); setLocName(""); setLocError(null); setLocOpen(true); }} className="shrink-0 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-600 hover:bg-slate-50">Add</button>
              </div>
            </Field>
            <Field label="Bill type" required>
              <SearchableSelect value={form.bill_type} onChange={(e) => setField("bill_type", e.target.value)} options={BILL_TYPES} placeholder="Select type" searchPlaceholder="Search types..." />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Billing month" required>
              <Input type="month" value={form.period_month} onChange={(e) => setField("period_month", e.target.value)} required />
            </Field>
            <Field label="Amount due" required>
              <Input type="number" min="0" step="0.01" value={form.amount_due} onChange={(e) => setField("amount_due", e.target.value)} placeholder="0.00" required />
            </Field>
            <Field label="Amount paid">
              <Input type="number" min="0" step="0.01" value={form.amount_paid} onChange={(e) => setField("amount_paid", e.target.value)} placeholder="0.00" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Due date">
              <Input type="date" value={form.due_date} onChange={(e) => setField("due_date", e.target.value)} />
            </Field>
            <Field label="Paid date">
              <Input type="date" value={form.paid_date} onChange={(e) => setField("paid_date", e.target.value)} />
            </Field>
            <Field label="Payment method">
              <SearchableSelect value={form.payment_method} onChange={(e) => setField("payment_method", e.target.value)} options={METHODS} placeholder="Select method" searchPlaceholder="Search..." />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reference / bill no">
              <Input value={form.reference_no} onChange={(e) => setField("reference_no", e.target.value)} placeholder="Meter no / bill no / reference" />
            </Field>
            <Field label="Status">
              <div className="flex h-[42px] items-center">
                <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ${(STATUS_META[computedStatus] || STATUS_META.unpaid).cls}`}>{(STATUS_META[computedStatus] || STATUS_META.unpaid).label}</span>
                <span className="ml-2 text-xs text-slate-400">Auto from amounts</span>
              </div>
            </Field>
          </div>
          <Field label="Note">
            <Textarea rows={2} value={form.note} onChange={(e) => setField("note", e.target.value)} placeholder="Optional note" />
          </Field>
          {formError && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{formError}</p>}
        </form>
      </Modal>

      <Modal
        open={locOpen}
        onClose={() => setLocOpen(false)}
        title={locEditing ? "Edit Location" : "Manage Locations"}
        subtitle="Add store, godown or other locations."
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setLocOpen(false)}>Close</Button>
            <Button type="button" onClick={saveLocation} disabled={locSaving}>{locSaving ? "Saving…" : locEditing ? "Save location" : "Add location"}</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Field label={locEditing ? "Location name" : "New location"}>
            <Input value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="e.g. Store, Godown, Warehouse" />
          </Field>
          {locError && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{locError}</p>}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Saved locations</p>
            {locations.length === 0 ? (
              <p className="text-sm text-slate-500">No locations yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {locations.map((loc) => (
                  <div key={loc.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-sm text-slate-700">{loc.name}</span>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => { setLocEditing(loc); setLocName(loc.name); setLocError(null); }} className="rounded-lg p-1.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600" aria-label="Edit location"><Pencil className="h-4 w-4" /></button>
                      <button type="button" onClick={() => removeLocation(loc)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500" aria-label="Delete location"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        title="Delete bill?"
        message={`This will delete the bill and its synced expense entry.${toDelete ? ` (${toDelete.bill_type} · ${toDelete.location_name || "Location"} · ${String(toDelete.period_month || "").slice(0, 7)})` : ""}`}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />

      {toast && <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-2xl">{toast}</div>}
    </div>
  );
}
