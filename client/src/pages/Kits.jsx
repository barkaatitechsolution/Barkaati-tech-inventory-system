import { useEffect, useMemo, useState } from "react";
import { Boxes, Pencil, Plus, Trash2, X } from "lucide-react";
import { api } from "../api";
import Card from "../components/Card.jsx";
import DraftBanner from "../components/DraftBanner.jsx";
import Modal from "../components/Modal.jsx";
import StatCard from "../components/StatCard.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import { Field, Input, Button } from "../components/Field.jsx";
import { fmtMoney } from "../lib/format";
import { useFormDraft } from "../lib/formDraft.js";

const EMPTY = { name: "", sku: "", barcode: "", active: true, items: [{ product_id: "", qty: "1" }] };

function normalizeItems(items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return [{ product_id: "", qty: "1" }];
  return list.map((it) => ({ product_id: String(it.product_id || ""), qty: String(it.qty ?? "1") }));
}

function kitPayload(form) {
  return {
    name: String(form.name || "").trim(),
    sku: String(form.sku || "").trim() || null,
    barcode: String(form.barcode || "").trim() || null,
    active: !!form.active,
    items: (form.items || [])
      .filter((it) => String(it.product_id || "").trim())
      .map((it) => ({ product_id: Number(it.product_id), qty: Number(it.qty) || 0 }))
  };
}

