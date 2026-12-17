import qrcode from "qrcode-generator";
import { fmtMoney, fmtDateTime, fmtDate, fmtQty } from "./format.js";

const voucherCodeClass = (code) => (String(code || "").length > 4 ? " long-code" : "");

export const receiptCustomerName = (sale) => {
  const snapshot = String(sale?.customer_name || "").trim();
  if (snapshot) return snapshot;
  const current = String(sale?.customer || sale?.online_customer_name || "").trim();
  if (current && !/^walk-?in$/i.test(current)) return current;
  return "Walk-in Customer";
};

export const receiptCustomerAddress = (sale) => {
  const snapshot = String(sale?.customer_address || "").trim();
  if (snapshot) return snapshot;
  return String(sale?.online_address || "").trim();
};

export function printReceipt(sale, items, storeInfo = {}) {
  const store = {
    name: storeInfo.name || "Royal Spicy Masala",
    address: storeInfo.address || "",
    phone: storeInfo.phone || "",
    ...storeInfo
  };

  const html = buildReceiptHTML(store, sale, items);
  printHTML(html.replace("</body>", `${voucherBillHTML(sale.voucher)}</body>`), PRINT_SIZES.a4);
}

export function printInvoiceA4(sale, items, storeInfo = {}) {
  const store = {
    name: storeInfo.name || "Royal Spicy Masala",
    address: storeInfo.address || "",
    phone: storeInfo.phone || "",
    ...storeInfo
  };

  const html = buildInvoiceA4HTML(store, sale, items);
  printHTML(html.replace("</body>", `${voucherBillHTML(sale.voucher)}</body>`), PRINT_SIZES.a4);
}

// 58mm thermal roll printer (the common 2-inch shop printer).
// The old "thermal" output reused the A4 receipt and switched layout with
// `@media print and (max-width: 80mm)`. Page width is decided by @page, not by
// a media query, so that branch silently never matched and the receipt came
// out A4-shaped. This is a dedicated document with an unconditional
// `@page { size: 58mm auto }` so the driver is handed the right paper.
export function printReceipt58(sale, items, storeInfo = {}) {
  printHTML(receipt58HTML(sale, items, storeInfo), PRINT_SIZES.thermal58);
}

// Pure markup builder shared with the server-side print helper. It deliberately
// has no browser dependency so `server/print.js` can import it in Node and hand
// the exact same receipt to the laptop's CUPS queue when the phone taps Print.
export function receipt58HTML(sale, items, storeInfo = {}) {
  const store = {
    name: storeInfo.name || "Royal Spicy Masala",
    address: storeInfo.address || "",
    phone: storeInfo.phone || "",
    ...storeInfo
  };

  return buildReceipt58HTML(store, sale, items);
}

function voucherBillHTML(v) {
  if (!v) return "";
  const valueLabel = v.discount_type === "percent" ? `${Number(v.discount_value) || 0}% OFF` : `Rs ${Number(v.discount_value) || 0} OFF`;
  const till = v.valid_through ? fmtDate(v.valid_through) : "";
  const minTotal = Number(v.min_total) || 0;
  const used = v.status === "used" || v.status === "redeemed";
  // Same three-into-one merge as the 58mm coupon: these printed as separate
  // .vchr-line divs of identical size, so they share one line now. Layout and
  // CSS are unchanged. The use count is now skipped when there is none, the same
  // way the 58mm coupon already did -- it used to print "0 times".
  const uses = Number(v.months) || 0;
  const meta = [
    minTotal > 0 ? `Min shopping ${fmtMoney(minTotal)}` : "",
    till ? `Valid till ${esc(till)}` : "",
    uses > 0 ? `Use once every month · ${uses} times` : ""
  ].filter(Boolean);
  return `
    <div class="vchr">
      <style>
        .vchr { margin: 12px 0 4px; padding: 10px; border: 2px dashed #111; text-align: center; font-family: 'Courier New', Courier, monospace; page-break-inside: avoid; break-inside: avoid; }
        .vchr .vchr-title { font-size: 11px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold; }
        .vchr .vchr-value { font-size: 22px; font-weight: bold; margin: 4px 0 2px; }
        .vchr .vchr-code { font-size: 15px; font-weight: bold; letter-spacing: 4px; margin: 6px 0 2px; }
        .vchr .vchr-code.long-code { font-size: 13px; letter-spacing: 2px; }
        .vchr .vchr-line { font-size: 11px; text-transform: uppercase; }
        .vchr .vchr-note { font-size: 10px; margin-top: 6px; opacity: 0.85; }
        @media print and (max-width: 80mm) {
          .vchr { margin: 10px 0 2px; padding: 8px; font-size: 9px; }
          .vchr .vchr-title { font-size: 9px; letter-spacing: 2px; }
          .vchr .vchr-value { font-size: 24px; letter-spacing: 1px; }
          .vchr .vchr-code { font-size: 20px; letter-spacing: 7px; border: 1px dashed #000; border-radius: 3px; padding: 3px 2px; margin: 6px 0 4px; }
          .vchr .vchr-code.long-code { font-size: 16px; letter-spacing: 3px; }
          .vchr .vchr-line { font-size: 9px; }
          .vchr .vchr-note { font-size: 8px; margin-top: 5px; line-height: 1.5; }
        }
      </style>
      ${used ? `<div class="vchr-title">Voucher used ✓</div>` : `<div class="vchr-title">Congratulations — Discount Voucher</div>`}
      <div class="vchr-value">${valueLabel}</div>
      ${v.campaign_name ? `<div class="vchr-line">${esc(v.campaign_name)}</div>` : ""}
      ${v.code ? `<div class="vchr-code${voucherCodeClass(v.code)}">${esc(v.code)}</div>` : ""}
      ${meta.length ? `<div class="vchr-line">${meta.join(" · ")}</div>` : ""}
    </div>`;
}

// 58mm voucher coupon. Deliberately NOT the shared voucherBillHTML: that block
// is sized for A4 (22px value, 4px code tracking, 10px padding) and only shrinks
// under `@media print and (max-width: 80mm)` — a media query that can never fire
// in this document, because its page width comes from the unconditional
// `@page { size: 58mm auto }` rather than from the viewport. Reusing it would print
// a coupon sized for a sheet of paper onto a 48mm roll.
function voucherBill58HTML(v) {
  if (!v) return "";
  const valueLabel =
    v.discount_type === "percent"
      ? `${Number(v.discount_value) || 0}% OFF`
      : `Rs ${Number(v.discount_value) || 0} OFF`;
  const till = v.valid_through ? fmtDate(v.valid_through) : "";
  const minTotal = Number(v.min_total) || 0;
  const uses = Number(v.months) || 0;
  const used = v.status === "used" || v.status === "redeemed";
  // Min shopping, validity and the number of uses were three separate .v58-line
  // divs. They print at the same size and weight, so they now share one div
  // instead of three: same class, same styling, three fewer lines of thermal
  // paper. The "show this code at billing" note is gone for the same reason --
  // the boxed code sits directly above it.
  const meta = [
    minTotal > 0 ? `Min shopping ${escapeHTML(fmtMoney(minTotal))}` : "",
    till ? `Valid till ${escapeHTML(till)}` : "",
    uses > 0 ? `Use once every month &middot; ${uses} times` : ""
  ].filter(Boolean);
  return `
    <div class="cut">- - - - cut here for voucher - - - -</div>
    <div class="voucher58${used ? " used" : ""}">
      <div class="v58-title">${used ? "Voucher used" : "Congratulations"}</div>
      <div class="v58-value">${escapeHTML(valueLabel)}</div>
      ${v.campaign_name ? `<div class="v58-campaign">${escapeHTML(v.campaign_name)}</div>` : ""}
      ${v.code ? `<span class="v58-code${voucherCodeClass(v.code)}">${escapeHTML(v.code)}</span>` : ""}
      ${meta.length ? `<div class="v58-line">${meta.join(" &middot; ")}</div>` : ""}
    </div>`;
}

function esc(v) {
  return escapeHTML(v);
}

export function printVoucherCards(store = {}, entries = []) {
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };
  printHTML(buildVoucherCardsHTML(info, Array.isArray(entries) ? entries : []));
}

function buildVoucherCardsHTML(store, entries) {
  const taglineParts = [
    store.address ? esc(store.address) : "",
    store.phone ? `Ph: ${esc(store.phone)}` : ""
  ].filter(Boolean).join("&nbsp;&middot;&nbsp;");

  const coupons = entries
    .map((e, i) => {
      const valueLabel =
        e.discount_type === "percent" ? `${Number(e.discount_value) || 0}% OFF` : `Rs ${Number(e.discount_value) || 0} OFF`;
      const till = e.valid_through ? fmtDate(e.valid_through) : "";
      const minTotal = Number(e.min_total) || 0;
      const months = Number(e.months) || 0;
      const usesLeft = e.uses_left != null ? Number(e.uses_left) : months;
      const used = e.status === "used" || e.status === "redeemed";
      return `
        <div class="vcard${used ? " used" : ""}">
          <div class="vcard-head">
            <div class="vcard-store">${esc(store.name)}</div>
            <div class="vcard-title">Discount Voucher</div>
          </div>
          <div class="vcard-value">${esc(valueLabel)}</div>
          <div class="vcard-campaign">${esc(e.campaign_name || "Offer")}</div>
          <div class="vcard-code${voucherCodeClass(e.code)}">${esc(e.code || "____")}</div>
          <div class="vcard-meta">
            ${used ? `<div class="used-mark">✗ Used</div>` : ""}
            ${minTotal > 0 ? `<div>Minimum shopping: <b>${fmtMoney(minTotal)}</b></div>` : ""}
            ${e.customer_name ? `<div>For: <b>${esc(e.customer_name)}</b></div>` : ""}
            ${months > 0 ? `<div>Use once every month · <b>${months}</b> ${months > 1 ? "times" : "time"}</div>` : ""}
            ${usesLeft >= 0 && months > 0 ? `<div>Uses left: <b>${esc(String(usesLeft))}</b></div>` : ""}
            ${till ? `<div>Valid till: <b>${esc(till)}</b></div>` : ""}
          </div>
          <div class="vcard-foot">
            <div class="n1">Show this code at billing to get the offer</div>
            ${taglineParts ? `<div class="n2">${taglineParts}</div>` : ""}
          </div>
          <div class="vcard-fill">${i + 1} / ${entries.length}</div>
          <div class="tear">- - - - - - TEAR HERE - - - - - -</div>
        </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Discount Vouchers</title>
<style>
  @page { margin: 8mm 10mm; size: auto; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', -apple-system, Arial, sans-serif;
    font-size: 12px; color: #0f172a; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; max-width: 190mm; }
  .vcard {
    position: relative; border: 2px dashed #b45309; border-radius: 14px; padding: 14px 16px;
    background: #fffdf6; page-break-inside: avoid; text-align: center;
  }
  .vcard.used { filter: grayscale(1); opacity: 0.75; }
  .vcard-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .vcard-store { font-size: 12px; font-weight: 800; letter-spacing: 0.3px; }
  .vcard-title { font-size: 10px; font-weight: 800; letter-spacing: 2px; text-transform: uppercase; color: #b45309; }
  .vcard-value { margin-top: 10px; font-size: 30px; font-weight: 800; color: #b45309; }
  .vcard-campaign { margin-top: 2px; font-size: 13px; font-weight: 700; color: #334155; }
  .vcard-code { margin-top: 10px; font-size: 22px; font-weight: 800; letter-spacing: 6px; color: #0f172a; }
  .vcard-code.long-code { font-size: 19px; letter-spacing: 3px; }
  .vcard-meta { margin-top: 8px; font-size: 11px; color: #475569; line-height: 1.7; }
  .used-mark { font-size: 11px; font-weight: 800; letter-spacing: 1px; color: #dc2626; text-transform: uppercase; }
  .vcard-foot { margin-top: 10px; border-top: 1px dashed #d88a2a; padding-top: 8px; font-size: 10px; color: #78350f; line-height: 1.6; }
  .vcard-foot .n2 { color: #64748b; }
  .vcard-fill { display: none; font-size: 9px; color: #94a3b8; margin-top: 6px; }
  .tear { display: none; }

  /* ===== THERMAL 58mm =====
     Printable width ≈ 48mm, fed as a continuous roll. Pure black + dashes
     so it prints cleanly on monochrome thermal heads. Each voucher ends in a
     perforation line — tear to hand out as a coupon.
     The page is sized 58mm with zero margins and the 48mm content is centered
     with auto margins, so the paper gets equal gaps on the left and right. */
  @media print and (max-width: 80mm) {
    @page {
      size: 58mm auto;
      margin: 0;
    }
    html { margin: 0; padding: 0; }
    body {
      width: 48mm;
      margin: 0 auto;
      padding: 0;
      font-size: 10px; line-height: 1.45;
      font-family: 'Courier New', Courier, monospace; color: #000;
    }
    .sheet { grid-template-columns: 1fr; gap: 0; max-width: none; margin: 0 auto; }
    .vcard {
      width: 48mm; margin: 0 auto; padding: 5mm 2mm 1mm; border: none; border-radius: 0;
      background: #fff; text-align: center; page-break-inside: avoid;
    }
    .vcard-head { flex-direction: column; gap: 1px; }
    .vcard-store { font-size: 11px; font-weight: bold; letter-spacing: 2px; text-transform: uppercase; color: #000; }
    .vcard-title {
      font-size: 8px; font-weight: bold; letter-spacing: 4px; text-transform: uppercase; color: #000;
      border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 2px 0; margin-top: 4px;
    }
    .vcard-value { margin-top: 7px; font-size: 30px; font-weight: bold; color: #000; }
    .vcard-campaign { font-size: 11px; font-weight: bold; color: #111; margin-top: 2px; }
    .vcard-code {
      margin: 6px auto 0; width: fit-content; min-width: 30mm;
      border: 1.5px dashed #000; border-radius: 4px; padding: 5px 6px;
      font-size: 24px; font-weight: bold; letter-spacing: 9px; color: #000;
    }
    .vcard-meta { margin-top: 7px; font-size: 10px; color: #222; line-height: 1.7; }
    .used-mark { font-size: 10px; letter-spacing: 2px; color: #000; }
    .vcard-foot { margin-top: 8px; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 6px 0; font-size: 9px; color: #333; line-height: 1.6; }
    .vcard-fill {
      display: block; margin-top: 4px; font-size: 9px; letter-spacing: 1px; color: #666;
    }
    .tear {
      display: block; margin-top: 2mm; font-size: 9px; letter-spacing: 3px; color: #111;
    }
    .tear:before { content: ""; display: block; border-top: 1px dashed #111; margin-bottom: 1mm; }
  }
</style>
</head>
<body>
<div class="sheet">
${coupons || `<div class="vcard"><div class="vcard-title">No vouchers</div></div>`}
</div>
</body>
</html>`;
}

// Printing happens inside an off-screen iframe, and that frame MUST have a real
// size. The old version used `width:0;height:0;visibility:hidden`, which makes
// Chrome lay the document out against a zero-width viewport: the print
// pagination then collapses and output is truncated after the first block —
// printing stopped right after the invoice header, and any embedded base64
// logo/QR forced the printer to rasterise a full-size bitmap into a 0px box,
// which is what made it look like it had hung on "raw data".
//
// The frame is now a realistic paper-width box parked off-screen. Off-screen
// rather than hidden, because some engines skip `visibility:hidden` subtrees
// when printing.
const PRINT_SIZES = {
  a4: { width: 794, height: 1123 }, // 96dpi
  a5: { width: 559, height: 794 },
  // 58mm roll printers are continuous feed: the driver cuts the paper to the
  // job length. `autoHeight` measures the rendered receipt and rewrites the
  // @page height so the whole receipt lands on one unbroken roll.
  thermal58: { width: 219, height: 1123, paperWidthMm: 58, autoHeight: true }
};

const PX_PER_MM = 96 / 25.4;

// Chrome silently ignores `auto` in `@page { size }` and falls back to US
// Letter, which is why a 58mm receipt used to come out Letter-sized. The only
// forms it honours are one or two concrete lengths, so the height is measured
// and written in as a real millimetre value.
function applyAutoPageHeight(doc, paperWidthMm) {
  try {
    const heightPx = doc.documentElement.scrollHeight || doc.body.scrollHeight || 0;
    if (!heightPx) return;
    const heightMm = Math.max(30, Math.ceil((heightPx + 8) / PX_PER_MM));
    let style = doc.getElementById("__print-page-size");
    if (!style) {
      style = doc.createElement("style");
      style.id = "__print-page-size";
      doc.head.appendChild(style);
    }
    // Appended last so it wins over the template's own @page rule.
    style.textContent = `@page { size: ${paperWidthMm}mm ${heightMm}mm; margin: 0; }`;
  } catch {
    /* keep the template's own @page size if measurement fails */
  }
}

export function printHTML(html, size = PRINT_SIZES.a4) {
  const { width, height } = size;
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.setAttribute("tabindex", "-1");
  iframe.style.cssText =
    `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;` +
    "border:0;margin:0;padding:0;pointer-events:none;";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  doc.open();
  doc.write(html);
  doc.close();

  let cleaned = false;
  let readyTimer = null;
  let failsafe = null;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (readyTimer) clearInterval(readyTimer);
    if (failsafe) clearTimeout(failsafe);
    setTimeout(() => iframe.remove(), 1000);
  };
  win.onafterprint = cleanup;
  win.onbeforeunload = cleanup;
  failsafe = setTimeout(cleanup, 60000);

  let tries = 0;
  readyTimer = setInterval(() => {
    tries += 1;
    // Wait for layout, images AND webfonts, otherwise a late-arriving logo can
    // be dropped from the printed page.
    const imagesReady = Array.from(doc.querySelectorAll("img")).every((im) => im.complete);
    const fontsReady = doc.fonts ? doc.fonts.status === "loaded" : true;
    if ((doc.readyState === "complete" && imagesReady && fontsReady) || tries > 200) {
      if (readyTimer) clearInterval(readyTimer);
      if (failsafe) clearTimeout(failsafe);
      if (size.autoHeight && doc.readyState === "complete") {
        applyAutoPageHeight(doc, size.paperWidthMm || 58);
      }
      setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch {
          // Print dialog dismissed or interrupted.
          cleanup();
        }
      }, 150);
    }
  }, 50);
}

