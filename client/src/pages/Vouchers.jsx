import { useCallback, useEffect, useMemo, useState } from "react";
import { TicketPercent, Plus, Printer, Trash2, Pencil, ChevronDown, ChevronUp, BadgePercent, Wallet, Gift, MessageCircle } from "lucide-react";
import { api } from "../api.js";
import { getStoreInfo } from "../lib/storeInfo.js";
import { printVoucherCards } from "../lib/receipt.js";
import { fmtMoney, fmtDate, toDateInput } from "../lib/format.js";
import { useFormDraft, useDraftReopen } from "../lib/formDraft.js";
import { buildVoucherWhatsAppText, sendWhatsApp as openWhatsApp } from "../lib/whatsapp.js";
import Card from "../components/Card.jsx";
import Modal from "../components/Modal.jsx";
import DraftBanner from "../components/DraftBanner.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import { Field, Input, Button } from "../components/Field.jsx";

const statusBadge = (s) => {
  const map = {
    active: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
    upcoming: "border-amber-400/30 bg-amber-400/10 text-amber-300",
    ended: "border-white/10 bg-white/5 text-slate-400"
  };
  const dot = {
    active: "bg-emerald-400",
    upcoming: "bg-amber-400",
    ended: "bg-slate-500"
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${
        map[s] || map.active
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot[s] || dot.active}`} />
      {s}
    </span>
  );
};

const darkButton =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40";

const darkIconButton =
  "rounded-md p-1.5 text-slate-500 transition hover:bg-white/10 hover:text-slate-200";

const couponStatus = (v) => {
  const used = v.status === "used" || v.status === "redeemed";
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
        used
          ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
          : "border-indigo-400/30 bg-indigo-400/10 text-indigo-300"
      }`}
    >
      {used ? "Used" : "Issued"}
    </span>
  );
};

const discountLabel = (c) =>
  c.discount_type === "percent" ? `${Number(c.discount_value) || 0}% OFF` : `Rs ${Number(c.discount_value) || 0} OFF`;

const campaignTiers = (c) => {
  let tiers = c.tiers;
  if (typeof tiers === "string") {
    try {
      tiers = JSON.parse(tiers);
    } catch {
      tiers = [];
    }
  }
  if (Array.isArray(tiers) && tiers.length > 0) {
    return tiers
      .slice()
      .sort((a, b) => (Number(a.min_total) || 0) - (Number(b.min_total) || 0))
      .map((t) => ({
        min_total: Number(t.min_total) || 0,
        discount_type:
          t.discount_type === "percent" || t.discount_type === "rupee" ? t.discount_type : c.discount_type,
        discount_value: Number(t.discount_value) || 0
      }));
  }
  return [
    {
      min_total: Number(c.min_total) || 0,
      discount_type: c.discount_type,
      discount_value: Number(c.discount_value) || 0
    }
  ];
};

const tiersForForm = (c) =>
  campaignTiers(c).map((t) => ({
    min_total: String(t.min_total),
    discount_value: String(t.discount_value || "")
  }));

const voucherForPrint = (v, c) => ({
  code: v.code,
  campaign_name: c.name,
  discount_type: v.discount_type || c.discount_type,
  discount_value: v.discount_value != null ? v.discount_value : c.discount_value,
  min_total: v.min_total != null ? v.min_total : c.min_total,
  months: v.months != null ? v.months : c.months,
  customer_name: v.customer_name,
  status: v.status,
  uses_left: v.uses_left,
  valid_through: v.valid_through || c.valid_through
});