export default function Kits() {
  const [kits, setKits] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(EMPTY);

  const draft = useFormDraft({
    key: showForm ? `kits:${editing ? `edit:${editing.id}` : "new"}` : null,
    value: { form, editingId: editing?.id || null },
    apply: (v) => {
      if (v.form) setForm({ ...EMPTY, ...v.form, items: normalizeItems(v.form.items) });
    },
    active: showForm
  });

  const load = async () => {
    setLoading(true);
    try {
      const [k, p] = await Promise.all([api.kits(), api.productOptions()]);
      setKits(Array.isArray(k) ? k : []);
      setProducts(Array.isArray(p) ? p : []);
      setError(null);
    } catch (e) {
      setError(e.message || "Failed to load kits");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const productOptions = useMemo(
    () =>
      products.map((p) => ({
        value: String(p.id),
        label: p.name,
        hint: [p.sku ? `SKU ${p.sku}` : null, p.barcode ? `Barcode ${p.barcode}` : null, p.unit || null]
          .filter(Boolean)
          .join(" · "),
        searchText: [p.name, p.sku, p.barcode].filter(Boolean).join(" ")
      })),
    [products]
  );
  const productById = useMemo(() => {
    const m = new Map();
    for (const p of products) m.set(String(p.id), p);
    return m;
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return kits;
    return kits.filter((k) =>
      [k.name, k.sku, k.barcode].some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [kits, query]);

  const openNew = () => {
    setEditing(null);
    setForm({ ...EMPTY, items: [{ product_id: "", qty: "1" }] });
    setShowForm(true);
    setError(null);
  };
  const openEdit = (k) => {
    setEditing(k);
    setForm({
      name: k.name || "",
      sku: k.sku || "",
      barcode: k.barcode || "",
      active: k.active !== false,
      items: normalizeItems((k.items || []).map((it) => ({ product_id: it.product_id, qty: it.qty })))
    });
    setShowForm(true);
    setError(null);
  };
  const closeForm = () => { setShowForm(false); setEditing(null); setForm(EMPTY); };

  const setItem = (idx, patch) => {
    setForm((f) => ({ ...f, items: f.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) }));
  };
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, { product_id: "", qty: "1" }] }));
  const removeItem = (idx) => setForm((f) => ({ ...f, items: f.items.length <= 1 ? f.items : f.items.filter((_, i) => i !== idx) }));

  const onSubmit = async (e) => {
    e.preventDefault();
    const payload = kitPayload(form);
    if (!payload.name) { setError("Kit name is required"); return; }
    if (!payload.items.length) { setError("Add at least one product to the kit"); return; }
    if (payload.items.some((it) => !it.product_id || !(Number(it.qty) > 0))) {
      setError("Each kit item needs a product and a quantity greater than 0");
      return;
    }
    const ids = payload.items.map((it) => it.product_id);
    if (new Set(ids).size !== ids.length) { setError("Each product can appear only once in a kit"); return; }
    setSaving(true);
    try {
      if (editing) await api.updateKit(editing.id, payload);
      else await api.createKit(payload);
      await draft.clear();
      closeForm();
      await load();
    } catch (e2) {
      setError(e2.message || "Failed to save kit");
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (k) => {
    if (!window.confirm(`Delete kit "${k.name}"?`)) return;
    try {
      await api.deleteKit(k.id);
      await load();
    } catch (e) {
      setError(e.message || "Failed to delete kit");
    }
  };

  const totalKitValue = (k) =>
    (Array.isArray(k.items) ? k.items : []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.product_selling_price) || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Kits</h1>
          <p className="mt-1 text-sm text-slate-500">Bundle products into a kit. In Sales, adding a kit expands into its component lines.</p>
        </div>
        <Button onClick={openNew}><Plus className="mr-1.5 h-4 w-4" />New Kit</Button>
      </div>

      {error && !showForm && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={Boxes} label="Total Kits" value={kits.length} tone="indigo" />
        <StatCard icon={Boxes} label="Active" value={kits.filter((k) => k.active !== false).length} tone="emerald" />
        <StatCard icon={Boxes} label="Inactive" value={kits.filter((k) => k.active === false).length} tone="slate" />
      </div>

      <Card>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-slate-800">All kits</h2>
          <input
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400 sm:max-w-xs"
            placeholder="Search name / SKU / barcode..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-400">Loading kits…</p>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">No kits found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">SKU / Barcode</th>
                  <th className="px-3 py-2">Components</th>
                  <th className="px-3 py-2">Est. value</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((k) => (
                  <tr key={k.id} className="border-b border-slate-100 align-top">
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-800">{k.name}</div>
                      <div className="mt-1 text-xs text-slate-400">
                        {(k.items || []).slice(0, 3).map((it) => `${it.product_name} x${Number(it.qty)}`).join(", ")}
                        {(k.items || []).length > 3 ? ` +${(k.items || []).length - 3} more` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      <div>{k.sku || <span className="text-slate-300">—</span>}</div>
                      <div className="text-xs text-slate-400">{k.barcode || ""}</div>
                    </td>
                    <td className="px-3 py-3 text-slate-700">{Number(k.item_count || 0)}</td>
                    <td className="px-3 py-3 text-slate-700">{fmtMoney(totalKitValue(k))}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${k.active !== false ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {k.active !== false ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => openEdit(k)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600" title="Edit"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => onDelete(k)} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600" title="Delete"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={showForm} onClose={closeForm} title={editing ? "Edit kit" : "New kit"} wide>
        <form onSubmit={onSubmit} className="space-y-4">
          <DraftBanner draft={draft} />
          {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kit name *">
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Breakfast Bundle" required />
            </Field>
            <Field label="Status">
              <label className="mt-2 inline-flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={!!form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                Active (can be added in Sales)
              </label>
            </Field>
            <Field label="SKU (optional)">
              <Input value={form.sku} onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))} placeholder="KIT-001" />
            </Field>
            <Field label="Barcode (optional)">
              <Input value={form.barcode} onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))} placeholder="Scan or type barcode" />
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700">Components *</p>
                <p className="text-xs text-slate-400">Each product can appear once. Quantity is per 1 kit.</p>
              </div>
              <Button type="button" variant="secondary" onClick={addItem}><Plus className="mr-1 h-4 w-4" />Add product</Button>
            </div>
            <div className="space-y-2">
              {form.items.map((it, idx) => {
                const p = productById.get(String(it.product_id));
                return (
                  <div key={idx} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_140px_40px] sm:items-end">
                    <Field label={idx === 0 ? "Product" : undefined}>
                      <SearchableSelect
                        value={it.product_id}
                        onChange={(e) => setItem(idx, { product_id: e.target.value })}
                        options={productOptions.filter((o) => o.value === String(it.product_id) || !form.items.some((x, xi) => xi !== idx && String(x.product_id) === o.value))}
                        placeholder="Select product"
                        searchPlaceholder="Search product..."
                      />
                    </Field>
                    <Field label={idx === 0 ? "Qty per kit" : undefined}>
                      <Input type="number" min="0.000001" step="any" value={it.qty} onChange={(e) => setItem(idx, { qty: e.target.value })} />
                    </Field>
                    <div className="flex justify-end sm:pb-1">
                      <button type="button" onClick={() => removeItem(idx)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove" disabled={form.items.length <= 1}>
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    {p && (
                      <div className="sm:col-span-3 -mt-1 text-xs text-slate-400">
                        {p.sku ? `SKU ${p.sku}` : ""}{p.sku && p.barcode ? " · " : ""}{p.barcode ? `Barcode ${p.barcode}` : ""}{(p.sku || p.barcode) ? " · " : ""}Price {fmtMoney(p.selling_price)}{p.unit ? ` / ${p.unit}` : ""}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button type="button" variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create kit"}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