// ===== 58mm thermal receipt =====
// Single 58mm column, monospace so the number columns line up, pure black on
// white (thermal heads have no greyscale ramp to dither into). Page height is
// `auto` so a long receipt simply runs onto a second roll of paper.
function buildReceipt58HTML(store, sale, items) {
  const list = Array.isArray(items) ? items : [];
  const subtotal = list.reduce((a, it) => a + (Number(it.unit_price) || 0) * (Number(it.qty) || 0), 0);
  const savedTotal = list.reduce(
    (a, it) => a + Math.max(0, (Number(it.market_price) || 0) - (Number(it.unit_price) || 0)) * (Number(it.qty) || 0),
    0
  );
  const paid = Number(sale.paid) || 0;
  const total = Number(sale.total) || subtotal;
  const pointsRedeemed = Math.trunc(Number(sale.points_redeemed) || 0);
  const pointsDiscount = Number(sale.points_discount) || 0;
  const pointsEarned = Math.trunc(Number(sale.points_earned) || 0);
  const discount = Math.max(0, subtotal - total - pointsDiscount);
  const outstanding = Math.max(0, total - paid);
  const paymentQr = salePaymentQr(store, sale, total, paid);
  const date = sale.created_at ? fmtDateTime(sale.created_at) : fmtDateTime(new Date());
  const invoiceNo = sale.invoice_no || (sale.id ? `#${sale.id}` : "");
  const customerAddress = receiptCustomerAddress(sale);
  const rule = `<div class="rule"></div>`;

  const rows = list
    .map((it) => {
      const name = it.product_name || it.name || "Item";
      const qty = Number(it.qty) || 0;
      const price = Number(it.unit_price) || 0;
      const amount = price * qty;
      const unit = it.unit_name ? ` ${it.unit_name}` : "";
      return `<div class="item">
        <div class="i-name">${escapeHTML(name)}</div>
        <div class="i-line">
          <span>${fmtQty(qty)}${escapeHTML(unit)} x ${price.toFixed(2)}</span>
          <span>${amount.toFixed(2)}</span>
        </div>
      </div>`;
    })
    .join("");

  const totalRow = (label, value, cls = "") =>
    `<div class="trow ${cls}"><span>${label}</span><span>${value}</span></div>`;

  const voucher = sale.voucher;
  const voucherLine = voucher
    ? `<div class="trow"><span>Voucher</span><span>${
        voucher.discount_type === "percent"
          ? `${Number(voucher.discount_value) || 0}% off`
          : `${Number(voucher.discount_value) || 0} off`
      }</span></div>`
    : "";

  const bank = storeBankText(store);
  // The coupon comes after the footer, at the tail of the roll: the customer
  // tears it off and the receipt above it stays intact.
  const voucherCoupon = voucherBill58HTML(sale.voucher);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Receipt ${escapeHTML(invoiceNo)}</title>
<style>
  @page { size: 58mm auto; margin: 0; }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  html {
    width: 58mm;
    margin: 0;
    padding: 0;
    background: #fff;
  }

  body {
    /* 58mm paper has only ~48mm of printable width. The page stays 58mm so the
       driver gets the right roll size, but the content is narrowed to 48mm and
       centred, otherwise the right edge is cut off by the thermal head. */
    width: 48mm;
    margin: 0 auto;
    padding: calc(8mm + 20px) 0 calc(14mm + 20px);
    background: #fff;
    /* Monospace keeps the money columns aligned on a narrow roll. */
    font-family: "Courier New", "Consolas", Courier, monospace;
    font-size: 10px;
    line-height: 1.4;
    font-weight: 700;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .c { text-align: center; }
  .r { text-align: right; }

  .shop {
    font-size: 14px;
    font-weight: 900;
    line-height: 1.2;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    word-break: break-word;
  }
  .meta { font-size: 9px; font-weight: 600; line-height: 1.45; word-break: break-word; }
  .addr { font-size: 8.5px; font-weight: 600; line-height: 1.35; word-break: break-word; margin-top: 0.3mm; }
  .doc { font-size: 11px; font-weight: 900; letter-spacing: 2px; }

  .rule {
    border-top: 1px dashed #000;
    margin: 1.6mm 0;
  }
  .rule.solid { border-top-style: solid; }

  .kv { display: flex; justify-content: space-between; gap: 1mm; font-size: 9.5px; }
  .kv span:first-child { flex: 0 0 auto; }
  .kv span:last-child { text-align: right; word-break: break-word; }

  .thead {
    display: flex;
    align-items: baseline;
    gap: 1mm;
    font-size: 8px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.3px;
  }
  .thead span { min-width: 0; }
  .thead span:nth-child(1) { flex: 1 1 auto; }
  .thead span:nth-child(2) { flex: 0 0 17mm; text-align: center; }
  .thead span:nth-child(3) { flex: 0 0 12mm; text-align: right; }

  .item { margin-bottom: 1.4mm; }
  .i-name { font-size: 10px; font-weight: 700; line-height: 1.3; word-break: break-word; }
  .i-line {
    display: flex;
    justify-content: space-between;
    gap: 1mm;
    font-size: 9.5px;
    font-weight: 600;
  }
  .i-line span { min-width: 0; }
  .i-line span:first-child { flex: 1 1 auto; text-align: left; }
  .i-line span:last-child { flex: 0 0 auto; text-align: right; white-space: nowrap; }

  .trow {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    font-weight: 700;
    white-space: nowrap;
  }
  .trow.grand {
    font-size: 12px;
    font-weight: 900;
    border-top: 1px solid #000;
    border-bottom: 1px solid #000;
    padding: 1.2mm 0;
    margin: 1mm 0;
  }
  .trow.due { font-weight: 900; }

  .foot { font-size: 9px; font-weight: 600; line-height: 1.5; word-break: break-word; }
  .thanks { font-size: 10px; font-weight: 900; letter-spacing: 0.5px; }

  /* Voucher coupon, printed at the very end of the roll so it can be torn off
     without cutting into the receipt. Everything is a border or pure black:
     thermal heads have no greyscale ramp, so shading and soft dashes either
     dither to grey or drop out entirely. */
  .cut {
    margin: 2mm 0 1.5mm;
    border-top: 1px dashed #000;
    padding-top: 0.8mm;
    font-size: 8px;
    font-weight: 700;
    letter-spacing: 1px;
    text-align: center;
    text-transform: uppercase;
  }
  .voucher58 {
    border: 1px dashed #000;
    padding: 1.5mm 1mm 2mm;
    text-align: center;
    /* Campaign names are typed by hand, so a single long unbroken word has to
       wrap rather than run off the 54mm column. */
    overflow-wrap: break-word;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  /* Re-printing an old bill should not hand out a coupon that is already
     spent, so a redeemed one is visibly dimmed rather than silently blank. */
  .voucher58.used { opacity: 0.55; }
  .v58-title {
    font-size: 8px;
    font-weight: 900;
    letter-spacing: 2px;
    text-transform: uppercase;
    border-top: 1px solid #000;
    border-bottom: 1px solid #000;
    padding: 1mm 0;
    margin-bottom: 1.5mm;
  }
  .v58-value { font-size: 17px; font-weight: 900; letter-spacing: 1px; }
  .v58-campaign { font-size: 9px; font-weight: 700; text-transform: uppercase; }
  /* The code is the one thing the customer has to read back at the counter, so
     it gets the largest type on the coupon and its own dashed box. */
  .v58-code {
    display: block;
    width: fit-content;
    max-width: 100%;
    min-width: 30mm;
    margin: 1.5mm auto;
    border: 1px dashed #000;
    padding: 1mm 2mm;
    font-size: 21px;
    font-weight: 900;
    letter-spacing: 8px;
  }
  .v58-code.long-code { font-size: 17px; letter-spacing: 4px; }
  .v58-line { font-size: 8.5px; font-weight: 600; line-height: 1.5; }
  .v58-note { margin-top: 1mm; font-size: 8px; font-weight: 700; }

  /* Thermal heads are dithered bitmaps: keep the QR small, square and hard. */
  .qr { text-align: center; margin: 1.5mm 0; }
  .qr img {
    width: 22mm;
    height: 22mm;
    image-rendering: pixelated;
    filter: grayscale(1) contrast(1.5);
  }

  /* Keep every line of the roll intact. */
  .item, .trow, .kv, .qr, .foot { page-break-inside: avoid; }
</style>
</head>
<body>
  <div class="c shop">${escapeHTML(store.name || "Store")}</div>
  ${store.address ? `<div class="c meta">${escapeHTML(store.address)}</div>` : ""}
  ${store.phone ? `<div class="c meta">Ph: ${escapeHTML(store.phone)}</div>` : ""}
  ${store.taxNo ? `<div class="c meta">GSTIN: ${escapeHTML(store.taxNo)}</div>` : ""}

  ${rule}
  <div class="c doc">SALE RECEIPT</div>
  ${rule}

  <div class="kv"><span>Inv</span><span>${escapeHTML(invoiceNo)}</span></div>
  <div class="kv"><span>Date</span><span>${escapeHTML(date)}</span></div>
  <div class="kv"><span>Cust</span><span>${escapeHTML(receiptCustomerName(sale))}</span></div>
  ${customerAddress ? `<div class="c addr">Addr: ${escapeHTML(customerAddress)}</div>` : ""}
  ${sale.payment_mode ? `<div class="kv"><span>Pay</span><span>${escapeHTML(sale.payment_mode)}</span></div>` : ""}

  ${rule}
  <div class="thead"><span>Item</span><span>Qty / Rate</span><span>Amount</span></div>
  ${rule}

  ${rows || '<div class="foot">No items</div>'}

  ${rule}
  ${totalRow("Subtotal", subtotal.toFixed(2))}
  ${voucherLine}
  ${discount > 0 ? totalRow("Discount", `-${discount.toFixed(2)}`) : ""}
  ${pointsDiscount > 0 ? totalRow(`Points (${pointsRedeemed})`, `-${pointsDiscount.toFixed(2)}`) : ""}
  ${totalRow("TOTAL", total.toFixed(2), "grand")}
  ${totalRow("Paid", paid.toFixed(2))}
  ${outstanding > 0 ? totalRow("Balance", outstanding.toFixed(2), "due") : ""}
  ${savedTotal > 0 ? `<div class="trow"><span>Saved</span><span>${savedTotal.toFixed(2)}</span></div>` : ""}
  ${pointsEarned > 0 ? totalRow("Points earned", String(pointsEarned)) : ""}

  ${rule}
  ${bank.map((b) => `<div class="foot">${escapeHTML(b)}</div>`).join("")}

  ${paymentQr ? `<div class="qr"><img src="${paymentQr}" alt="payment QR" /></div>` : ""}

  ${rule}
  <div class="c thanks">THANK YOU!</div>
  ${store.footerText ? `<div class="c foot">${escapeHTML(store.footerText)}</div>` : ""}
  <div class="c foot">Please keep this receipt</div>
  ${voucherCoupon}
  ${rule}
</body>
</html>`;
}

function buildReceiptHTML(store, sale, items) {
  const subtotal = items.reduce((a, it) => a + (Number(it.unit_price) || 0) * (Number(it.qty) || 0), 0);
  const savedTotal = items.reduce((a, it) => a + Math.max(0, (Number(it.market_price) || 0) - (Number(it.unit_price) || 0)) * (Number(it.qty) || 0), 0);
  const paid = Number(sale.paid) || 0;
  const total = Number(sale.total) || subtotal;
  const pointsRedeemed = Math.trunc(Number(sale.points_redeemed) || 0);
  const pointsDiscount = Number(sale.points_discount) || 0;
  const pointsEarned = Math.trunc(Number(sale.points_earned) || 0);
  const outstanding = total - paid;
  const paymentQr = salePaymentQr(store, sale, total, paid);
  const date = sale.created_at ? fmtDateTime(sale.created_at) : fmtDateTime(new Date());
  const customerAddress = receiptCustomerAddress(sale);

  const bankInfo = storeBankText(store).join("<br>");

const itemLines = items
    .map((it) => {
      const name = it.product_name || it.name || "Item";
      const qty = Number(it.qty) || 0;
      const price = Number(it.unit_price) || 0;
      const mrp = Number(it.market_price) || 0;
      const lineTotal = price * qty;
      return `
        <tr>
          <td class="item-name">${escapeHTML(name)}</td>
          <td class="item-qty">${fmtQty(qty)}</td>
          <td class="item-mrp">${mrp > 0 ? fmtMoney(mrp) : "—"}</td>
          <td class="item-price">${fmtMoney(price)}</td>
          <td class="item-total">${fmtMoney(lineTotal)}</td>
        </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Invoice ${escapeHTML(sale.invoice_no || "")}</title>
<style>
  @page {
    margin: 5mm;
    size: auto;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    line-height: 1.5;
    color: #000;
    background: #fff;
    font-weight: bold;
  }

  /* ===== REGULAR PRINTER ===== */
  .receipt {
    max-width: 300px;
    margin: 0 auto;
    padding: 15px;
  }

  .store-logo {
    text-align: center;
    margin-bottom: 4px;
  }

  .store-logo img {
    max-width: 100%;
    max-height: 60px;
  }

  .store-name {
    font-size: 20px;
    font-weight: bold;
    text-align: center;
    margin-bottom: 2px;
    letter-spacing: 1px;
  }

  .payment-qr {
    text-align: center;
    margin: 8px 0;
  }

  .payment-qr img {
    width: 90px;
    height: 90px;
    image-rendering: pixelated;
  }

  .payment-qr .scan-label {
    font-size: 10px;
    margin-top: 2px;
  }

  .bank-info {
    text-align: center;
    font-size: 10px;
    margin-top: 4px;
    line-height: 1.5;
  }

  .store-details {
    text-align: center;
    font-size: 11px;
    color: #000;
    margin-bottom: 8px;
  }

  .divider {
    border-top: 2px dashed #000;
    margin: 10px 0;
  }

  .divider-thin {
    border-top: 1px dashed #000;
    margin: 8px 0;
  }

  .invoice-header {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    margin-bottom: 6px;
  }

  .invoice-header .label {
    color: #000;
  }

  .invoice-header .value {
    font-weight: bold;
  }

  .customer-info {
    font-size: 11px;
    margin-bottom: 6px;
  }

  .customer-info .label {
    color: #000;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0;
  }

  thead th {
    text-align: left;
    font-size: 10px;
    color: #000;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    padding: 3px 0;
    border-bottom: 1px solid #000;
  }

  thead th:first-child {
    text-align: left;
  }

  thead th.num {
    text-align: right;
  }

  tbody td {
    padding: 3px 0;
    font-size: 11px;
  }

  .item-name {
    max-width: 150px;
    word-wrap: break-word;
  }

  .item-mrp {
    text-align: right;
    width: 60px;
    font-size: 10px;
    font-weight: normal;
    color: #000;
  }

  .item-qty {
    text-align: center;
    width: 40px;
  }

  .item-price {
    text-align: right;
    width: 70px;
  }

  .item-total {
    text-align: right;
    width: 70px;
    font-weight: bold;
  }

  .totals {
    margin-top: 8px;
    border-top: 1px solid #000;
    padding-top: 6px;
  }

  .totals .row {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    padding: 2px 0;
  }

  .totals .row .label {
    color: #000;
  }

  .totals .row.total {
    font-size: 14px;
    font-weight: bold;
    border-top: 2px solid #000;
    padding-top: 4px;
    margin-top: 4px;
  }

  .totals .row.paid .value,
  .totals .row.saved .value,
  .totals .row.outstanding .value {
    color: #000;
  }

  .payment-info {
    text-align: center;
    font-size: 11px;
    margin: 8px 0;
    padding: 4px;
    border: 1px dashed #000;
  }

  .footer {
    text-align: center;
    font-size: 10px;
    color: #000;
    margin-top: 12px;
    line-height: 1.5;
  }

  .footer .thank-you {
    font-size: 12px;
    font-weight: bold;
    color: #000;
    margin-bottom: 4px;
  }

  .note {
    font-size: 10px;
    color: #000;
    margin-top: 6px;
    padding-top: 4px;
    border-top: 1px dashed #000;
  }

  @media print {
    body {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  }
</style>
</head>
<body>
<div class="receipt">
  <!-- Store Header -->
  ${store.logo ? `<div class="store-logo"><img src="${store.logo}" alt="logo" /></div>` : ""}
  <div class="store-name">${escapeHTML(store.name)}</div>
  <div class="store-details">
    ${store.address ? escapeHTML(store.address) + "<br>" : ""}
    ${store.phone ? escapeHTML(store.phone) + "<br>" : ""}
    ${store.taxNo ? `Tax No: ${escapeHTML(store.taxNo)}` : ""}
  </div>

  <div class="divider"></div>

  <!-- Invoice Info -->
  <div class="invoice-header">
    <span><span class="label">Invoice:</span> <span class="value">${escapeHTML(sale.invoice_no || "—")}</span></span>
    <span class="label">${date}</span>
  </div>

  ${sale.customer && sale.customer !== "Walk-in" ? `
  <div class="customer-info">
    <span class="label">Customer:</span> ${escapeHTML(sale.customer)}
    ${customerAddress ? `<br><span class="label">Address:</span> ${escapeHTML(customerAddress)}` : ""}
    ${sale.customer_phone ? `<br><span class="label">Phone:</span> ${escapeHTML(sale.customer_phone)}` : ""}
  </div>
  ` : ""}

  <div class="divider-thin"></div>

  <!-- Items Table -->
  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th class="num item-qty">Qty</th>
        <th class="num">MRP</th>
        <th class="num">Price</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>
      ${itemLines}
    </tbody>
  </table>

  <div class="divider-thin"></div>

  <!-- Totals -->
  <div class="totals">
    <div class="row">
      <span class="label">Subtotal</span>
      <span>${fmtMoney(subtotal)}</span>
    </div>
    ${savedTotal > 0 ? `
    <div class="row saved">
      <span class="label">You Saved vs MRP</span>
      <span class="value">${fmtMoney(savedTotal)}</span>
    </div>
    ` : ""}
    <div class="row total">
      <span>TOTAL</span>
      <span>${fmtMoney(total)}</span>
    </div>
    <div class="row paid">
      <span class="label">Paid</span>
      <span class="value">${fmtMoney(paid)}</span>
    </div>
    ${outstanding > 0 ? `
    <div class="row outstanding">
      <span class="label">Balance Due</span>
      <span class="value">${fmtMoney(outstanding)}</span>
    </div>
    ` : ""}
  </div>

  <!-- Payment Method -->
  <div class="payment-info">
    Payment: ${escapeHTML((sale.payment_method || "cash").toUpperCase())}
    ${sale.status ? ` | Status: ${escapeHTML(sale.status.toUpperCase())}` : ""}
    ${bankInfo ? `<div class="bank-info">${bankInfo}</div>` : ""}
  </div>

  ${paymentQr ? `
  <div class="payment-qr">
    <img src="${paymentQr}" alt="payment QR" />
    <div class="scan-label">Scan to pay</div>
  </div>
  ` : ""}

  ${sale.note ? `<div class="note">Note: ${escapeHTML(sale.note)}</div>` : ""}

  <div class="divider"></div>

  <!-- Footer -->
  <div class="footer">
    <div class="thank-you">${escapeHTML(store.footerText || "THANK YOU!")}</div>
    ${store.footerText ? "" : "<div>For queries, please contact us</div>"}
    ${store.phone ? `<div>${escapeHTML(store.phone)}</div>` : ""}
  </div>
</div>
</body>
</html>`;
}

function buildInvoiceA4HTML(store, sale, items) {
  const subtotal = items.reduce((a, it) => a + (Number(it.unit_price) || 0) * (Number(it.qty) || 0), 0);
  const taxTotal = items.reduce((a, it) => a + (Number(it.tax_amt) || 0), 0);
  const savedTotal = items.reduce((a, it) => a + Math.max(0, (Number(it.market_price) || 0) - (Number(it.unit_price) || 0)) * (Number(it.qty) || 0), 0);
  const paid = Number(sale.paid) || 0;
  const voucherDiscount = Number(sale.voucher_discount) || 0;
  const pointsDiscount = Number(sale.points_discount) || 0;
  const pointsRedeemed = Number(sale.points_redeemed) || 0;
  const pointsEarned = Number(sale.points_earned) || 0;
  const total = Number(sale.total) || subtotal;
  const outstanding = total - paid;
  const paymentQr = salePaymentQr(store, sale, total, paid);
  const date = sale.created_at ? fmtDateTime(sale.created_at) : fmtDateTime(new Date());
  const customerAddress = receiptCustomerAddress(sale);
  const bankLines = storeBankText(store);
  // Bank details flow onto a single long line (like the tagline) instead of a
  // boxed stack, so the header stays short and more product rows fit the page.
  const bankInline = bankLines.join("&nbsp;&middot;&nbsp;");

  const taglineParts = [
    store.address ? escapeHTML(store.address) : "",
    store.phone ? `Ph: ${escapeHTML(store.phone)}` : "",
    store.taxNo ? `Tax No: ${escapeHTML(store.taxNo)}` : ""
  ].filter(Boolean).join("&nbsp;&middot;&nbsp;");

  const itemRows = items
    .map((it, i) => {
      const name = it.product_name || it.name || "Item";
      const qty = Number(it.qty) || 0;
      const price = Number(it.unit_price) || 0;
      const mrp = Number(it.market_price) || 0;
      const tax = Number(it.tax) || 0;
      const amount = price * qty;
      return `
        <tr>
          <td class="num">${i + 1}</td>
          <td class="item">${escapeHTML(name)}</td>
          <td class="hsn">${escapeHTML(it.hsn_code || "—")}</td>
          <td class="qty">${fmtQty(qty)}${it.unit_name ? ` <span class="unit">${escapeHTML(it.unit_name)}</span>` : ""}</td>
          <td class="price">${fmtMoney(price)}</td>
          <td class="mrp">${mrp > 0 ? fmtMoney(mrp) : "—"}</td>
          <td class="tax">${tax ? `${tax}%` : "—"}</td>
          <td class="amnt">${fmtMoney(amount)}</td>
        </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Invoice ${escapeHTML(sale.invoice_no || "")}</title>
<style>
  @page {
    size: A4;
    margin: 11mm 12mm;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  body {
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-size: 14px;
    color: #0f172a;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .accent {
    height: 8px;
    border-radius: 4px;
    background: linear-gradient(90deg, #4f46e5, #7c3aed, #06b6d4);
    margin-bottom: 20px;
  }

  .muted {
    color: #64748b;
  }

  table.head {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }

  table.head td {
    vertical-align: middle;
  }

  td.brand {
    width: 54%;
    vertical-align: top;
  }

  .brand-row {
    display: flex;
    align-items: flex-start;
    gap: 14px;
  }

  .brand-row img.logo {
    max-height: 78px;
    max-width: 100px;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 5px;
    background: #fff;
  }

  .brand-name {
    font-size: 30px;
    font-weight: 800;
    letter-spacing: 0.2px;
    color: #0f172a;
  }

  .tagline {
    font-size: 13.5px;
    color: #64748b;
    line-height: 1.6;
    margin-top: 4px;
  }

  .bank-inline {
    font-size: 12.5px;
    color: #475569;
    line-height: 1.6;
    margin-top: 4px;
  }

  td.meta {
    text-align: right;
  }

  .doctype {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: #4f46e5;
    margin-bottom: 8px;
  }

  .inv-no {
    display: inline-block;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.5px;
    color: #0f172a;
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    border-radius: 8px;
    padding: 7px 16px;
    margin-bottom: 8px;
  }

  .meta-line {
    font-size: 13.5px;
    color: #475569;
    line-height: 1.55;
  }

  .meta-line strong {
    color: #0f172a;
    font-weight: 600;
  }

  .billto {
    margin-top: 18px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 14px 18px;
    page-break-inside: avoid;
  }

  .billto .label {
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: #4f46e5;
    margin-bottom: 4px;
  }

  .billto .cname {
    font-size: 17px;
    font-weight: 700;
  }

  .billto .sub {
    font-size: 13.5px;
    color: #64748b;
    line-height: 1.5;
    margin-bottom: 9px;
  }

  .bill-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    border-top: 1px dashed #e2e8f0;
    padding-top: 9px;
  }

  .bill-meta .chip {
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 12.5px;
    color: #3730a3;
    white-space: nowrap;
  }

  .bill-meta .chip b {
    color: #0f172a;
    font-weight: 700;
  }

  .bill-meta .chip .lbl {
    color: #64748b;
    font-weight: 600;
  }

  table.items {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
    margin-top: 12px;
  }

  table.items thead {
    display: table-header-group;
  }

  table.items th {
    background: #4f46e5;
    color: #fff;
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    text-align: right;
    padding: 8px 7px;
    border-bottom: 2px solid #3730a3;
  }

  table.items th:first-child {
    border-radius: 8px 0 0 0;
  }

  table.items th:last-child {
    border-radius: 0 8px 0 0;
  }

  table.items td {
    padding: 7px 7px;
    border-bottom: 1px solid #eef2f7;
    font-size: 14px;
    text-align: right;
    page-break-inside: avoid;
  }

  table.items tbody tr:nth-child(even) {
    background: #f8fafc;
  }

  table.items tbody tr:last-child td {
    border-bottom: 1px solid #4f46e5;
  }

  /* Column budget for the 182mm (688px) A4 text column.
     With table-layout:fixed a width is the BORDER box, so every column also
     has to pay for its own horizontal padding. These used to be sized too
     tight: HSN (avail 42px vs 47px needed) spilled into the item column on
     every single row, and the "#" column (avail 8px) collided with the item
     name from row 10 onwards. Sized as (widest realistic value + padding),
     which hands the leftover width to the item column - the one that matters.
     The body font is 14px, so each width below is (widest realistic value +
     padding) at that size - e.g. an amount like "Rs 123,456" needs ~72px at
     14px plus 14px of padding. The 12px-era values were scaled by 14/12 and
     then trimmed back down, because the item column is the one that suffers
     when over-generous. Re-scale these together with the font - bumping
     fonts alone re-opens the HSN/"#" overflow this budget exists to prevent. */
  table.items th.num,
  table.items td.num {
    text-align: center;
    width: 35px;
    padding-left: 6px;
    padding-right: 6px;
    color: #94a3b8;
  }

  table.items th.item,
  table.items td.item {
    text-align: left;
    font-weight: 600;
    overflow-wrap: break-word;
  }

  table.items th.hsn,
  table.items td.hsn {
    text-align: center;
    width: 74px;
    padding-left: 6px;
    padding-right: 6px;
    color: #475569;
    font-size: 12.5px;
    /* Long HSN/SAC codes are a single unbreakable token: without this they
       spill into the item column instead of wrapping. */
    overflow-wrap: anywhere;
  }

  table.items th.qty,
  table.items td.qty {
    width: 60px;
    padding-left: 7px;
    padding-right: 7px;
  }

  table.items th.price,
  table.items td.price {
    width: 90px;
    padding-left: 7px;
    padding-right: 7px;
  }

  table.items th.mrp,
  table.items td.mrp {
    width: 80px;
    padding-left: 7px;
    padding-right: 7px;
    color: #475569;
    font-size: 12.5px;
  }

  table.items th.tax,
  table.items td.tax {
    width: 40px;
    padding-left: 6px;
    padding-right: 6px;
    color: #475569;
  }

  table.items th.amnt,
  table.items td.amnt {
    width: 94px;
    padding-left: 7px;
    padding-right: 7px;
    font-weight: 700;
  }

  .unit {
    color: #94a3b8;
    font-weight: 400;
    font-size: 12px;
  }

  .totals-box {
    margin-top: 14px;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 18px;
    /* Never let totals or the signature be cut in half by a page edge. */
    page-break-inside: avoid;
    break-inside: avoid;
  }

  table.totals {
    border-collapse: separate;
    border-spacing: 0;
    width: 46%;
    font-size: 13.5px;
  }

  table.totals tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }

  table.totals td {
    padding: 5px 12px;
  }

  table.totals td:last-child {
    text-align: right;
    font-weight: 600;
  }

  table.totals tr.grand td {
    background: #4f46e5;
    color: #fff;
    font-size: 15px;
    font-weight: 800;
    padding-top: 8px;
    padding-bottom: 8px;
  }

  table.totals tr.grand td:first-child {
    border-radius: 8px 0 0 8px;
  }

  table.totals tr.grand td:last-child {
    border-radius: 0 8px 8px 0;
    font-size: 17px;
  }

  table.totals tr.paid td:last-child {
    color: #059669;
    font-weight: 700;
  }

  table.totals tr.saved td:last-child {
    color: #059669;
    font-weight: 700;
  }

  table.totals tr.due td:last-child {
    color: #e11d48;
    font-weight: 700;
  }

  .qr {
    text-align: center;
  }

  .qr img {
    width: 92px;
    height: 92px;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 3px;
    background: #fff;
  }

  .head-qr {
    display: inline-block;
  }

  .head-qr img {
    width: 110px;
    height: 110px;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 4px;
    background: #fff;
  }

  .scan-label {
    font-size: 11px;
    color: #64748b;
    margin-top: 3px;
    letter-spacing: 0.4px;
  }

  .totals-box .sign-box {
    width: 240px;
    text-align: center;
    font-size: 13.5px;
    color: #64748b;
  }

  .totals-box .sign-box .line {
    border-top: 1.5px solid #0f172a;
    padding-top: 6px;
    margin-bottom: 3px;
  }

  .footer-note {
    margin-top: 26px;
    text-align: center;
    font-size: 12.5px;
    color: #64748b;
    line-height: 1.7;
    border-top: 1px dashed #e2e8f0;
    padding-top: 12px;
    page-break-inside: avoid;
  }

  .footer-note .thanks {
    font-size: 17px;
    font-weight: 700;
    color: #0f172a;
    margin-bottom: 3px;
  }
</style>
</head>
<body>
<div class="page">
  <div class="accent"></div>

  <table class="head">
    <tr>
      <td class="brand">
        <div class="brand-row">
          ${store.logo ? `<img class="logo" src="${store.logo}" alt="logo" />` : ""}
          <div>
            <div class="brand-name">${escapeHTML(store.name)}</div>
            ${taglineParts ? `<div class="tagline">${taglineParts}</div>` : ""}
            ${bankInline ? `<div class="bank-inline">${bankInline}</div>` : ""}
          </div>
        </div>
      </td>
      <td class="meta">
        <div class="doctype">Invoice</div>
        ${paymentQr ? `
        <div class="qr head-qr">
          <img src="${paymentQr}" alt="payment QR" />
          <div class="scan-label">SCAN TO PAY</div>
        </div>
        ` : `
        <div><span class="inv-no">${escapeHTML(sale.invoice_no || "—")}</span></div>
        <div class="meta-line">
          <strong>${escapeHTML(date)}</strong>
          ${sale.payment_method ? `&nbsp;&middot;&nbsp;<strong>${escapeHTML((sale.payment_method || "cash").toUpperCase())}</strong>` : ""}
          ${sale.status ? `<span class="muted">&nbsp;&middot;&nbsp;${escapeHTML((sale.status || "paid").toUpperCase())}</span>` : ""}
        </div>
        `}
      </td>
    </tr>
  </table>

  <div class="billto">
    <div class="label">Billed To</div>
    <div class="cname">${escapeHTML(sale.customer || "Walk-in")}</div>
    ${customerAddress ? `<div class="sub">Addr: ${escapeHTML(customerAddress)}</div>` : ""}
    <div class="sub">
      ${sale.customer_phone ? `Ph: ${escapeHTML(sale.customer_phone)}&nbsp;&middot;&nbsp;` : ""}
      ${sale.note ? `Note: ${escapeHTML(sale.note)}` : ""}
    </div>
    <div class="bill-meta">
      <span class="chip"><span class="lbl">Invoice&nbsp;No.</span>&nbsp;<b>${escapeHTML(sale.invoice_no || "—")}</b></span>
      <span class="chip"><span class="lbl">Date</span>&nbsp;<b>${escapeHTML(date)}</b></span>
      ${sale.payment_method ? `<span class="chip"><span class="lbl">Payment</span>&nbsp;<b>${escapeHTML((sale.payment_method || "cash").toUpperCase())}</b></span>` : ""}
    </div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th class="num">#</th>
        <th class="item">Item</th>
        <th class="hsn">HSN</th>
        <th class="qty">Qty</th>
        <th class="price">Price</th>
        <th class="mrp">MRP</th>
        <th class="tax">Tax</th>
        <th class="amnt">Amount</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>

  <div class="totals-box">
    <div class="sign-box">
      <div class="line">For ${escapeHTML(store.name || "the store")}</div>
      Authorized signatory
    </div>
    <table class="totals">
      <tr><td>Subtotal</td><td>${fmtMoney(subtotal)}</td></tr>
      ${taxTotal ? `<tr><td>Tax (included)</td><td>${fmtMoney(taxTotal)}</td></tr>` : ""}
      ${savedTotal > 0 ? `<tr class="saved"><td>You Saved vs MRP</td><td>${fmtMoney(savedTotal)}</td></tr>` : ""}
      ${voucherDiscount > 0 ? `<tr><td>Discount (voucher)</td><td>-${fmtMoney(voucherDiscount)}</td></tr>` : ""}
      ${pointsDiscount > 0 ? `<tr><td>Points redeemed (${pointsRedeemed})</td><td>-${fmtMoney(pointsDiscount)}</td></tr>` : ""}
      <tr class="grand"><td>Grand Total</td><td>${fmtMoney(total)}</td></tr>
      <tr class="paid"><td>Paid</td><td>${fmtMoney(paid)}</td></tr>
      ${pointsEarned > 0 ? `<tr><td>Points earned</td><td>${pointsEarned}</td></tr>` : ""}
      ${outstanding > 0 ? `<tr class="due"><td>Balance Due</td><td>${fmtMoney(outstanding)}</td></tr>` : ""}
    </table>
  </div>

  <div class="footer-note">
    <div class="thanks">${escapeHTML(store.footerText || "Thank you for your business!")}</div>
    <div>Printed ${fmtDateTime(new Date())}</div>
  </div>
</div>
</body>
</html>`;
}

export function printProductCatalogue(store, products = []) {
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };

  const html = buildCatalogueHTML(info, products);
  printHTML(html);
}

function buildCatalogueHTML(store, products) {
  const groups = [];
  products.forEach((p) => {
    const key = p.category || "Uncategorized";
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, subcategory: p.subcategory || "", items: [] };
      groups.push(g);
    }
    g.items.push(p);
  });

  const totalCount = products.length;
  const date = fmtDate(new Date());

  const taglineParts = [
    store.address ? escapeHTML(store.address) : "",
    store.phone ? `Ph: ${escapeHTML(store.phone)}` : "",
    store.taxNo ? `Tax No: ${escapeHTML(store.taxNo)}` : ""
  ].filter(Boolean).join("&nbsp;&middot;&nbsp;");

  const sections = groups
    .map((g) => {
      const rows = g.items
        .map((p, i) => {
          const selling = Number(p.selling_price) || 0;
          const market = Number(p.market_price) || 0;
          const stock = Number(p.stock) || 0;
          const unit = escapeHTML(p.unit || "pcs");
          return `
        <tr>
          <td class="num">${i + 1}</td>
          <td class="item">
            ${escapeHTML(p.name || "—")}
            ${p.sku ? `<div class="sku">${escapeHTML(p.sku)}</div>` : ""}
          </td>
          <td class="unit">${unit}</td>
          <td class="hsn">${escapeHTML(p.hsn_code || "—")}</td>
          <td class="mrp">${market > 0 ? fmtMoney(market) : "—"}</td>
          <td class="price">${selling > 0 ? fmtMoney(selling) : "—"}</td>
          <td class="stock">${stock} ${unit}</td>
        </tr>`;
        })
        .join("");
      const heading = g.subcategory ? `<span class="sub"> · ${escapeHTML(g.subcategory)}</span>` : "";
      return `
    <div class="section">
      <div class="section-head">
        <span class="name">${escapeHTML(g.key)}</span>${heading}
        <span class="count">${g.items.length} item${g.items.length === 1 ? "" : "s"}</span>
      </div>
      <table class="items">
        <thead>
          <tr>
            <th class="num">#</th>
            <th class="item">Product</th>
            <th class="unit">Unit</th>
            <th class="hsn">HSN</th>
            <th class="mrp">MRP</th>
            <th class="price">Selling</th>
            <th class="stock">Stock</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Product Catalogue — ${escapeHTML(store.name)}</title>
<style>
  @page {
    size: A4;
    margin: 16mm 18mm;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  body {
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px;
    color: #0f172a;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .accent {
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(90deg, #4f46e5, #7c3aed, #06b6d4);
    margin-bottom: 16px;
  }

  table.head {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }

  table.head td {
    vertical-align: middle;
  }

  td.brand {
    width: 62%;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .brand-row img.logo {
    max-height: 64px;
    max-width: 80px;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 4px;
    background: #fff;
  }

  .brand-name {
    font-size: 24px;
    font-weight: 800;
    letter-spacing: 0.2px;
    color: #0f172a;
  }

  .tagline {
    font-size: 12px;
    color: #64748b;
    line-height: 1.6;
    margin-top: 3px;
  }

  td.meta {
    text-align: right;
  }

  .doctype {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: #4f46e5;
    margin-bottom: 6px;
  }

  .doc-badge {
    display: inline-block;
    font-size: 17px;
    font-weight: 800;
    letter-spacing: 0.5px;
    color: #0f172a;
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    border-radius: 8px;
    padding: 5px 14px;
    margin-bottom: 6px;
  }

  .meta-line {
    font-size: 12px;
    color: #475569;
  }

  .section {
    margin-top: 14px;
    page-break-inside: auto;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    gap: 6px;
    background: #eef2ff;
    border-left: 4px solid #4f46e5;
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 13px;
    font-weight: 700;
    color: #1e1b4b;
    letter-spacing: 0.3px;
    page-break-inside: avoid;
  }

  .section-head .name {
    text-transform: uppercase;
  }

  .section-head .sub {
    font-weight: 600;
    color: #64748b;
    font-size: 12px;
  }

  .section-head .count {
    margin-left: auto;
    font-size: 11px;
    font-weight: 600;
    color: #4f46e5;
  }

  .section, table.items {
    page-break-inside: auto;
  }

  table.items {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
    margin-top: 4px;
  }

  table.items thead {
    display: table-header-group;
  }

  table.items th {
    background: #4f46e5;
    color: #fff;
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    text-align: right;
    padding: 6px 8px;
    border-bottom: 2px solid #3730a3;
  }

  table.items th:first-child {
    border-radius: 8px 0 0 0;
  }

  table.items th:last-child {
    border-radius: 0 8px 0 0;
  }

  table.items td {
    padding: 5px 8px;
    border-bottom: 1px solid #eef2f7;
    font-size: 11.5px;
    text-align: right;
  }

  table.items tbody tr:nth-child(even) {
    background: #f8fafc;
  }

  table.items tbody tr:last-child td {
    border-bottom: 1px solid #4f46e5;
  }

  table.items th.num,
  table.items td.num {
    text-align: center;
    width: 26px;
    color: #94a3b8;
  }

  table.items th.item,
  table.items td.item {
    text-align: left;
    font-weight: 650;
    word-wrap: break-word;
  }

  table.items .sku {
    font-weight: 400;
    font-size: 10px;
    color: #94a3b8;
  }

  table.items th.unit,
  table.items td.unit {
    width: 54px;
    color: #475569;
  }

  table.items th.hsn,
  table.items td.hsn {
    width: 52px;
    color: #475569;
    font-size: 10.5px;
  }

  table.items th.mrp,
  table.items td.mrp {
    width: 60px;
    color: #475569;
    font-size: 11px;
  }

  table.items th.price,
  table.items td.price {
    width: 78px;
    font-weight: 700;
  }

  table.items th.stock,
  table.items td.stock {
    width: 62px;
    color: #64748b;
    font-size: 10.5px;
  }

  .summary {
    margin-top: 16px;
    border-top: 2px solid #4f46e5;
    padding-top: 8px;
    text-align: right;
    font-size: 12px;
    font-weight: 600;
    color: #1e1b4b;
  }

  .footer-note {
    margin-top: 26px;
    text-align: center;
    font-size: 11px;
    color: #64748b;
    line-height: 1.7;
    border-top: 1px dashed #e2e8f0;
    padding-top: 10px;
  }

  .footer-note .thanks {
    font-size: 14px;
    font-weight: 700;
    color: #0f172a;
    margin-bottom: 2px;
  }
</style>
</head>
<body>
<div class="page">
  <div class="accent"></div>

  <table class="head">
    <tr>
      <td class="brand">
        <div class="brand-row">
          ${store.logo ? `<img class="logo" src="${store.logo}" alt="logo" />` : ""}
          <div>
            <div class="brand-name">${escapeHTML(store.name)}</div>
            ${taglineParts ? `<div class="tagline">${taglineParts}</div>` : ""}
          </div>
        </div>
      </td>
      <td class="meta">
        <div class="doctype">Catalogue</div>
        <div><span class="doc-badge">Product Catalogue</span></div>
        <div class="meta-line">
          <strong>${escapeHTML(date)}</strong>
          &nbsp;&middot;&nbsp;<strong>${totalCount} item${totalCount === 1 ? "" : "s"}</strong>
        </div>
      </td>
    </tr>
  </table>

  ${sections}

  <div class="summary">
    Total products: ${totalCount} · Prices in ₹
  </div>

  <div class="footer-note">
    <div class="thanks">${escapeHTML(store.footerText || "Thank you for your business!")}</div>
    <div>All prices are subject to change without notice.</div>
    <div>Printed ${fmtDateTime(new Date())}</div>
  </div>
</div>
</body>
</html>`;
}

export function printSupplierPurchaseBills(store, purchases = [], range = {}) {
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };

  const html = buildPurchasesBillsHTML(info, purchases, range);
  printHTML(html);
}

function buildPurchasesBillsHTML(store, purchases, range) {
  const date = fmtDateTime(new Date());
  const rangeLabel = [fmtDate(range.from), fmtDate(range.to)].filter(Boolean).join(" to ");
  const rangeText = rangeLabel ? ` · Range: ${escapeHTML(rangeLabel)}` : "";

  const taglineParts = [
    store.address ? escapeHTML(store.address) : "",
    store.phone ? `Ph: ${escapeHTML(store.phone)}` : "",
    store.taxNo ? `Tax No: ${escapeHTML(store.taxNo)}` : ""
  ].filter(Boolean).join("&nbsp;&middot;&nbsp;");

  const billPages = purchases
    .map((p, idx) => {
      const items = (p.items || []).map((it) => {
        const packSize = Number(it.pack_size) || 1;
        const qty = Number(it.quantity) || 1;
        const totalQty = qty * packSize;
        const sub = (Number(it.purchase_price) || 0) * totalQty;
        const taxAmt = (sub * (Number(it.tax) || 0)) / 100;
        const amount = sub + taxAmt - (Number(it.discount) || 0);
        return { ...it, packSize, qty, totalQty, amount };
      });
      const itemsTotal = items.reduce((a, it) => a + it.amount, 0);
      const charges = Number(p.additional_charges) || 0;
      const grandTotal = itemsTotal + charges || Number(p.grand_total) || 0;

      const itemRows = items
        .map(
          (it, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td class="item">
            ${escapeHTML(it.item_name || "—")}
            ${it.hsn_code ? `<div class="sku">HSN: ${escapeHTML(it.hsn_code)}</div>` : ""}
          </td>
          <td class="unit">${escapeHTML(it.pack_sub_unit || "")}</td>
          <td class="num">${fmtQty(it.qty)}</td>
          <td class="num">${fmtQty(it.packSize)}</td>
          <td class="num">${fmtQty(it.totalQty)}</td>
          <td class="price">${fmtMoney(it.purchase_price)}</td>
          <td class="price">${fmtMoney(it.amount)}</td>
        </tr>`
        )
        .join("");

      const billImages =
        Array.isArray(p.bill_images) && p.bill_images.length > 0
          ? p.bill_images
          : p.bill_image
            ? [p.bill_image]
            : [];
      const billNumber = p.invoice_no || `#${p.id}`;

      const imagesHtml = billImages
        .map(
          (img, i) => `
      <div class="bill-shot">
        ${billImages.length > 1 ? `<p class="bill-shot-label">Bill image ${i + 1} of ${billImages.length}</p>` : ""}
        <img class="bill-img" src="${img}" alt="Bill image ${i + 1}" />
      </div>`
        )
        .join("");

      const body = billImages.length
        ? imagesHtml
        : `<div class="no-bill">
        <p class="no-bill-title">No bill image uploaded for this purchase</p>
        <table class="items">
          <thead>
            <tr>
              <th class="num">#</th>
              <th class="item">Item</th>
              <th class="unit">Unit</th>
              <th class="num">Packs</th>
              <th class="num">Size</th>
              <th class="num">Qty</th>
              <th class="price">Rate</th>
              <th class="price">Amount</th>
            </tr>
          </thead>
          <tbody>${itemRows || `<tr><td class="num" colspan="8">No items</td></tr>`}</tbody>
        </table>
        ${charges > 0 ? `<div class="charges">Additional charges: ${fmtMoney(charges)}</div>` : ""}
        <div class="grand">Grand Total: ${fmtMoney(grandTotal)}</div>
      </div>`;

      return `
  <div class="bill-page${idx === 0 ? " first" : ""}">
    <div class="bill-head">
      <div>
        <p class="bill-name">${escapeHTML(p.supplier_name || "Unknown supplier")}</p>
        ${p.supplier_company ? `<p class="bill-company">${escapeHTML(p.supplier_company)}</p>` : ""}
      </div>
      <div class="bill-meta">
        <div class="meta-line"><strong>Bill No:</strong> ${escapeHTML(billNumber)}</div>
        <div class="meta-line"><strong>Date:</strong> ${escapeHTML(fmtDateTime(p.purchased_at))}</div>
        <div class="meta-line"><strong>Items:</strong> ${items.length}</div>
        <div class="meta-line"><strong>Total:</strong> ${fmtMoney(grandTotal)}</div>
      </div>
    </div>
    ${body}
    <div class="bill-foot">${escapeHTML(billNumber)}${p.additional_charges ? ` &nbsp;&middot;&nbsp; Charges: ${fmtMoney(p.additional_charges)}` : ""}</div>
  </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Purchase Bills — ${escapeHTML(store.name)}</title>
<style>
  @page {
    size: A4;
    margin: 14mm 16mm;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  body {
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px;
    color: #0f172a;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .accent {
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(90deg, #4f46e5, #7c3aed, #06b6d4);
    margin-bottom: 14px;
  }

  table.head {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    margin-bottom: 8px;
  }

  table.head td {
    vertical-align: middle;
  }

  td.brand {
    width: 62%;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .brand-row img.logo {
    max-height: 60px;
    max-width: 76px;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 4px;
    background: #fff;
  }

  .brand-name {
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.2px;
    color: #0f172a;
  }

  .tagline {
    font-size: 12px;
    color: #64748b;
    line-height: 1.6;
    margin-top: 3px;
  }

  td.meta {
    text-align: right;
  }

  .doctype {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: #4f46e5;
    margin-bottom: 4px;
  }

  .doc-badge {
    display: inline-block;
    font-size: 16px;
    font-weight: 800;
    letter-spacing: 0.5px;
    color: #0f172a;
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    border-radius: 8px;
    padding: 5px 14px;
    margin-bottom: 5px;
  }

  .meta-line {
    font-size: 12px;
    color: #475569;
  }

  .bill-page {
    page-break-inside: avoid;
    margin-top: 16px;
  }

  .bill-page + .bill-page {
    page-break-before: always;
  }

  .bill-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    background: #eef2ff;
    border-left: 4px solid #4f46e5;
    border-radius: 8px;
    padding: 10px 14px;
    page-break-inside: avoid;
  }

  .bill-name {
    font-size: 15px;
    font-weight: 800;
    color: #1e1b4b;
  }

  .bill-company {
    font-size: 11.5px;
    color: #64748b;
    margin-top: 2px;
  }

  .bill-meta {
    text-align: right;
  }

  .bill-shot {
    margin-top: 10px;
    text-align: center;
    page-break-inside: avoid;
  }

  .bill-shot-label {
    font-size: 11px;
    font-weight: 600;
    color: #64748b;
    margin: 10px 0 4px;
  }

  .bill-img {
    max-width: 100%;
    max-height: 215mm;
    object-fit: contain;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 4px;
    background: #fff;
  }

  .no-bill {
    margin-top: 10px;
  }

  .no-bill-title {
    font-size: 12px;
    font-weight: 700;
    color: #94a3b8;
    margin-bottom: 8px;
  }

  table.items {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
  }

  table.items thead {
    display: table-header-group;
  }

  table.items th {
    background: #4f46e5;
    color: #fff;
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    text-align: right;
    padding: 6px 8px;
    border-bottom: 2px solid #3730a3;
  }

  table.items th:first-child {
    border-radius: 8px 0 0 0;
  }

  table.items th:last-child {
    border-radius: 0 8px 0 0;
  }

  table.items td {
    padding: 5px 8px;
    border-bottom: 1px solid #eef2f7;
    font-size: 11.5px;
    text-align: right;
  }

  table.items tbody tr:nth-child(even) {
    background: #f8fafc;
  }

  table.items tbody tr:last-child td {
    border-bottom: 1px solid #4f46e5;
  }

  table.items th.num,
  table.items td.num {
    text-align: center;
    width: 30px;
    color: #94a3b8;
  }

  table.items th.item,
  table.items td.item {
    text-align: left;
    font-weight: 650;
    word-wrap: break-word;
  }

  table.items .sku {
    font-weight: 400;
    font-size: 10px;
    color: #94a3b8;
  }

  table.items th.unit,
  table.items td.unit {
    width: 48px;
    color: #475569;
  }

  table.items th.price,
  table.items td.price {
    width: 82px;
    font-weight: 700;
  }

  .charges {
    margin-top: 8px;
    text-align: right;
    font-size: 11.5px;
    color: #475569;
  }

  .grand {
    margin-top: 6px;
    border-top: 2px solid #4f46e5;
    padding-top: 7px;
    text-align: right;
    font-size: 13px;
    font-weight: 800;
    color: #1e1b4b;
  }

  .bill-foot {
    margin-top: 8px;
    font-size: 10.5px;
    color: #94a3b8;
    text-align: right;
  }

  .footer-note {
    margin-top: 22px;
    text-align: center;
    font-size: 11px;
    color: #64748b;
    line-height: 1.7;
    border-top: 1px dashed #e2e8f0;
    padding-top: 10px;
  }

  .footer-note .thanks {
    font-size: 14px;
    font-weight: 700;
    color: #0f172a;
    margin-bottom: 2px;
  }
</style>
</head>
<body>
<div class="accent"></div>

<table class="head">
  <tr>
    <td class="brand">
      <div class="brand-row">
        ${store.logo ? `<img class="logo" src="${store.logo}" alt="logo" />` : ""}
        <div>
          <div class="brand-name">${escapeHTML(store.name)}</div>
          ${taglineParts ? `<div class="tagline">${taglineParts}</div>` : ""}
        </div>
      </div>
    </td>
    <td class="meta">
      <div class="doctype">Purchase Bills</div>
      <div><span class="doc-badge">Supplier Purchase Bills</span></div>
      <div class="meta-line">
        <strong>${escapeHTML(date)}</strong>
        &nbsp;&middot;&nbsp;<strong>${purchases.length} bill${purchases.length === 1 ? "" : "s"}</strong>${rangeText}
      </div>
    </td>
  </tr>
</table>

${billPages}

<div class="footer-note">
  <div class="thanks">${escapeHTML(store.footerText || "Thank you for your business!")}</div>
  <div>Bill images shown as uploaded. Generated ${escapeHTML(date)}</div>
</div>
</body>
</html>`;
}

function storeBankText(store) {
  return [
    store.bankHolder ? `Acct Holder: ${escapeHTML(store.bankHolder)}` : "",
    store.bankName ? `Bank: ${escapeHTML(store.bankName)}` : "",
    store.bankAccountNo ? `Acct: ${escapeHTML(store.bankAccountNo)}` : "",
    store.ifsc ? `IFSC: ${escapeHTML(store.ifsc)}` : "",
    store.upiId ? `UPI: ${escapeHTML(store.upiId)}` : ""
  ].filter(Boolean);
}

function upiPaymentUri(store, amount, reference) {
  const upiId = String(store.upiId || "").trim();
  const amt = Math.round((Number(amount) || 0) * 100) / 100;
  if (!upiId || !(amt > 0)) return "";
  return `upi://pay?${[
    `pa=${encodeURIComponent(upiId)}`,
    store.name ? `pn=${encodeURIComponent(store.name)}` : "",
    `am=${amt.toFixed(2)}`,
    "cu=INR",
    reference ? `tn=${encodeURIComponent(reference)}` : ""
  ].filter(Boolean).join("&")}`;
}

function upiQrDataUrl(store, amount, reference) {
  const uri = upiPaymentUri(store, amount, reference);
  if (!uri) return "";
  try {
    const qr = qrcode(0, "M");
    qr.addData(uri);
    qr.make();
    return qr.createDataURL(6, 0);
  } catch {
    return "";
  }
}

// With a UPI ID saved, every bill gets its own QR for the amount still due.
// The uploaded static QR is kept as a fallback for shops that have not added one.
function salePaymentQr(store, sale, total, paid) {
  if (!String(store.upiId || "").trim()) return store.qrCode || "";
  const due = Math.max(0, (Number(total) || 0) - (Number(paid) || 0));
  return due > 0 ? upiQrDataUrl(store, due, sale.invoice_no || "") : "";
}

function escapeHTML(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function printCustomerPaymentStatement(store = {}, customer = {}, bills = [], payments = []) {
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };
  printHTML(buildCustomerPaymentStatementHTML(info, customer, bills, payments));
}

function buildCustomerPaymentStatementHTML(store, customer, bills, payments) {
  const billList = Array.isArray(bills) ? bills : [];
  const paymentList = [...(Array.isArray(payments) ? payments : [])].sort(
    (a, b) =>
      new Date(a.paid_on || a.created_at || 0).getTime() -
      new Date(b.paid_on || b.created_at || 0).getTime()
  );
  const totals = billList.reduce(
    (acc, b) => {
      acc.bill += Number(b.total) || 0;
      acc.paid += Number(b.paid) || 0;
      acc.due += Number(b.due) || 0;
      return acc;
    },
    { bill: 0, paid: 0, due: 0 }
  );
  const paidTotal = paymentList.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const customerName = customer.name || customer.customer || "Walk-in";
  const customerSubs = [customer.phone].filter(Boolean);
  const titleParts = [
    store.address ? escapeHTML(store.address) : "",
    store.phone ? `Ph: ${escapeHTML(store.phone)}` : "",
    store.taxNo ? `Tax No: ${escapeHTML(store.taxNo)}` : ""
  ].filter(Boolean);

  const billRows = billList
    .map(
      (b, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td class="mono">${escapeHTML(b.invoice_no || "—")}</td>
          <td>${escapeHTML(fmtDate(b.created_at))}</td>
          <td class="money">${fmtMoney(b.total)}</td>
          <td class="money">${fmtMoney(b.paid)}</td>
          <td class="money due">${fmtMoney(b.due)}</td>
        </tr>`
    )
    .join("");

  const paymentRows = paymentList
    .map(
      (p, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td>${escapeHTML(p.paid_on ? fmtDate(p.paid_on) : fmtDateTime(p.created_at))}</td>
          <td class="mono">${escapeHTML(p.invoice_no || "—")}</td>
          <td>${escapeHTML(p.method_label || p.method || "—")}</td>
          <td class="money paid">${fmtMoney(p.amount)}</td>
          <td class="note">${escapeHTML(p.note || "—")}</td>
        </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Payment Statement — ${escapeHTML(customerName)}</title>
<style>
  @page { size: A4; margin: 12mm 13mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px;
    color: #0f172a;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .accent {
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(90deg, #4f46e5, #7c3aed, #06b6d4);
    margin-bottom: 14px;
  }
  table.head { width: 100%; border-collapse: collapse; }
  table.head td { vertical-align: top; }
  .store { font-size: 22px; font-weight: 800; letter-spacing: -0.4px; }
  .store-meta { margin-top: 3px; font-size: 10.5px; color: #64748b; }
  .doc { text-align: right; }
  .doc-title {
    font-size: 15px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: #4338ca;
  }
  .doc-meta { margin-top: 4px; font-size: 10.5px; color: #64748b; }
  .customer {
    margin-top: 16px;
    border: 1px solid #e2e8f0;
    border-left: 4px solid #4f46e5;
    border-radius: 10px;
    padding: 11px 14px;
    background: #f8fafc;
  }
  .label {
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: #94a3b8;
  }
  .cname { margin-top: 3px; font-size: 16px; font-weight: 800; }
  .customer-sub { margin-top: 2px; font-size: 11px; color: #64748b; }
  .summary {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin-top: 12px;
  }
  .stat {
    border: 1px solid #e2e8f0;
    border-radius: 9px;
    padding: 9px 11px;
    background: #fff;
  }
  .stat-label {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    color: #94a3b8;
  }
  .stat-value { margin-top: 4px; font-size: 15px; font-weight: 800; }
  .stat-value.rose { color: #e11d48; }
  .stat-value.emerald { color: #047857; }
  .section { margin-top: 16px; }
  .section-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 6px;
    font-size: 12px;
    font-weight: 800;
    color: #1e293b;
  }
  .section-title .count { font-size: 10px; font-weight: 600; color: #94a3b8; }
  table.items { width: 100%; border-collapse: collapse; font-size: 11px; }
  table.items thead { display: table-header-group; }
  table.items th {
    padding: 7px 8px;
    border-top: 1px solid #cbd5e1;
    border-bottom: 2px solid #cbd5e1;
    background: #f8fafc;
    text-align: left;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.7px;
    text-transform: uppercase;
    color: #64748b;
  }
  table.items td {
    padding: 7px 8px;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: top;
  }
  table.items tbody tr:nth-child(even) { background: #fbfcfe; }
  .num { width: 26px; text-align: center; color: #94a3b8; }
  .mono { font-family: "Courier New", monospace; font-size: 10px; }
  .money { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .due { color: #e11d48; font-weight: 800; }
  .paid { color: #047857; font-weight: 700; }
  .note { max-width: 180px; color: #64748b; }
  .empty {
    padding: 18px 10px;
    text-align: center;
    color: #94a3b8;
    border-bottom: 1px solid #e2e8f0;
  }
  .total-line {
    margin-top: 8px;
    border: 1px solid #fecdd3;
    border-radius: 9px;
    background: #fff1f2;
    padding: 9px 12px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 700;
    color: #9f1239;
  }
  .total-line strong { font-size: 17px; }
  .sign-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 60px;
    margin-top: 34px;
  }
  .sign-box {
    border-top: 1px solid #cbd5e1;
    padding-top: 6px;
    text-align: center;
    font-size: 10px;
    color: #64748b;
  }
  .footer {
    margin-top: 20px;
    padding-top: 8px;
    border-top: 1px solid #e2e8f0;
    text-align: center;
    font-size: 9.5px;
    color: #94a3b8;
  }
</style>
</head>
<body>
  <div class="accent"></div>
  <table class="head">
    <tr>
      <td>
        <div class="store">${escapeHTML(store.name)}</div>
        ${titleParts.length ? `<div class="store-meta">${titleParts.join(" &middot; ")}</div>` : ""}
      </td>
      <td class="doc">
        <div class="doc-title">Customer Payment Statement</div>
        <div class="doc-meta">Printed: ${escapeHTML(fmtDateTime(new Date()))}</div>
      </td>
    </tr>
  </table>

  <div class="customer">
    <div class="label">Customer</div>
    <div class="cname">${escapeHTML(customerName)}</div>
    ${customerSubs.length ? `<div class="customer-sub">${customerSubs.map(escapeHTML).join(" &middot; ")}</div>` : ""}
  </div>

  <div class="summary">
    <div class="stat">
      <div class="stat-label">Bills pending</div>
      <div class="stat-value">${billList.length}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Total bill amount</div>
      <div class="stat-value">${fmtMoney(totals.bill)}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Total paid</div>
      <div class="stat-value emerald">${fmtMoney(totals.paid)}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Total pending</div>
      <div class="stat-value rose">${fmtMoney(totals.due)}</div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">
      <span>Pending bills</span>
      <span class="count">${billList.length} bill${billList.length === 1 ? "" : "s"}</span>
    </div>
    <table class="items">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Invoice</th>
          <th>Bill date</th>
          <th class="money">Bill amount</th>
          <th class="money">Paid</th>
          <th class="money">Pending</th>
        </tr>
      </thead>
      <tbody>
        ${billRows || `<tr><td class="empty" colspan="6">No pending bills</td></tr>`}
      </tbody>
    </table>
    <div class="total-line">
      <span>Total pending amount</span>
      <strong>${fmtMoney(totals.due)}</strong>
    </div>
  </div>

  <div class="section">
    <div class="section-title">
      <span>Payments recorded — date wise</span>
      <span class="count">${paymentList.length} entr${paymentList.length === 1 ? "y" : "ies"} &middot; ${fmtMoney(paidTotal)}</span>
    </div>
    <table class="items">
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Payment date</th>
          <th>Invoice</th>
          <th>Method</th>
          <th class="money">Amount</th>
          <th>Note</th>
        </tr>
      </thead>
      <tbody>
        ${paymentRows || `<tr><td class="empty" colspan="6">No payments recorded against pending bills</td></tr>`}
      </tbody>
    </table>
  </div>

  <div class="sign-row">
    <div class="sign-box">Customer signature</div>
    <div class="sign-box">For ${escapeHTML(store.name)}</div>
  </div>

  <div class="footer">
    This statement lists currently pending bills and payments recorded against them.
  </div>
</body>
</html>`;
}

export function printCustomerPaymentReceipt58(store = {}, customer = {}, bills = [], payments = []) {
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };
  printHTML(buildCustomerPaymentReceipt58HTML(info, customer, bills, payments), PRINT_SIZES.thermal58);
}

export function buildCustomerPaymentReceipt58HTML(store, customer, bills, payments) {
  const billList = Array.isArray(bills) ? bills : [];
  const paymentList = [...(Array.isArray(payments) ? payments : [])].sort(
    (a, b) =>
      new Date(a.paid_on || a.created_at || 0).getTime() -
      new Date(b.paid_on || b.created_at || 0).getTime()
  );
  const totals = billList.reduce(
    (acc, b) => {
      acc.bill += Number(b.total) || 0;
      acc.paid += Number(b.paid) || 0;
      acc.due += Number(b.due) || 0;
      return acc;
    },
    { bill: 0, paid: 0, due: 0 }
  );
  const paidTotal = paymentList.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const customerName = customer.name || customer.customer || "Walk-in";
  const rule = `<div class="rule"></div>`;

  const billRows = billList
    .map(
      (b, i) => `
      <div class="bill">
        <div class="b-head"><span>${i + 1}. ${escapeHTML(b.invoice_no || "—")}</span><span>${escapeHTML(fmtDate(b.created_at))}</span></div>
        <div class="kv"><span>Bill amount</span><span>${fmtMoney(b.total)}</span></div>
        <div class="kv"><span>Paid</span><span>${fmtMoney(b.paid)}</span></div>
        <div class="kv due"><span>Pending</span><span>${fmtMoney(b.due)}</span></div>
      </div>`
    )
    .join("");

  const paymentRows = paymentList
    .map(
      (p, i) => `
      <div class="bill">
        <div class="b-head"><span>${i + 1}. ${escapeHTML(p.paid_on ? fmtDate(p.paid_on) : fmtDateTime(p.created_at))}</span><span>${escapeHTML(p.method_label || p.method || "")}</span></div>
        <div class="kv"><span>Invoice</span><span>${escapeHTML(p.invoice_no || "—")}</span></div>
        <div class="kv amount"><span>Amount</span><span>${fmtMoney(p.amount)}</span></div>
        ${p.note ? `<div class="note">${escapeHTML(p.note)}</div>` : ""}
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Payment Receipt — ${escapeHTML(customerName)}</title>
<style>
  @page { size: 58mm auto; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html {
    width: 58mm;
    margin: 0;
    padding: 0;
    background: #fff;
  }
  body {
    width: 48mm;
    margin: 0 auto;
    padding: calc(8mm + 20px) 0 calc(14mm + 20px);
    background: #fff;
    font-family: "Courier New", "Consolas", Courier, monospace;
    font-size: 10px;
    line-height: 1.4;
    font-weight: 700;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .c { text-align: center; }
  .shop {
    font-size: 14px;
    font-weight: 900;
    line-height: 1.2;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    word-break: break-word;
  }
  .meta { font-size: 9px; font-weight: 600; line-height: 1.45; word-break: break-word; }
  .doc { font-size: 11px; font-weight: 900; letter-spacing: 2px; }
  .rule { border-top: 1px dashed #000; margin: 1.6mm 0; }
  .kv {
    display: flex;
    justify-content: space-between;
    gap: 1mm;
    font-size: 9.5px;
    font-weight: 700;
  }
  .kv span:first-child { flex: 0 0 auto; }
  .kv span:last-child { text-align: right; word-break: break-word; }
  .kv.due { font-weight: 900; border-top: 1px solid #000; margin-top: 0.6mm; padding-top: 0.6mm; }
  .bill {
    margin-bottom: 1.5mm;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .b-head {
    display: flex;
    justify-content: space-between;
    gap: 1mm;
    font-size: 9.5px;
    font-weight: 900;
  }
  .b-head span { min-width: 0; word-break: break-word; }
  .b-head span:last-child { flex: 0 0 auto; text-align: right; white-space: nowrap; }
  .amount { font-size: 10.5px; font-weight: 900; }
  .note { margin-top: 0.5mm; font-size: 8.5px; font-weight: 600; word-break: break-word; }
  .total {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 900;
    border-top: 1px solid #000;
    border-bottom: 1px solid #000;
    padding: 1.2mm 0;
    margin: 1mm 0;
    white-space: nowrap;
  }
  .section {
    font-size: 8.5px;
    font-weight: 900;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    margin-bottom: 1mm;
  }
  .foot { font-size: 9px; font-weight: 600; line-height: 1.5; word-break: break-word; }
  .thanks { font-size: 10px; font-weight: 900; letter-spacing: 0.5px; }
</style>
</head>
<body>
  <div class="c shop">${escapeHTML(store.name || "Store")}</div>
  ${store.address ? `<div class="c meta">${escapeHTML(store.address)}</div>` : ""}
  ${store.phone ? `<div class="c meta">Ph: ${escapeHTML(store.phone)}</div>` : ""}
  ${store.taxNo ? `<div class="c meta">GSTIN: ${escapeHTML(store.taxNo)}</div>` : ""}

  ${rule}
  <div class="c doc">PAYMENT RECEIPT</div>
  ${rule}

  <div class="kv"><span>Customer</span><span>${escapeHTML(customerName)}</span></div>
  ${customer.phone ? `<div class="kv"><span>Phone</span><span>${escapeHTML(customer.phone)}</span></div>` : ""}
  <div class="kv"><span>Printed</span><span>${escapeHTML(fmtDateTime(new Date()))}</span></div>
  <div class="kv"><span>Bills pending</span><span>${billList.length}</span></div>

  ${rule}
  <div class="kv"><span>Total bill amount</span><span>${fmtMoney(totals.bill)}</span></div>
  <div class="kv"><span>Total paid</span><span>${fmtMoney(totals.paid)}</span></div>
  <div class="total"><span>TOTAL PENDING</span><span>${fmtMoney(totals.due)}</span></div>

  ${rule}
  <div class="section">Pending bills</div>
  ${billRows || '<div class="foot">No pending bills</div>'}

  ${rule}
  <div class="section">Payments recorded — date wise</div>
  ${paymentRows || '<div class="foot">No payments recorded</div>'}
  ${paymentList.length ? `<div class="kv"><span>Total received</span><span>${fmtMoney(paidTotal)}</span></div>` : ""}

  ${rule}
  <div class="c thanks">THANK YOU!</div>
  <div class="c foot">Please keep this receipt</div>
  ${rule}
</body>
</html>`;
}

export function printVoucherSlip(store = {}, vouchers = [], meta = {}) {
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };
  const html = buildVoucherSlipHTML(info, vouchers, meta);
  printHTML(html);
}

function buildVoucherSlipHTML(store, vouchers, meta) {
  const list = Array.isArray(vouchers) ? vouchers : [];
  const campaign = (meta.campaign || "Offer").toString().trim() || "Offer";
  const ongoing = Number(meta.ongoing_discount) || 0;
  const customerName = meta.customerName || "";

  const taglineParts = [
    store.address ? escapeHTML(store.address) : "",
    store.phone ? `Ph: ${escapeHTML(store.phone)}` : ""
  ].filter(Boolean).join("&nbsp;&middot;&nbsp;");

  const couponCards = list
    .map((v, i) => {
      const amount = Number(v.amount) || 0;
      const validTxt = v.month_label
        ? `Valid month: <strong>${escapeHTML(v.month_label)}</strong>`
        : v.valid_to
          ? `Valid till <strong>${escapeHTML(String(v.valid_to).slice(0, 10))}</strong>`
          : "";
      return `
        <div class="coupon">
          <div class="coupon-top">
            <div class="amount">Rs ${amount || 0}</div>
            <div class="off">OFF</div>
          </div>
          <div class="coupon-code${voucherCodeClass(v.code)}">${escapeHTML(v.code || "—")}</div>
          <div class="coupon-meta">
            <div>${escapeHTML(v.customer_name || customerName || "Valued Customer")}</div>
            ${validTxt ? `<div>${validTxt}</div>` : ""}
          </div>
          <div class="cutout left"></div>
          <div class="cutout right"></div>
        </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Discount Vouchers — ${escapeHTML(campaign)}</title>
<style>
  @page { size: A4; margin: 11mm 14mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px; color: #0f172a; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .accent { height: 6px; border-radius: 3px; background: linear-gradient(90deg, #d97706, #f59e0b, #4f46e5); margin-bottom: 16px; }

  table.head { width: 100%; table-layout: fixed; border-collapse: collapse; }
  table.head td { vertical-align: middle; }
  td.brand { width: 62%; }
  .brand-row { display: flex; align-items: center; gap: 12px; }
  .brand-row img.logo { max-height: 60px; max-width: 80px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 4px; background: #fff; }
  .brand-name { font-size: 24px; font-weight: 800; color: #0f172a; }
  .tagline { font-size: 12px; color: #64748b; line-height: 1.6; margin-top: 3px; }
  td.meta { text-align: right; }
  .doctype { font-size: 13px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: #b45309; margin-bottom: 5px; }
  .campaign-name { display: inline-block; font-size: 18px; font-weight: 800; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 4px 12px; }

  .intro { margin-top: 14px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 10px 14px; font-size: 12px; line-height: 1.7; color: #78350f; }
  .intro strong { color: #92400e; }

  .grid { margin-top: 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .coupon { position: relative; border: 1.5px dashed #d97706; border-radius: 14px; padding: 14px 16px; background: #fffdf5; page-break-inside: avoid; }
  .coupon-top { display: flex; align-items: baseline; gap: 8px; }
  .amount { font-size: 30px; font-weight: 800; color: #b45309; }
  .off { font-size: 13px; font-weight: 800; letter-spacing: 2px; color: #d97706; }
  .coupon-code { margin-top: 8px; font-size: 16px; font-weight: 800; letter-spacing: 2px; color: #0f172a; }
  .coupon-code.long-code { font-size: 14px; letter-spacing: 1px; }
  .coupon-meta { margin-top: 8px; font-size: 11.5px; color: #475569; line-height: 1.6; }
  .coupon-meta strong { color: #0f172a; }
  .cutout { position: absolute; top: 50%; width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 1.5px solid #d97706; }
  .cutout.left { left: -9px; transform: translateY(-50%); }
  .cutout.right { right: -9px; transform: translateY(-50%); }

  .foot { margin-top: 22px; border-top: 1px solid #e2e8f0; padding-top: 12px; display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; page-break-inside: avoid; }
  .foot .label { font-size: 11px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase; color: #b45309; margin-bottom: 4px; }
  .bank-line { font-size: 12px; line-height: 1.7; color: #334155; }

  .footer-note { margin-top: 20px; text-align: center; font-size: 11px; color: #64748b; line-height: 1.7; border-top: 1px dashed #e2e8f0; padding-top: 10px; page-break-inside: avoid; }
  .footer-note .thanks { font-size: 15px; font-weight: 700; color: #0f172a; margin-bottom: 2px; }
</style>
</head>
<body>
<div class="page">
  <div class="accent"></div>

  <table class="head">
    <tr>
      <td class="brand">
        <div class="brand-row">
          ${store.logo ? `<img class="logo" src="${store.logo}" alt="logo" />` : ""}
          <div>
            <div class="brand-name">${escapeHTML(store.name)}</div>
            ${taglineParts ? `<div class="tagline">${taglineParts}</div>` : ""}
          </div>
        </div>
      </td>
      <td class="meta">
        <div class="doctype">Discount Vouchers</div>
        <div><span class="campaign-name">${escapeHTML(campaign)}</span></div>
      </td>
    </tr>
  </table>

  ${customerName ? `<div class="intro">Gift vouchers for <strong>${escapeHTML(customerName)}</strong> — redeem one voucher in each of the next months.</div>` : `<div class="intro">Gift vouchers for our valued customers.<strong> Don't miss out!</strong></div>`}

  <div class="grid">${couponCards || `<div class="coupon"><div>No vouchers on this slip.</div></div>`}</div>

  ${ongoing > 0 ? `
  <div class="foot">
    <div>
      <div class="label">Plus ongoing discount</div>
      <div class="bank-line">Enjoy an <strong>extra ${ongoing}% off</strong> on every purchase on top of the voucher discount. No minimum order.</div>
    </div>
  </div>
  ` : ""}

  <div class="footer-note">
    <div class="thanks">${escapeHTML(store.footerText || "Thank you for your business!")}</div>
    <div>Vouchers are valid only for the month shown on each coupon and cannot be exchanged for cash.</div>
    <div>Printed ${fmtDateTime(new Date())}</div>
  </div>
</div>
</body>
</html>`;
}

export function printQuotationA4(quote = {}, storeInfo = {}) {
  const store = {
    name: storeInfo.name || "Royal Spicy Masala",
    address: storeInfo.address || "",
    phone: storeInfo.phone || "",
    ...storeInfo
  };
  const html = buildQuotationHTML(store, quote);
  printHTML(html);
}

function buildQuotationHTML(store, quote) {
  const items = Array.isArray(quote.items) ? quote.items : [];
  const subtotal = items.reduce((a, it) => a + (Number(it.rate) || 0) * (Number(it.qty) || 0), 0);
  const discountPct = Number(quote.discountPct) || 0;
  const taxPct = Number(quote.taxPct) || 0;
  const discountAmt = (subtotal * discountPct) / 100;
  const taxable = subtotal - discountAmt;
  const taxAmt = (taxable * taxPct) / 100;
  const total = taxable + taxAmt;

  const taglineParts = [
    store.address ? escapeHTML(store.address) : "",
    store.phone ? `Ph: ${escapeHTML(store.phone)}` : "",
    store.taxNo ? `Tax No: ${escapeHTML(store.taxNo)}` : ""
  ].filter(Boolean).join("&nbsp;&middot;&nbsp;");

  const itemRows = items
    .map((it, i) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.rate) || 0;
      const amount = rate * qty;
      return `
        <tr>
          <td class="num">${i + 1}</td>
          <td class="item">${escapeHTML(it.name || "Item")}<div class="item-sub">${escapeHTML(it.note || "")}</div></td>
          <td class="hsn">${escapeHTML(it.hsn || "—")}</td>
          <td class="qty">${qty}${it.unit ? ` <span class="unit">${escapeHTML(it.unit)}</span>` : ""}</td>
          <td class="rate">${fmtMoney(rate)}</td>
          <td class="amnt">${fmtMoney(amount)}</td>
        </tr>`;
    })
    .join("");

  const dateLine = quote.date ? escapeHTML(fmtDate(quote.date)) : escapeHTML(fmtDate(new Date()));
  const validLine = quote.validUntil ? `Valid until <strong>${escapeHTML(fmtDate(quote.validUntil))}</strong>` : "";
  const customerName = quote.customerName || "Walk-in client";
  const customerSubs = [quote.customerPhone, quote.customerAddress]
    .filter(Boolean)
    .map((s) => escapeHTML(s));

  const bankLines = storeBankText(store);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Quotation ${escapeHTML(quote.number || "")}</title>
<style>
  @page { size: A4; margin: 11mm 14mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px; color: #0f172a; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .accent { height: 6px; border-radius: 3px; background: linear-gradient(90deg, #4f46e5, #7c3aed, #06b6d4); margin-bottom: 18px; }
  .muted { color: #64748b; }

  table.head { width: 100%; table-layout: fixed; border-collapse: collapse; }
  table.head td { vertical-align: middle; }
  td.brand { width: 62%; }
  .brand-row { display: flex; align-items: center; gap: 12px; }
  .brand-row img.logo { max-height: 64px; max-width: 80px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 4px; background: #fff; }
  .brand-name { font-size: 26px; font-weight: 800; letter-spacing: 0.2px; color: #0f172a; }
  .tagline { font-size: 12px; color: #64748b; line-height: 1.6; margin-top: 3px; }
  td.meta { text-align: right; }
  .doctype { font-size: 13px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: #4f46e5; margin-bottom: 6px; }
  .inv-no { display: inline-block; font-size: 19px; font-weight: 800; letter-spacing: 0.5px; color: #0f172a; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 8px; padding: 5px 14px; margin-bottom: 6px; }
  .meta-line { font-size: 12px; color: #475569; }
  .meta-line strong { color: #0f172a; font-weight: 600; }

  .billto { margin-top: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 16px; page-break-inside: avoid; }
  .billto .label { font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #4f46e5; margin-bottom: 3px; }
  .billto .cname { font-size: 15px; font-weight: 700; }
  .billto .sub { font-size: 12px; color: #64748b; line-height: 1.5; }

  table.items { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; margin-top: 12px; }
  table.items thead {
    display: table-header-group;
  }

  /* Repeats the column headings on every page of a long invoice. */
  table.items tbody tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  table.items th { background: #4f46e5; color: #fff; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; text-align: right; padding: 7px 8px; border-bottom: 2px solid #3730a3; }
  table.items th:first-child { border-radius: 8px 0 0 0; }
  table.items th:last-child { border-radius: 0 8px 0 0; }
  table.items td { padding: 6px 8px; border-bottom: 1px solid #eef2f7; font-size: 12px; text-align: right; page-break-inside: avoid; }
  table.items tbody tr:nth-child(even) { background: #f8fafc; }
  table.items tbody tr:last-child td { border-bottom: 1px solid #4f46e5; }
  table.items th.num, table.items td.num { text-align: center; width: 24px; color: #94a3b8; }
  table.items th.item, table.items td.item { text-align: left; font-weight: 650; word-wrap: break-word; }
  table.items td.item .item-sub { font-size: 10px; color: #94a3b8; font-weight: 400; }
  table.items th.hsn, table.items td.hsn { text-align: center; width: 58px; color: #475569; font-size: 11px; }
  table.items th.qty, table.items td.qty { width: 76px; }
  table.items th.rate, table.items td.rate { width: 92px; }
  table.items th.amnt, table.items td.amnt { width: 100px; }

  .totals-box { margin-top: 10px; display: flex; justify-content: flex-end; }
  table.totals { border-collapse: separate; border-spacing: 0; width: 44%; font-size: 11.5px; }
  table.totals td { padding: 4px 10px; }
  table.totals td:last-child { text-align: right; font-weight: 600; }
  table.totals tr.grand td { background: #4f46e5; color: #fff; font-size: 13px; font-weight: 800; padding-top: 6px; padding-bottom: 6px; }
  table.totals tr.grand td:first-child { border-radius: 8px 0 0 8px; }
  table.totals tr.grand td:last-child { border-radius: 0 8px 8px 0; font-size: 14.5px; }
  table.totals tr.disc td:last-child { color: #e11d48; font-weight: 700; }
  table.totals tr.tax td:last-child { color: #4f46e5; font-weight: 700; }

  .terms { margin-top: 18px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 10px 14px; font-size: 11.5px; line-height: 1.7; color: #78350f; page-break-inside: avoid; }
  .terms .label { font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #b45309; margin-bottom: 3px; }

  .foot { margin-top: 18px; border-top: 1px solid #e2e8f0; padding-top: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; page-break-inside: avoid; }
  .foot .label { font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #4f46e5; margin-bottom: 4px; }
  .bank-line { font-size: 12px; line-height: 1.7; color: #334155; }
  .qr { text-align: center; }
  .qr img { width: 80px; height: 80px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 3px; background: #fff; }
  .scan-label { font-size: 10px; color: #64748b; margin-top: 3px; letter-spacing: 0.4px; }

  .sign-row { margin-top: 34px; display: flex; justify-content: space-between; page-break-inside: avoid; }
  .sign-box { width: 220px; text-align: center; font-size: 12px; color: #64748b; }
  .sign-box .line { border-top: 1.5px solid #0f172a; padding-top: 5px; margin-bottom: 3px; }

  .footer-note { margin-top: 24px; text-align: center; font-size: 11px; color: #64748b; line-height: 1.7; border-top: 1px dashed #e2e8f0; padding-top: 10px; page-break-inside: avoid; }
  .footer-note .thanks { font-size: 15px; font-weight: 700; color: #0f172a; margin-bottom: 2px; }
</style>
</head>
<body>
<div class="page">
  <div class="accent"></div>

  <table class="head">
    <tr>
      <td class="brand">
        <div class="brand-row">
          ${store.logo ? `<img class="logo" src="${store.logo}" alt="logo" />` : ""}
          <div>
            <div class="brand-name">${escapeHTML(store.name)}</div>
            ${taglineParts ? `<div class="tagline">${taglineParts}</div>` : ""}
          </div>
        </div>
      </td>
      <td class="meta">
        <div class="doctype">Quotation</div>
        <div><span class="inv-no">${escapeHTML(quote.number || "—")}</span></div>
        <div class="meta-line">
          <strong>${dateLine}</strong>
          ${validLine ? `&nbsp;&middot;&nbsp;${validLine}` : ""}
        </div>
      </td>
    </tr>
  </table>

  <div class="billto">
    <div class="label">Prepared For</div>
    <div class="cname">${escapeHTML(customerName)}</div>
    ${customerSubs.length ? `<div class="sub">${customerSubs.map((s) => s).join("<br>")}</div>` : ""}
  </div>

  <table class="items">
    <thead>
      <tr>
        <th class="num">#</th>
        <th class="item">Item</th>
        <th class="hsn">HSN</th>
        <th class="qty">Qty</th>
        <th class="rate">Rate</th>
        <th class="amnt">Amount</th>
      </tr>
    </thead>
    <tbody>${itemRows || `<tr><td class="item muted" colspan="6">No items yet.</td></tr>`}</tbody>
  </table>

  <div class="totals-box">
    <table class="totals">
      <tr><td>Subtotal</td><td>${fmtMoney(subtotal)}</td></tr>
      ${discountAmt > 0 ? `<tr class="disc"><td>Discount (${discountPct}%)</td><td>− ${fmtMoney(discountAmt)}</td></tr>` : ""}
      ${taxAmt > 0 ? `<tr class="tax"><td>GST (${taxPct}%)</td><td>+ ${fmtMoney(taxAmt)}</td></tr>` : ""}
      <tr class="grand"><td>Quotation Total</td><td>${fmtMoney(total)}</td></tr>
    </table>
  </div>

  ${quote.notes ? `
  <div class="terms">
    <div class="label">Terms &amp; Notes</div>
    ${escapeHTML(quote.notes)}
  </div>
  ` : ""}

  ${store.qrCode || bankLines.length ? `
  <div class="foot">
    ${bankLines.length ? `
    <div>
      <div class="label">Payment / Bank Details</div>
      ${bankLines.map((l) => `<div class="bank-line">${l}</div>`).join("")}
    </div>
    ` : ""}
    ${store.qrCode ? `
    <div class="qr">
      <img src="${store.qrCode}" alt="payment QR" />
      <div class="scan-label">SCAN TO PAY</div>
    </div>
    ` : ""}
  </div>
  ` : ""}

  <div class="sign-row">
    <div class="sign-box">
      <div class="line">Customer signature</div>
    </div>
    <div class="sign-box">
      <div class="line">For ${escapeHTML(store.name || "the store")}</div>
      Authorized signatory
    </div>
  </div>

  <div class="footer-note">
    <div class="thanks">${escapeHTML(store.footerText || "Thank you for your business!")}</div>
    ${validLine ? `<div>${escapeHTML(validLine.replace(/<[^>]*>/g, ""))} · Prices are subject to change.</div>` : ""}
    <div>Printed ${fmtDateTime(new Date())}</div>
  </div>
</div>
</body>
</html>`;
}

export function buildStockReport58HTML(store = {}, rows = [], meta = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const info = {
    name: store.name || "Royal Spicy Masala",
    address: store.address || "",
    phone: store.phone || "",
    ...store
  };
  const filterLabel = String(meta.filterLabel || "All stock").trim() || "All stock";
  const search = String(meta.search || "").trim();
  const rule = `<div class="rule"></div>`;

  const statusFor = (row) => {
    const stock = Number(row.stock) || 0;
    const reorder = Number(row.reorder_level) || 0;
    if (stock <= 0) return "OUT OF STOCK";
    if (reorder > 0 && stock <= reorder) return "LOW";
    return "IN STOCK";
  };

  const totals = list.reduce(
    (acc, row) => {
      const stock = Number(row.stock) || 0;
      const reorder = Number(row.reorder_level) || 0;
      acc.units += stock;
      if (stock <= 0) acc.zero += 1;
      else if (reorder > 0 && stock <= reorder) acc.low += 1;
      return acc;
    },
    { units: 0, zero: 0, low: 0 }
  );

  const itemRows = list
    .map(
      (row, index) => `
      <div class="item">
        <div class="name">${index + 1}. ${escapeHTML(row.name || "Unnamed product")}</div>
        <div class="line">
          <span>${escapeHTML(fmtQty(row.stock))} ${escapeHTML(row.unit || "")}</span>
          <span class="status">${statusFor(row)}</span>
        </div>
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Stock Report — ${escapeHTML(filterLabel)}</title>
<style>
  @page { size: 58mm auto; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html { width: 58mm; margin: 0; padding: 0; background: #fff; }
  body {
    width: 48mm;
    margin: 0 auto;
    padding: calc(8mm + 20px) 0 calc(14mm + 20px);
    background: #fff;
    font-family: "Courier New", "Consolas", Courier, monospace;
    font-size: 10px;
    line-height: 1.4;
    font-weight: 700;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .c { text-align: center; }
  .shop { font-size: 14px; font-weight: 900; line-height: 1.2; text-transform: uppercase; word-break: break-word; }
  .meta { font-size: 9px; font-weight: 600; line-height: 1.45; word-break: break-word; }
  .doc { font-size: 11px; font-weight: 900; letter-spacing: 2px; }
  .rule { border-top: 1px dashed #000; margin: 1.6mm 0; }
  .kv { display: flex; justify-content: space-between; gap: 1mm; font-size: 9.5px; font-weight: 700; }
  .kv span:first-child { flex: 0 0 auto; }
  .kv span:last-child { text-align: right; word-break: break-word; }
  .total {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 900;
    border-top: 1px solid #000;
    border-bottom: 1px solid #000;
    padding: 1.2mm 0;
    margin: 1mm 0;
    white-space: nowrap;
  }
  .item { margin-bottom: 1.4mm; page-break-inside: avoid; break-inside: avoid; }
  .name { font-size: 9.5px; font-weight: 900; word-break: break-word; }
  .line { display: flex; justify-content: space-between; gap: 1mm; font-size: 9px; font-weight: 700; }
  .status { flex: 0 0 auto; font-size: 8.5px; font-weight: 900; letter-spacing: 0.3px; }
  .foot { font-size: 9px; font-weight: 600; line-height: 1.5; word-break: break-word; }
</style>
</head>
<body>
  <div class="c shop">${escapeHTML(info.name || "Store")}</div>
  ${info.address ? `<div class="c meta">${escapeHTML(info.address)}</div>` : ""}
  ${info.phone ? `<div class="c meta">Ph: ${escapeHTML(info.phone)}</div>` : ""}
  ${info.taxNo ? `<div class="c meta">GSTIN: ${escapeHTML(info.taxNo)}</div>` : ""}

  ${rule}
  <div class="c doc">STOCK REPORT</div>
  ${rule}

  <div class="kv"><span>Filter</span><span>${escapeHTML(filterLabel)}</span></div>
  ${search ? `<div class="kv"><span>Search</span><span>${escapeHTML(search)}</span></div>` : ""}
  <div class="kv"><span>Products</span><span>${list.length}</span></div>
  <div class="kv"><span>Out of stock</span><span>${totals.zero}</span></div>
  <div class="kv"><span>Low stock</span><span>${totals.low}</span></div>
  <div class="total"><span>TOTAL UNITS</span><span>${escapeHTML(fmtQty(totals.units))}</span></div>

  ${rule}
  ${itemRows || '<div class="foot">No products matched this filter.</div>'}
  ${rule}
  <div class="c foot">Printed ${fmtDateTime(new Date())}</div>
  <div class="c foot">End of report</div>
</body>
</html>`;
}