export default function Vouchers() {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [builder, setBuilder] = useState({ open: false, editing: null });
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);

  const [expanded, setExpanded] = useState(null);
  const [vouchers, setVouchers] = useState([]);
  const [vFilter, setVFilter] = useState("all");
  const [vLoading, setVLoading] = useState(false);

  const [confirm, setConfirm] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [give, setGive] = useState(null);
  const [giving, setGiving] = useState(false);
  const [given, setGiven] = useState(null);

  const draft = useFormDraft({
    key: `vouchers:${builder.editing ? `edit:${builder.editing.id}` : "new"}`,
    value: { form, builder },
    apply: (v) => {
      if (v.form) setForm(v.form);
      if (v.builder) setBuilder(v.builder);
    },
    active: builder.open
  });

  useDraftReopen({
    prefix: "vouchers",
    open: builder.open,
    session: builder.editing?.id ?? null,
    onReopen: (id) => {
      setBuilder({ open: true, editing: id ? { id } : null });
    }
  });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const campaignRows = await api.voucherCampaigns();
        if (!active) return;
        setCampaigns(campaignRows || []);
        setError(null);
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadCampaigns = async () => {
    try {
      setCampaigns(await api.voucherCampaigns());
    } catch (e) {
      setToast(e.message);
    }
  };

  const loadVouchers = async (campaignId, filter = vFilter) => {
    setVLoading(true);
    try {
      const qs = `campaign_id=${campaignId}${filter !== "all" ? `&status=${filter}` : ""}`;
      setVouchers(await api.vouchers(qs));
    } catch (e) {
      setToast(e.message);
    } finally {
      setVLoading(false);
    }
  };

  const toggleExpand = async (id) => {
    if (expanded === id) {
      setExpanded(null);
      setVouchers([]);
      return;
    }
    setExpanded(id);
    setVFilter("all");
    await loadVouchers(id, "all");
  };

  const stats = useMemo(() => {
    return campaigns.reduce(
      (a, c) => {
        a.active += c.computed_status === "active" ? 1 : 0;
        a.issued += Number(c.issued_count) || 0;
        a.redeemed += Number(c.redeemed_count) || 0;
        return a;
      },
      { campaigns: campaigns.length, active: 0, issued: 0, redeemed: 0 }
    );
  }, [campaigns]);

  const mergeCustomers = useCallback((incoming) => {
    const list = (Array.isArray(incoming) ? incoming : [incoming]).filter(Boolean);
    if (!list.length) return;
    setCustomers((prev) => {
      const map = new Map(prev.map((c) => [String(c.id), c]));
      for (const row of list) map.set(String(row.id), { ...(map.get(String(row.id)) || {}), ...row });
      return [...map.values()];
    });
  }, []);

  const searchCustomerOptions = useCallback(async (query) => {
    const rows = await api.customerSearch(query, 30);
    mergeCustomers(rows);
    return rows.map((c) => ({
      value: String(c.id),
      label: c.phone ? `${c.name} · ${c.phone}` : c.name,
      searchText: c.name,
      keywords: [c.phone, c.barcode, c.card_no].filter(Boolean)
    }));
  }, [mergeCustomers]);

  const giveOffers = useMemo(
    () => (give ? campaignTiers(give.campaign) : []),
    [give]
  );

  const canGiveVoucher = (c) =>
    c.computed_status !== "ended" &&
    Number(c.issue_limit) > Number(c.issued_count);

  const openGive = (c) => {
    setGive({
      campaign: c,
      customerId: "",
      customerName: "",
      customerPhone: "",
      tierIndex: 0
    });
  };

  const pickGiveCustomer = (event) => {
    const id = event.target.value;
    const customer = customers.find((c) => String(c.id) === String(id));
    setGive((g) =>
      g
        ? {
            ...g,
            customerId: id,
            customerName: customer?.name || g.customerName,
            customerPhone: customer?.phone || g.customerPhone
          }
        : g
    );
  };

  const submitGive = async () => {
    if (!give) return;
    if (!give.customerName.trim()) {
      setToast("Enter the customer name");
      return;
    }
    const tier = giveOffers[give.tierIndex] || giveOffers[0];
    if (!tier) {
      setToast("This voucher building has no offer");
      return;
    }
    setGiving(true);
    try {
      const voucher = await api.issueManualVoucher({
        campaign_id: give.campaign.id,
        customer_id: give.customerId || null,
        customer_name: give.customerName.trim(),
        customer_phone: give.customerPhone.trim() || null,
        discount_type: tier.discount_type,
        discount_value: tier.discount_value,
        min_total: tier.min_total
      });
      setGiven({ voucher, campaign: give.campaign });
      setGive(null);
      setToast("Voucher issued");
      await loadCampaigns();
      if (expanded === give.campaign.id) await loadVouchers(give.campaign.id, vFilter);
    } catch (e) {
      setToast(e.message);
    } finally {
      setGiving(false);
    }
  };

  const printGivenVoucher = () => {
    if (!given) return;
    printVoucherCards(getStoreInfo(), [voucherForPrint(given.voucher, given.campaign)]);
  };

  const whatsappGivenVoucher = () => {
    if (!given) return;
    const voucher = given.voucher;
    openWhatsApp(
      buildVoucherWhatsAppText(getStoreInfo(), voucher),
      voucher.customer_phone || ""
    );
  };

  const openCreate = () => {
    setForm(emptyForm());
    setBuilder({ open: true, editing: null });
  };

  const openEdit = (c) => {
    setForm({
      name: c.name || "",
      discount_type: c.discount_type || "rupee",
      quantity: String(c.quantity != null ? c.quantity : 1000),
      issue_limit: String(c.issue_limit != null ? c.issue_limit : 300),
      months: String(c.months != null ? c.months : 5),
      start: c.start_date ? toDateInput(c.start_date) : "",
      end: c.end_date ? toDateInput(c.end_date) : "",
      monthStart: c.month_count_start ? toDateInput(c.month_count_start) : "",
      tiers: tiersForForm(c)
    });
    setBuilder({ open: true, editing: c });
  };

  const addTier = () =>
    setForm((f) => ({ ...f, tiers: [...f.tiers, { min_total: "", discount_value: "" }] }));

  const updateTier = (index, key, value) =>
    setForm((f) => ({
      ...f,
      tiers: f.tiers.map((t, i) => (i === index ? { ...t, [key]: value } : t))
    }));

  const removeTier = (index) =>
    setForm((f) => ({ ...f, tiers: f.tiers.filter((_, i) => i !== index) }));

  const submitBuilder = async () => {
    if (!form.name.trim()) {
      setToast("Enter a voucher name");
      return;
    }
    const tiers = form.tiers.map((t) => ({
      min_total: Math.max(0, Number(t.min_total) || 0),
      discount_value: Number(t.discount_value)
    }));
    if (tiers.some((t) => !Number.isFinite(t.discount_value) || t.discount_value <= 0)) {
      setToast("Enter a discount greater than zero on every offer");
      return;
    }
    const seen = new Set();
    if (
      tiers.some((t) => {
        const key = String(t.min_total);
        if (seen.has(key)) return true;
        seen.add(key);
        return false;
      })
    ) {
      setToast("Each offer needs a different minimum bill amount");
      return;
    }
    tiers.sort((a, b) => a.min_total - b.min_total);
    const primary = tiers[0];
    const months = Math.round(Number(form.months));
    if (!months || months < 1 || months > 24) {
      setToast("Months must be between 1 and 24");
      return;
    }
    if (form.start && form.end && form.start > form.end) {
      setToast("Issue end date must be on or after the start date");
      return;
    }
    if (form.monthStart && form.start && form.monthStart < form.start) {
      setToast("Month-count start must be on or after the issue start date");
      return;
    }
    const payload = {
      name: form.name.trim(),
      discount_type: form.discount_type,
      discount_value: primary.discount_value,
      quantity: Math.max(0, Number(form.quantity) || 0),
      issue_limit: Math.max(0, Number(form.issue_limit) || 0),
      min_total: primary.min_total,
      months,
      start_date: form.start || null,
      end_date: form.end || null,
      month_count_start: form.monthStart || null,
      tiers: tiers.map((t) => ({ ...t, discount_type: form.discount_type }))
    };
    setSaving(true);
    try {
      if (builder.editing) {
        await api.updateVoucherCampaign(builder.editing.id, payload);
        setToast("Voucher building updated");
      } else {
        await api.createVoucherCampaign(payload);
        setToast("Voucher building created");
      }
      setBuilder({ open: false, editing: null });
      await draft.clear();
      await loadCampaigns();
    } catch (e) {
      setToast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const printPreview = () => {
    const tier = form.tiers[0] || { min_total: 0, discount_value: 0 };
    printVoucherCards(getStoreInfo(), [
      {
        code: "____",
        campaign_name: form.name.trim() || "Offer",
        discount_type: form.discount_type,
        discount_value: tier.discount_value,
        min_total: tier.min_total,
        months: form.months || 5,
        customer_name: "",
        status: "issued"
      }
    ]);
  };

  const printCampaignVouchers = async (c) => {
    try {
      // Print the whole building, not just whichever voucher rows happen to be
      // expanded (or filtered) on screen at the moment.
      const list = await api.vouchers(`campaign_id=${c.id}`);
      const items = list.map((v) => voucherForPrint(v, c));
      if (items.length === 0) {
        setToast("No vouchers issued for this building yet");
        return;
      }
      printVoucherCards(getStoreInfo(), items);
    } catch (e) {
      setToast(e.message);
    }
  };

  const removeCampaign = async () => {
    try {
      await api.deleteVoucherCampaign(confirm.id);
      setConfirm(null);
      setToast("Voucher building deleted");
      if (expanded === confirm.id) {
        setExpanded(null);
        setVouchers([]);
      }
      await loadCampaigns();
    } catch (e) {
      setToast(e.message);
    }
  };

  const removeVoucher = async () => {
    try {
      await api.deleteVoucher(confirm.id);
      setConfirm(null);
      setToast("Voucher deleted");
      await loadVouchers(expanded, vFilter);
      await loadCampaigns();
    } catch (e) {
      setToast(e.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <TicketPercent className="h-6 w-6" />
          </div>
          <div>
            <p className="font-bold text-slate-900">Voucher Buildings</p>
            <p className="text-xs text-slate-500">
              Build a voucher, pick an offer period — the first customers who buy get a 6-character code printed on their bill, usable once every month
            </p>
          </div>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus className="h-4 w-4" /> Build voucher
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Buildings", value: stats.campaigns, cls: "text-slate-800" },
          { label: "Active now", value: stats.active, cls: "text-indigo-600" },
          { label: "Vouchers issued", value: stats.issued, cls: "text-amber-600" },
          { label: "Vouchers used", value: stats.redeemed, cls: "text-emerald-600" }
        ].map((s) => (
          <Card key={s.label} className="px-4 py-3 text-center">
            <p className={`text-lg font-bold ${s.cls}`}>{s.value}</p>
            <p className="text-[10px] text-slate-400">{s.label}</p>
          </Card>
        ))}
      </div>

      {error ? (
        <p className="text-sm text-rose-600">Failed to load voucher buildings: {error}</p>
      ) : loading ? (
        <p className="text-sm text-slate-400">Loading…</p>
      ) : campaigns.length === 0 ? (
        <Card className="p-10 text-center">
          <TicketPercent className="mx-auto h-10 w-10 text-slate-200" />
          <p className="mt-3 font-semibold text-slate-700">No voucher buildings yet</p>
<p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
              Build one — e.g. "Holi 2026", Rs 200 off on minimum shopping of Rs 2000, valid for the next 5 months, once every month.
            </p>
          <Button className="mt-4" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Build voucher
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const pct = c.issue_limit > 0 ? Math.min(100, Math.round((Number(c.issued_count) / c.issue_limit) * 100)) : 0;
            const remaining = Math.max(0, (Number(c.issue_limit) || 0) - (Number(c.issued_count) || 0));
            const offers = campaignTiers(c);
            return (
              <Card
                key={c.id}
                className="relative overflow-hidden !rounded-lg !border-0 !bg-slate-900 !p-5 !ring-white/10 !shadow-[0_20px_50px_-24px_rgba(2,6,23,0.9)]"
              >
                <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-amber-400/10 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-24 -left-16 h-48 w-48 rounded-full bg-indigo-500/10 blur-3xl" />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/40 to-transparent" />

                <div className="relative flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-bold tracking-tight text-white">{c.name}</p>
                      {statusBadge(c.computed_status)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openGive(c)}
                      disabled={!canGiveVoucher(c)}
                      className={darkButton}
                      title={
                        c.computed_status === "ended"
                          ? "This voucher building has ended"
                          : Number(c.issued_count) >= Number(c.issue_limit)
                            ? "Issue limit reached"
                            : "Give a voucher without a purchase"
                      }
                    >
                      <Gift className="h-4 w-4" /> Give
                    </button>
                    <button
                      type="button"
                      onClick={() => printCampaignVouchers(c)}
                      disabled={!(Number(c.issued_count) > 0)}
                      className={darkButton}
                    >
                      <Printer className="h-4 w-4" /> Print ({Number(c.issued_count) || 0})
                    </button>
                    <button onClick={() => openEdit(c)} className={`${darkIconButton} hover:text-amber-300`} aria-label="Edit">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setConfirm({ kind: "campaign", id: c.id, name: c.name })}
                      className={`${darkIconButton} hover:bg-rose-400/10 hover:text-rose-300`}
                      aria-label="Delete building"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <button onClick={() => toggleExpand(c.id)} className={darkIconButton} aria-label="Toggle vouchers">
                      {expanded === c.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="relative mt-3">
                  {offers.length === 1 ? (
                    <div className="relative overflow-hidden rounded-md border border-amber-400/20 bg-gradient-to-r from-amber-400/[0.12] via-amber-400/[0.04] to-transparent">
                      <span className="absolute inset-y-0 left-0 w-1 bg-amber-400/80" />
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3 pl-4 pr-4">
                        <span className="text-xl font-black tracking-tight text-amber-200">
                          {discountLabel(offers[0])}
                        </span>
                        <span className="text-xs text-slate-400">
                          {offers[0].min_total > 0 ? (
                            <>
                              on a minimum bill of{" "}
                              <b className="font-semibold text-slate-100">{fmtMoney(offers[0].min_total)}</b>
                            </>
                          ) : (
                            "on any bill"
                          )}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {offers.map((tier, index) => (
                        <div
                          key={index}
                          className="relative flex items-center justify-between gap-3 overflow-hidden rounded-md border border-white/10 bg-white/[0.04] py-2 pl-4 pr-3"
                        >
                          <span className="absolute inset-y-0 left-0 w-0.5 bg-amber-400/70" />
                          <span className="text-sm font-bold text-amber-200">{discountLabel(tier)}</span>
                          <span className="text-[11px] text-slate-400">
                            {tier.min_total > 0 ? `on ${fmtMoney(tier.min_total)}+` : "any bill"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                    <span>
                      Issue {c.start_date ? fmtDate(c.start_date) : "anytime"}
                      {c.end_date ? ` to ${fmtDate(c.end_date)}` : ""}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span>
                      Valid {c.months || 0} month{(c.months || 0) > 1 ? "s" : ""}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span>Once per month</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-500">Print target · {c.quantity || 0}</span>
                  </div>
                </div>

                <div className="relative mt-4 flex flex-wrap items-center gap-3">
                  <div className="h-2 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 via-amber-300 to-indigo-400 shadow-[0_0_12px_rgba(251,191,36,0.45)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <span className="font-semibold text-slate-200">{c.issued_count} issued</span>
                    <span className="text-slate-400">{remaining} left · limit {c.issue_limit}</span>
                    <span className="font-semibold text-emerald-300">{c.redeemed_count} used</span>
                  </div>
                </div>

                {expanded === c.id && (
                  <div className="relative mt-4 border-t border-white/10 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-200">Issued vouchers</p>
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { key: "all", label: "All" },
                          { key: "issued", label: "Issued" },
                          { key: "used", label: "Used" }
                        ].map((f) => (
                          <button
                            key={f.key}
                            onClick={() => {
                              setVFilter(f.key);
                              loadVouchers(c.id, f.key);
                            }}
                            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                              vFilter === f.key
                                ? "bg-amber-400 text-slate-950 shadow-sm"
                                : "text-slate-400 hover:bg-white/10 hover:text-slate-200"
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {vLoading ? (
                      <p className="py-3 text-xs text-slate-400">Loading…</p>
                    ) : vouchers.length === 0 ? (
                      <p className="py-3 text-xs text-slate-400">
                        No vouchers yet. Vouchers auto-generate on bills inside the issue window that meet the minimum bill amount (first {c.issue_limit}).
                      </p>
                    ) : (
                      <>
                        <div className="mt-2 space-y-2 sm:hidden">
                          {vouchers.map((v) => (
                            <div key={v.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-base font-bold text-amber-300">{v.code}</span>
                                {couponStatus(v)}
                              </div>
                              <p className="mt-1 flex flex-wrap items-center gap-1.5 truncate text-xs text-slate-300">
                                <span className="truncate">{v.customer_name || "No customer name"}</span>
                                {v.is_manual && (
                                  <span className="inline-flex rounded-full border border-violet-400/30 bg-violet-400/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-300">
                                    Manual
                                  </span>
                                )}
                              </p>
                              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-400">
                                <span>
                                  Bill {v.bill_id ? `#${v.bill_id}` : "—"} · {v.issued_at ? fmtDate(v.issued_at) : "—"}
                                </span>
                                <span>
                                  {v.use_count > 0 ? (
                                    <>
                                      <span className="font-semibold text-emerald-300">{v.use_count}</span>
                                      <span>/{v.months || 0} · left {v.uses_left}</span>
                                      {v.used_this_month ? <span className="ml-1 text-amber-300">(this month ✓)</span> : null}
                                    </>
                                  ) : (
                                    <span>0/{v.months || 0}</span>
                                  )}
                                </span>
                              </div>
                              <div className="mt-2 flex items-center gap-1 border-t border-white/10 pt-2">
                                <button
                                  type="button"
                                  className={`${darkButton} !px-2.5 !py-1.5`}
                                  onClick={() =>
                                    printVoucherCards(getStoreInfo(), [voucherForPrint(v, c)])
                                  }
                                >
                                  <Printer className="h-3.5 w-3.5" /> Print card
                                </button>
                                <button
                                  onClick={() => setConfirm({ kind: "voucher", id: v.id, name: v.code })}
                                  className={`${darkIconButton} hover:bg-rose-400/10 hover:text-rose-300`}
                                  aria-label="Delete voucher"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 hidden overflow-x-auto rounded-md border border-white/10 bg-white/[0.02] sm:block">
                          <table className="w-full min-w-[680px] text-sm">
                            <thead>
                              <tr className="border-b border-white/10 text-left text-[11px] uppercase tracking-wider text-slate-500">
                                <th className="px-2 py-2 font-semibold">Code</th>
                                <th className="px-2 py-2 font-semibold">Customer</th>
                                <th className="px-2 py-2 font-semibold">Issue bill</th>
                                <th className="px-2 py-2 font-semibold">Issued on</th>
                                <th className="px-2 py-2 font-semibold">Uses</th>
                                <th className="px-2 py-2 font-semibold">Status</th>
                                <th className="px-2 py-2" />
                              </tr>
                            </thead>
                            <tbody>
                              {vouchers.map((v) => (
                                <tr key={v.id} className="border-b border-white/5 transition hover:bg-white/[0.04]">
                                  <td className="px-2 py-2 font-mono text-sm font-bold text-amber-300">{v.code}</td>
                                  <td className="px-2 py-2 text-xs text-slate-300">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span>{v.customer_name || "—"}</span>
                                      {v.is_manual && (
                                        <span className="inline-flex rounded-full border border-violet-400/30 bg-violet-400/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-300">
                                          Manual
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-2 py-2 text-xs text-slate-400">{v.bill_id ? `#${v.bill_id}` : "—"}</td>
                                  <td className="px-2 py-2 text-xs text-slate-400">{v.issued_at ? fmtDate(v.issued_at) : "—"}</td>
                                  <td className="px-2 py-2 text-xs text-slate-300">
                                    {v.use_count > 0 ? (
                                      <>
                                        <span className="font-semibold text-emerald-300">{v.use_count}</span>
                                        <span className="text-slate-500">/{v.months || 0} · left {v.uses_left}</span>
                                        {v.used_this_month ? <span className="ml-1 text-amber-300">(this month ✓)</span> : null}
                                      </>
                                    ) : (
                                      <span className="text-slate-500">0/{v.months || 0}</span>
                                    )}
                                  </td>
                                  <td className="px-2 py-2">{couponStatus(v)}</td>
                                  <td className="px-2 py-2 text-right">
                                    <button
                                      onClick={() =>
                                        printVoucherCards(getStoreInfo(), [voucherForPrint(v, c)])
                                      }
                                      className={`${darkIconButton} hover:text-amber-300`}
                                      aria-label="Print voucher (thermal / A4)"
                                    >
                                      <Printer className="h-4 w-4" />
                                    </button>
                                    <button
                                      onClick={() => setConfirm({ kind: "voucher", id: v.id, name: v.code })}
                                      className={`${darkIconButton} hover:bg-rose-400/10 hover:text-rose-300`}
                                      aria-label="Delete voucher"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={!!give}
        onClose={() => setGive(null)}
        title="Give voucher without a purchase"
        subtitle={give ? `Issue from ${give.campaign.name}` : ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setGive(null)}>
              Cancel
            </Button>
            <Button onClick={submitGive} disabled={giving}>
              <Gift className="h-4 w-4" />
              {giving ? "Issuing…" : "Issue voucher"}
            </Button>
          </>
        }
      >
        {give && (
          <div className="space-y-4">
            <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs text-violet-800">
              This voucher has no purchase attached. It uses this building's offer and validity, and counts toward its issue limit.
            </div>

            <Field label="Saved customer (optional)">
              <SearchableSelect
                value={give.customerId}
                onChange={pickGiveCustomer}
                options={[]}
                loadOptions={searchCustomerOptions}
                selectedLabel={give.customerName || ""}
                placeholder="Pick a saved customer or type below"
                searchPlaceholder="Search customers…"
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer name" required>
                <Input
                  value={give.customerName}
                  onChange={(e) => setGive({ ...give, customerName: e.target.value })}
                  placeholder="Customer name"
                />
              </Field>
              <Field label="WhatsApp / phone" hint="Needed for the WhatsApp button">
                <Input
                  value={give.customerPhone}
                  onChange={(e) => setGive({ ...give, customerPhone: e.target.value })}
                  placeholder="+91…"
                />
              </Field>
            </div>

            <Field label="Offer to give" hint="The customer does not need to meet the minimum bill amount to receive it.">
              <select
                value={give.tierIndex}
                onChange={(e) => setGive({ ...give, tierIndex: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              >
                {giveOffers.map((tier, index) => (
                  <option key={index} value={index}>
                    {discountLabel(tier)}
                    {Number(tier.min_total) > 0
                      ? ` — normally on a bill of ${fmtMoney(tier.min_total)}+`
                      : " — normally on any bill"}
                  </option>
                ))}
              </select>
            </Field>

            <div className="grid gap-2 rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-xs text-slate-400 sm:grid-cols-2">
              <div>
                Uses: <b className="text-slate-100">once every month</b> for <b className="text-slate-100">{give.campaign.months || 0} month{(give.campaign.months || 0) === 1 ? "" : "s"}</b>
              </div>
              <div>
                Valid till: <b className="text-slate-100">{give.campaign.valid_through ? fmtDate(give.campaign.valid_through) : "Building end"}</b>
              </div>
              <div>
                Remaining issues: <b className="text-amber-300">{Math.max(0, (Number(give.campaign.issue_limit) || 0) - (Number(give.campaign.issued_count) || 0))}</b>
              </div>
              <div>
                Started: <b className="text-slate-100">{give.campaign.start_date ? fmtDate(give.campaign.start_date) : "Anytime"}</b>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!given}
        onClose={() => setGiven(null)}
        title="Voucher issued"
        subtitle="Print the card or send it on WhatsApp."
        footer={
          <>
            <Button variant="ghost" onClick={() => setGiven(null)}>
              Done
            </Button>
            <Button variant="soft" onClick={printGivenVoucher}>
              <Printer className="h-4 w-4" /> Print card
            </Button>
            <Button
              onClick={whatsappGivenVoucher}
              disabled={!given?.voucher?.customer_phone}
              title={given?.voucher?.customer_phone ? "Open WhatsApp" : "Add a phone number to send on WhatsApp"}
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </Button>
          </>
        }
      >
        {given && (
          <div className="space-y-4">
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-4 py-7 text-center text-white shadow-[0_24px_60px_-28px_rgba(2,6,23,0.95)]">
              <div className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-amber-400/15 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-20 -left-12 h-44 w-44 rounded-full bg-indigo-500/15 blur-3xl" />
              <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/50 to-transparent" />
              <div className="relative">
                <div className="text-[10px] font-bold uppercase tracking-[0.3em] text-amber-300/80">Voucher code</div>
                <div className="mt-2 bg-gradient-to-r from-amber-200 via-amber-300 to-yellow-500 bg-clip-text font-mono text-4xl font-black tracking-[0.3em] text-transparent sm:text-5xl">
                  {given.voucher.code}
                </div>
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-slate-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-violet-400" /> Manual issue
                </div>
              </div>
              <div className="pointer-events-none absolute inset-y-4 -left-2 w-4 rounded-full bg-white" />
              <div className="pointer-events-none absolute inset-y-4 -right-2 w-4 rounded-full bg-white" />
            </div>

            <div className="grid gap-2 rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-sm text-slate-400 sm:grid-cols-2">
              <div>Customer: <b className="text-slate-100">{given.voucher.customer_name}</b></div>
              <div>Phone: <b className="text-slate-100">{given.voucher.customer_phone || "Not added"}</b></div>
              <div>Offer: <b className="text-amber-300">{discountLabel(given.voucher)}</b></div>
              <div>Building: <b className="text-slate-100">{given.campaign.name}</b></div>
              <div>Minimum bill: <b className="text-slate-100">{Number(given.voucher.min_total) > 0 ? fmtMoney(given.voucher.min_total) : "None"}</b></div>
              <div>Valid from: <b className="text-slate-100">{given.voucher.valid_from ? fmtDate(given.voucher.valid_from) : "Immediately"}</b></div>
              <div>Valid till: <b className="text-slate-100">{given.voucher.valid_through ? fmtDate(given.voucher.valid_through) : "—"}</b></div>
              <div>Uses: <b className="text-slate-100">once every month for {given.voucher.months || 0} month{(given.voucher.months || 0) === 1 ? "" : "s"}</b></div>
            </div>

            {!given.voucher.customer_phone && (
              <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                No phone number was saved, so WhatsApp is disabled. Print the card or issue again with a phone number.
              </p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={builder.open}
        onClose={() => setBuilder({ open: false, editing: null })}
        title={builder.editing ? "Edit voucher building" : "Build a voucher"}
        subtitle="During the issue window, customers get the best voucher their bill qualifies for — usable once every month"
        footer={
          <>
            <Button variant="ghost" onClick={printPreview}>
              <Printer className="h-4 w-4" /> Print preview
            </Button>
            <Button variant="ghost" onClick={() => setBuilder({ open: false, editing: null })}>
              Cancel
            </Button>
            <Button onClick={submitBuilder} disabled={saving}>
              {saving ? "Saving…" : builder.editing ? "Save changes" : "Create building"}
            </Button>
          </>
        }
      >
        <DraftBanner draft={draft} />
        <div className="space-y-4">
          <Field label="Voucher name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Diwali 2026" />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Discount type">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, discount_type: "rupee" })}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                    form.discount_type === "rupee" ? "bg-white text-amber-700 shadow-sm" : "text-slate-500"
                  }`}
                >
                  <Wallet className="h-4 w-4" /> Rupee (Rs)
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, discount_type: "percent" })}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                    form.discount_type === "percent" ? "bg-white text-amber-700 shadow-sm" : "text-slate-500"
                  }`}
                >
                  <BadgePercent className="h-4 w-4" /> Percent (%)
                </button>
              </div>
            </Field>
            <Field label="Valid for next (months) — use once each month">
              <Input type="number" min="1" max="24" value={form.months} onChange={(e) => setForm({ ...form, months: e.target.value })} placeholder="5" />
            </Field>
          </div>

          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Offers by bill amount</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  The highest offer the bill qualifies for is issued. Add rows for Rs 2000 → Rs 100, Rs 5000 → Rs 300, etc.
                </p>
              </div>
              <Button type="button" variant="soft" size="sm" onClick={addTier}>
                <Plus className="h-4 w-4" /> Add offer
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              {form.tiers.map((tier, index) => (
                <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Field label="Bill at least (Rs)">
                    <Input
                      type="number"
                      min="0"
                      value={tier.min_total}
                      onChange={(e) => updateTier(index, "min_total", e.target.value)}
                      placeholder="0"
                    />
                  </Field>
                  <Field label={form.discount_type === "percent" ? "Discount (%)" : "Discount (Rs)"}>
                    <Input
                      type="number"
                      min="0"
                      value={tier.discount_value}
                      onChange={(e) => updateTier(index, "discount_value", e.target.value)}
                      placeholder={form.discount_type === "percent" ? "e.g. 10" : "e.g. 100"}
                    />
                  </Field>
                  <button
                    type="button"
                    onClick={() => removeTier(index)}
                    disabled={form.tiers.length === 1}
                    className="mb-0.5 rounded-xl border border-slate-200 p-2.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30"
                    aria-label="Remove offer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Print target (no. of vouchers)">
              <Input type="number" min="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="1000" />
            </Field>
            <Field label="Customers to give it to (limit)">
              <Input type="number" min="0" value={form.issue_limit} onChange={(e) => setForm({ ...form, issue_limit: e.target.value })} placeholder="300" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Issue vouchers from">
              <Input type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
            </Field>
            <Field label="Issue vouchers until (last day)">
              <Input type="date" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
            </Field>
          </div>

          <Field
            label="Month count starts from (optional)"
            hint="Leave empty to count the months from the issue date above. Set a date to make the voucher usable once per counting month starting that day — window 1 runs from that date to one month later, and so on."
          >
            <Input type="date" value={form.monthStart} onChange={(e) => setForm({ ...form, monthStart: e.target.value })} />
          </Field>

          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
            <span className="font-bold">{form.name.trim() || "This voucher"} </span>
            gives{" "}
            {form.tiers.map((t, i) => (
              <span key={i}>
                {i > 0 ? " · " : null}
                <span className="font-bold">
                  {discountLabel({ discount_type: form.discount_type, discount_value: t.discount_value })}
                </span>
                {Number(t.min_total) > 0 ? (
                  <> on a bill of at least <span className="font-bold">{fmtMoney(t.min_total)}</span></>
                ) : (
                  <> on any bill</>
                )}
              </span>
            ))}{" "}
            for the first <span className="font-bold">{form.issue_limit || 300}</span> customers buying{" "}
            {form.start && form.end ? (
              <>between <span className="font-bold">{form.start}</span> and <span className="font-bold">{form.end}</span></>
            ) : form.start ? (
              <>from <span className="font-bold">{form.start}</span></>
            ) : form.end ? (
              <>until <span className="font-bold">{form.end}</span></>
            ) : (
              <>anytime</>
            )}. The highest qualifying offer is issued. Each code is unique (6 characters) and
            can be used <span className="font-bold">once every month</span> for the next <span className="font-bold">{form.months || 5} months</span>.
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === "campaign" ? "Delete voucher building?" : "Delete voucher?"}
        message={
          confirm?.kind === "campaign"
            ? `Delete "${confirm?.name || "this building"}" and all ${confirm?.id ? "" : ""}vouchers issued from it? This cannot be undone.`
            : `Delete voucher code ${confirm?.name || ""}? This cannot be undone.`
        }
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm?.kind === "campaign") removeCampaign();
          else removeVoucher();
          setConfirm(null);
        }}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

function emptyForm() {
  return {
    name: "",
    discount_type: "rupee",
    quantity: "1000",
    issue_limit: "300",
    months: "5",
    start: "",
    end: "",
    monthStart: "",
    tiers: [{ min_total: "0", discount_value: "" }]
  };
}