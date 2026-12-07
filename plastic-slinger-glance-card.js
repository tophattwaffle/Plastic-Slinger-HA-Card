// plastic-slinger-glance-card v1.3.0 — Home Assistant Lovelace cards for Plastic Slinger:
// 1. `custom:plastic-slinger-glance-card`: compact 2xX 16:9 active-print camera glance grid
//    with native popup printer control modal (Pause, Resume, Cancel, Chamber Light,
//    Auto-Unload, and 2D bed-map Skip Part) plus slim To-Make order strip & modal banner.
// 2. `custom:plastic-slinger-notifications-card`: visual farm alerts with snapshots/thumbnails,
//    severity filtering, detail modal, click-to-dismiss, and zero-height auto-collapse.
// 3. `custom:plastic-slinger-to-make-card`: compact To-Make order list sorted by ship-by
//    urgency with live active print chips, quick filters, detail modal, and auto-collapse.
//
// Reads `sensor.plastic_slinger_active_prints`, `sensor.plastic_slinger_notifications`, and
// `sensor.plastic_slinger_to_make` from the Plastic Slinger Home Assistant integration
// (`plastic_slinger`) and fetches camera snapshots and notification images through the
// integration's authenticated `/api/plastic_slinger/snapshot/<id>` and
// `/api/plastic_slinger/notification_image/<id>` endpoints via `hass.fetchWithAuth`, so it
// works natively in browsers and the Home Assistant Mobile Companion App over LAN, Nabu
// Casa, or reverse proxies without iframes or Ingress session cookies.

const CARD_VERSION = "1.3.0";

console.info(
  `%c PLASTIC-SLINGER-GLANCE-CARD %c v${CARD_VERSION} `,
  "background:#8b4ce8;color:#fff;font-weight:700;padding:2px 6px;border-radius:4px 0 0 4px;",
  "background:#202024;color:#f4f4f6;font-weight:700;padding:2px 6px;border-radius:0 4px 4px 0;"
);

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const DEFAULT_COLORS = {
  printing: "#8b4ce8",
  complete: "#1ca87a",
  paused: "#f37920",
  busy: "#f37920",
  failed: "#e3342a",
};

const NEXT_UNLOAD_MODE = {
  off: "once",
  once: "always",
  always: "off",
};

const formatDue = (shipByTs) => {
  const ts = Number(shipByTs);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const diffSec = ts - nowSec;
  const hours = diffSec / 3600;
  const hue = Math.round(Math.max(0, Math.min(1, (hours - 12) / (72 - 12))) * 120);
  const overdue = diffSec < 0;
  if (overdue) {
    const lateHours = -hours;
    const short = lateHours < 48 ? `-${Math.max(1, Math.ceil(lateHours))}h` : `-${Math.floor(lateHours / 24)}d`;
    const full =
      lateHours < 48
        ? `Overdue ${Math.max(1, Math.ceil(lateHours))}h`
        : `Overdue ${Math.floor(lateHours / 24)}d`;
    return { hue, overdue: true, short, full };
  }
  const short = hours < 48 ? `${Math.max(1, Math.floor(hours))}h` : `${Math.floor(hours / 24)}d`;
  const full =
    hours < 48 ? `Due in ${Math.max(1, Math.floor(hours))}h` : `Due in ${Math.floor(hours / 24)}d`;
  return { hue, overdue: false, short, full };
};

const formatShipByDate = (shipByTs) => {
  const ts = Number(shipByTs);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  try {
    return new Date(ts * 1000).toLocaleString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const upgradeListingImageUrl = (url) => {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (/^https?:\/\/i\.etsystatic\.com\//i.test(trimmed)) {
    return trimmed
      .replace(/\/il_\d+x(?:\d+|N)\./i, "/il_fullxfull.")
      .replace(/\/c\/\d+\/\d+\/\d+\/\d+\/il\//i, "/r/il/");
  }
  return trimmed;
};

const renderColorSwatchStyle = (resolvedColors) => {
  if (!Array.isArray(resolvedColors) || !resolvedColors.length) return "";
  const hexes = [];
  for (const g of resolvedColors) {
    if (Array.isArray(g?.hex)) {
      for (const h of g.hex) {
        if (typeof h === "string" && /^#[0-9a-fA-F]{6}$/.test(h.trim())) {
          hexes.push(h.trim());
        }
      }
    }
  }
  if (!hexes.length) return "";
  if (hexes.length === 1) return `background: ${hexes[0]};`;
  return `background: linear-gradient(135deg, ${hexes.slice(0, 4).join(", ")});`;
};

const sanitizeBlobHtml = (html) => {
  if (!html || typeof html !== "string") return "";
  const out = [];
  const re = /<i\s+class="blob"\s+style="([^"]*)"\s*>\s*<\/i>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push(`<i class="blob" style="${esc(m[1])}"></i>`);
  }
  return out.join("");
};

const partitionVariationPills = (variations) => {
  const colored = [];
  const plain = [];
  if (!Array.isArray(variations)) return { colored, plain };
  for (const v of variations) {
    if (!v) continue;
    const prop = String(v.property || "").trim();
    const val = String(v.value || "").trim();
    if (!val) continue;
    const cls = String(v.css_class || "").trim();
    const isColored = /\bcolored\b/.test(cls) || /\brandom\b/.test(cls) || Boolean(v.is_random);
    if (isColored) {
      const label = prop.toLowerCase() === "color" || !prop ? val : `${prop}: ${val}`;
      colored.push({
        label,
        title: prop ? `${prop}: ${val}` : val,
        cssClass: cls || "colored",
        cssStyle: String(v.css_style || ""),
        innerHtml: sanitizeBlobHtml(v.inner_html),
      });
    } else {
      const needsProp =
        prop &&
        (val.length <= 3 || /^(yes|no)$/i.test(val) || /^\d+$/.test(val));
      plain.push(needsProp ? `${prop}: ${val}` : val);
    }
  }
  return { colored, plain };
};

const renderVariationPillsHtml = (variations) => {
  const { colored, plain } = partitionVariationPills(variations);
  const pills = colored.map(
    (c) =>
      `<span class="var ${esc(c.cssClass)}" style="${esc(c.cssStyle)}" title="${esc(c.title)}">${c.innerHtml}${esc(c.label)}</span>`
  );
  for (const text of plain) {
    pills.push(`<span class="var">${esc(text)}</span>`);
  }
  return pills.join("");
};

const renderPersonalizationsHtml = (personalizations, compact = false) => {
  if (!Array.isArray(personalizations) || !personalizations.length) return "";
  return personalizations
    .map((p) => {
      const text = String(p?.text ?? "").trim();
      if (!text) return "";
      const cls = String(p.css_class || "").trim();
      const style = String(p.css_style || "");
      const inner = sanitizeBlobHtml(p.inner_html);
      return `<div class="note ${esc(cls)} ${compact ? "is-compact" : ""}" style="${esc(style)}" title="${esc(text)}">${inner}<span class="note-text">${esc(text)}</span></div>`;
    })
    .filter(Boolean)
    .join("");
};

const renderModalOrderBannerHtml = (tm) => {
  if (!tm || typeof tm !== "object") return "";
  const due = formatDue(tm.ship_by_ts);
  const shipDate = formatShipByDate(tm.ship_by_ts);
  const varsHtml = renderVariationPillsHtml(tm.variations);
  const notesHtml = renderPersonalizationsHtml(tm.personalizations, false);
  const swatchStyle = renderColorSwatchStyle(tm.resolved_colors);
  const partBadge =
    tm.part_name && (tm.is_multi_part || tm.part_name)
      ? `<span class="order-banner-chip">${esc(tm.part_name)}</span>`
      : "";
  const multBadge =
    Number(tm.units_per_print || 1) > 1
      ? `<span class="order-banner-chip mono">×${Number(tm.units_per_print)}</span>`
      : "";
  const dueBadge = due
    ? `<span class="due-pill ${due.overdue ? "is-overdue" : ""}" style="--due-hue: ${due.hue}" title="${esc(due.full)}${shipDate ? ` · ${esc(shipDate)}` : ""}">${esc(due.short)}</span>`
    : "";
  const metaBits = [tm.buyer_name, tm.shop_name].filter(Boolean).map((x) => esc(x)).join(" · ");

  return `
    <div class="modal-order-banner">
      <div class="order-banner-top">
        ${
          tm.image_url
            ? `<img class="order-banner-thumb" src="${esc(tm.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
            : `<div class="order-banner-thumb noimg"><span class="order-dot-lg" style="${esc(swatchStyle || "background: var(--ps-teal);")}"></span></div>`
        }
        <div class="order-banner-main">
          <div class="order-banner-title-row">
            <span class="order-dot" style="${esc(swatchStyle || "background: var(--ps-teal);")}"></span>
            <span class="order-banner-title" title="${esc(tm.title || tm.short_title || "")}">${esc(tm.short_title || tm.title || "To-Make Order")}</span>
            ${partBadge}
            ${multBadge}
            ${dueBadge}
          </div>
          ${metaBits ? `<div class="order-banner-meta">${metaBits}</div>` : ""}
          ${varsHtml ? `<div class="order-vars">${varsHtml}</div>` : ""}
        </div>
      </div>
      ${notesHtml ? `<div class="order-notes">${notesHtml}</div>` : ""}
    </div>`;
};

const ORDER_COLOR_STYLES = `
  .var, .note {
    --primary-text-color: var(--ps-text, #f4f4f6);
    --divider-color: var(--ps-border, #34343b);
    --esm-color-base: var(--ps-surface, #202024);
  }
  .order-vars {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .var {
    position: relative;
    display: inline-block;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.4;
    padding: 1px 7px;
    max-width: 100%;
    overflow-wrap: anywhere;
    border-radius: 999px;
    border: 1px solid var(--ps-border, #34343b);
    background: var(--ps-bg, #18181b);
    color: var(--ps-text, #f4f4f6);
  }
  .var.colored {
    color: var(--primary-text-color);
    font-weight: 600;
  }
  .order-notes {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .note {
    position: relative;
    display: block;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.35;
    padding: 5px 9px;
    border-radius: 7px;
    border: 1px solid var(--ps-border, #34343b);
    background: var(--ps-bg, #18181b);
    color: var(--ps-text, #f4f4f6);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .note.is-compact {
    padding: 3px 7px;
    font-size: 11px;
  }
  .note.is-compact .note-text {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .multi {
    position: relative;
    isolation: isolate;
  }
  .multi::before {
    content: "";
    position: absolute;
    inset: -1px;
    z-index: -1;
    pointer-events: none;
    border-radius: inherit;
    border: 1px solid transparent;
    background: var(--multi);
    -webkit-mask-image: var(--multi-mask);
    mask-image: var(--multi-mask);
  }
  .random {
    position: relative;
    overflow: hidden;
    isolation: isolate;
    animation: ps-random-drift 48s linear infinite var(--phase, 0ms);
  }
  .confetti::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -100%;
    height: 200%;
    z-index: -1;
    pointer-events: none;
    background: var(--confetti);
    background-size: 100% 50%;
    animation: ps-confetti-fall 4s linear infinite var(--phase, 0ms);
  }
  .blob {
    position: absolute;
    z-index: -1;
    pointer-events: none;
    width: 70%;
    height: 300%;
    translate: -50% -50%;
    border-radius: 50%;
    background: radial-gradient(closest-side, var(--c) 25%, transparent);
    animation: var(--k) var(--d) ease-in-out infinite alternate var(--phase, 0ms);
  }
  .random.still, .random.still::before, .random.still .blob {
    animation: none;
  }
  .metal {
    position: relative;
    isolation: isolate;
  }
  .metal::after {
    content: "";
    position: absolute;
    inset: -1px;
    z-index: -1;
    pointer-events: none;
    border-radius: inherit;
    background:
      linear-gradient(105deg, transparent 43%, rgba(255, 255, 255, calc(var(--shine, 0.6) * 0.95)) 50%, transparent 57%) 100% 0 / 300% 100% no-repeat,
      linear-gradient(180deg, rgba(255, 255, 255, calc(var(--shine, 0.6) * 0.5)), rgba(255, 255, 255, 0) 42%,
        rgba(0, 0, 0, calc(var(--shine, 0.6) * 0.22)) 58%, rgba(255, 255, 255, calc(var(--shine, 0.6) * 0.18)));
    -webkit-mask-image: var(--metal-mask);
    mask-image: var(--metal-mask);
    animation: ps-metal-glint 6s ease-in-out infinite var(--phase, 0ms);
  }
  .metal.still::after {
    animation: none;
  }
  @keyframes ps-confetti-fall { to { transform: translateY(50%); } }
  @keyframes ps-random-drift { to { background-position: 480px 0, 480px 0; } }
  @keyframes ps-metal-glint { 0% { background-position: 100% 0, 0 0; } 33%, 100% { background-position: 0% 0, 0 0; } }
  @keyframes lava-1 { from { transform: translate(-40%, -15%) scale(0.9); } to { transform: translate(45%, 20%) scale(1.25); } }
  @keyframes lava-2 { from { transform: translate(35%, 20%) scale(1.2); } to { transform: translate(-45%, -20%) scale(0.85); } }
  @keyframes lava-3 { from { transform: translate(-20%, 25%) scale(1); } to { transform: translate(30%, -25%) scale(1.3); } }
  @keyframes lava-4 { from { transform: translate(25%, -25%) scale(1.15); } to { transform: translate(-35%, 15%) scale(0.9); } }
  @media (prefers-reduced-motion: reduce) {
    .random, .confetti::before, .blob, .metal::after { animation: none !important; }
  }
  .due-pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 5px;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.35;
    white-space: nowrap;
    flex: none;
    color: var(--ps-text, #f4f4f6);
    background: hsl(var(--due-hue, 120) 75% 48% / 0.26);
    border: 1px solid hsl(var(--due-hue, 120) 75% 46% / 0.72);
  }
  .due-pill.is-none {
    background: var(--ps-bg, #18181b);
    border-color: var(--ps-border, #34343b);
    color: var(--ps-muted, #9ca3af);
  }
  .order-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
    border: 1px solid rgba(255, 255, 255, 0.25);
  }
  .order-dot-lg {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.25);
  }
`;

const MODAL_STYLES = `
  :host {
    all: initial;
    font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 99999;
    background: rgba(9, 9, 12, 0.84);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px;
    box-sizing: border-box;
    font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #f4f4f6;
  }
  .modal-card {
    --ps-teal: #14967f;
    --ps-teal-bright: #2dd4bf;
    --ps-bg: #18181b;
    --ps-surface: #202024;
    --ps-elevated: #28282d;
    --ps-border: #34343b;
    --ps-text: #f4f4f6;
    --ps-muted: #9ca3af;
    width: 100%;
    max-width: 580px;
    max-height: calc(100vh - 28px);
    overflow-y: auto;
    background: var(--ps-surface);
    border: 1.5px solid color-mix(in srgb, var(--tile-accent, #8b4ce8) 75%, var(--ps-border));
    border-radius: 14px;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.75);
    display: flex;
    flex-direction: column;
    color: var(--ps-text);
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    background: color-mix(in srgb, var(--tile-accent, #8b4ce8) 18%, var(--ps-elevated));
    border-bottom: 1px solid color-mix(in srgb, var(--tile-accent, #8b4ce8) 35%, var(--ps-border));
  }
  .modal-title-group {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex: none;
    background: var(--tile-accent, #8b4ce8);
    box-shadow: 0 0 6px var(--tile-accent, #8b4ce8);
  }
  .modal-name {
    font-size: 15px;
    font-weight: 800;
    color: var(--ps-text);
  }
  .modal-badge {
    font-size: 10.5px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: #d1d5db;
  }
  .status {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.04em;
    padding: 2px 7px;
    border-radius: 999px;
    color: #fff;
    background: color-mix(in srgb, var(--tile-accent, #8b4ce8) 82%, #000);
    border: 1px solid color-mix(in srgb, var(--tile-accent, #8b4ce8) 60%, #fff);
    line-height: 1.2;
  }
  .modal-head-btns {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--ps-border);
    background: var(--ps-bg);
    color: var(--ps-text);
    font-size: 15px;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
  }
  .icon-btn:hover {
    background: var(--ps-elevated);
  }
  .icon-btn.light-on {
    background: rgba(245, 158, 11, 0.22);
    border-color: #f59e0b;
    color: #fde68a;
    box-shadow: 0 0 10px rgba(245, 158, 11, 0.35);
  }
  .cam {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background-color: #121215;
    background-image:
      linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
    background-size: 16px 16px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .cam-placeholder {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.28);
    pointer-events: none;
  }
  .cam-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .cam-img.loaded {
    opacity: 1;
  }
  .temp-overlay {
    position: absolute;
    top: 8px;
    left: 8px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    z-index: 2;
    pointer-events: none;
  }
  .temp-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 7px;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    background: rgba(15, 15, 18, 0.84);
    border: 1px solid rgba(255, 255, 255, 0.16);
    color: var(--ps-text);
    backdrop-filter: blur(4px);
  }
  .temp-pill.heating {
    border-color: rgba(249, 115, 22, 0.65);
  }
  .temp-label {
    color: var(--ps-muted);
    font-weight: 600;
  }
  .layer-pill {
    position: absolute;
    top: 8px;
    right: 8px;
    padding: 3px 8px;
    border-radius: 7px;
    font-size: 11px;
    font-weight: 700;
    background: rgba(15, 15, 18, 0.84);
    border: 1px solid rgba(255, 255, 255, 0.16);
    color: #e5e7eb;
    z-index: 2;
  }
  .modal-progress {
    position: relative;
    min-height: 32px;
    background: var(--ps-bg);
    border-top: 1px solid var(--ps-border);
    border-bottom: 1px solid var(--ps-border);
    overflow: hidden;
    display: flex;
    align-items: center;
  }
  .fill {
    position: absolute;
    inset: 0 auto 0 0;
    width: var(--progress, 0%);
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--tile-accent, #8b4ce8) 42%, transparent),
      color-mix(in srgb, var(--tile-accent, #8b4ce8) 68%, transparent)
    );
    border-right: 1.5px solid var(--tile-accent, #8b4ce8);
    transition: width 0.3s ease;
  }
  .modal-progress-text {
    position: relative;
    z-index: 1;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 12px;
    font-size: 12px;
  }
  .modal-file {
    font-weight: 600;
    color: var(--ps-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }
  .modal-eta {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #e5e7eb;
    flex: none;
  }
  .modal-deck {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: var(--ps-surface);
  }
  .action-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px;
  }
  .pill-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--ps-border);
    background: var(--ps-elevated);
    color: var(--ps-text);
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
  }
  .pill-btn:hover:not(:disabled) {
    background: #323238;
  }
  .pill-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .pill-btn.warn {
    background: color-mix(in srgb, var(--glance-paused, #f37920) 16%, transparent);
    border-color: color-mix(in srgb, var(--glance-paused, #f37920) 55%, transparent);
    color: color-mix(in srgb, var(--glance-paused, #f37920) 45%, #fff);
  }
  .pill-btn.ok {
    background: color-mix(in srgb, var(--glance-complete, #1ca87a) 18%, transparent);
    border-color: color-mix(in srgb, var(--glance-complete, #1ca87a) 60%, transparent);
    color: color-mix(in srgb, var(--glance-complete, #1ca87a) 45%, #fff);
  }
  .pill-btn.danger {
    background: color-mix(in srgb, var(--glance-failed, #e3342a) 16%, transparent);
    border-color: color-mix(in srgb, var(--glance-failed, #e3342a) 55%, transparent);
    color: color-mix(in srgb, var(--glance-failed, #e3342a) 45%, #fff);
  }
  .pill-btn.active-once {
    background: rgba(20, 150, 127, 0.22);
    border-color: var(--ps-teal-bright);
    color: var(--ps-teal-bright);
  }
  .pill-btn.active-always {
    background: color-mix(in srgb, var(--glance-printing, #8b4ce8) 22%, transparent);
    border-color: var(--glance-printing, #8b4ce8);
    color: color-mix(in srgb, var(--glance-printing, #8b4ce8) 40%, #fff);
  }
  .confirm-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding: 9px 11px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--glance-failed, #e3342a) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--glance-failed, #e3342a) 45%, transparent);
    font-size: 12.5px;
  }
  .confirm-bar.warn {
    background: color-mix(in srgb, var(--glance-paused, #f37920) 12%, transparent);
    border-color: color-mix(in srgb, var(--glance-paused, #f37920) 45%, transparent);
  }
  .confirm-btns {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .notice-bar {
    padding: 7px 10px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
  }
  .notice-bar.ok {
    background: color-mix(in srgb, var(--glance-complete, #1ca87a) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--glance-complete, #1ca87a) 50%, transparent);
    color: color-mix(in srgb, var(--glance-complete, #1ca87a) 45%, #fff);
  }
  .notice-bar.err {
    background: color-mix(in srgb, var(--glance-failed, #e3342a) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--glance-failed, #e3342a) 50%, transparent);
    color: color-mix(in srgb, var(--glance-failed, #e3342a) 45%, #fff);
  }
  .skip-drawer {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    border-radius: 10px;
    background: var(--ps-bg);
    border: 1px solid var(--ps-border);
  }
  .skip-grid {
    display: grid;
    grid-template-columns: 180px 1fr;
    gap: 10px;
    align-items: stretch;
  }
  @media (max-width: 480px) {
    .skip-grid {
      grid-template-columns: 1fr;
    }
  }
  .skip-map {
    width: 100%;
    aspect-ratio: 1 / 1;
    background: #121215;
    border: 1px solid var(--ps-border);
    border-radius: 8px;
  }
  .skip-bed {
    fill: #18181c;
    stroke: #34343b;
    stroke-width: 1.5;
  }
  .skip-part {
    fill: rgba(45, 212, 191, 0.25);
    stroke: #2dd4bf;
    stroke-width: 1.5;
    cursor: pointer;
    transition: fill 0.12s ease;
  }
  .skip-part.is-current {
    fill: color-mix(in srgb, var(--glance-printing, #8b4ce8) 38%, transparent);
    stroke: var(--glance-printing, #8b4ce8);
  }
  .skip-part.is-selected {
    fill: color-mix(in srgb, var(--glance-failed, #e3342a) 45%, transparent);
    stroke: var(--glance-failed, #e3342a);
  }
  .skip-part.is-excluded {
    fill: rgba(107, 114, 128, 0.18);
    stroke: #4b5563;
    cursor: default;
  }
  .skip-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 180px;
    overflow-y: auto;
  }
  .skip-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 9px;
    border-radius: 7px;
    border: 1px solid var(--ps-border);
    background: var(--ps-surface);
    color: var(--ps-text);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  .skip-item.is-selected {
    border-color: var(--glance-failed, #e3342a);
    background: color-mix(in srgb, var(--glance-failed, #e3342a) 16%, transparent);
  }
  .skip-item.is-excluded {
    opacity: 0.48;
    text-decoration: line-through;
    cursor: default;
  }
  .skip-tag {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    color: #d1d5db;
    flex: none;
  }
  .skip-tag.now {
    background: rgba(45, 212, 191, 0.2);
    color: #2dd4bf;
  }
  .modal-order-banner {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    background: color-mix(in srgb, var(--ps-teal, #14967f) 8%, var(--ps-bg));
    border-top: 1px solid var(--ps-border);
    border-bottom: 1px solid var(--ps-border);
  }
  .order-banner-top {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
  }
  .order-banner-thumb {
    width: 44px;
    height: 44px;
    border-radius: 7px;
    object-fit: cover;
    background: var(--ps-surface);
    border: 1px solid var(--ps-border);
    flex: none;
  }
  .order-banner-thumb.noimg {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .order-banner-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .order-banner-title-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .order-banner-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--ps-text);
    line-height: 1.25;
  }
  .order-banner-chip {
    font-size: 10.5px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: #e5e7eb;
  }
  .order-banner-chip.mono {
    font-variant-numeric: tabular-nums;
  }
  .order-banner-meta {
    font-size: 11.5px;
    color: var(--ps-muted);
  }
  ${ORDER_COLOR_STYLES}
`;

class PlasticSlingerPrinterModalController {
  constructor(options) {
    this._options = options;
    this._printerId = null;
    this._confirm = null;
    this._skipOpen = false;
    this._skipSelected = new Set();
    this._busy = false;
    this._notice = null;
    this._optimistic = new Map();
    this._blobUrl = null;
    this._fetching = false;
    this._timer = null;
    this._portalHost = null;
    this._portalRoot = null;
    this._onVisChange = () => this._syncTimer();
    this._onKeyDown = (ev) => {
      if (ev.key === "Escape" && this._printerId != null) {
        this.close();
      }
    };
  }

  connect() {
    if (typeof document === "undefined") return;
    document.addEventListener("visibilitychange", this._onVisChange);
    document.addEventListener("keydown", this._onKeyDown);
  }

  disconnect() {
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this._onVisChange);
      document.removeEventListener("keydown", this._onKeyDown);
    }
    this._stopTimer();
    this._destroyPortal();
    this._revokeBlob();
  }

  isOpen() {
    return this._printerId != null;
  }

  getOptimistic(printerId) {
    return this._optimistic.get(Number(printerId)) || null;
  }

  clearOptimistic() {
    this._optimistic.clear();
  }

  syncState() {
    if (this._printerId == null) return;
    const p = this._findPrinter(this._printerId);
    if (!p) {
      this.close(false);
      return;
    }
    this.render();
  }

  open(printerId) {
    const id = Number(printerId);
    if (!Number.isFinite(id)) return;
    this._printerId = id;
    this._confirm = null;
    this._skipOpen = false;
    this._skipSelected = new Set();
    this._busy = false;
    this._notice = null;
    this._revokeBlob();
    this._syncTimer();
    this.render();
    this._fetchSnapshot(id);
  }

  close(shouldNotify = true) {
    this._printerId = null;
    this._confirm = null;
    this._skipOpen = false;
    this._skipSelected.clear();
    this._busy = false;
    this._notice = null;
    this._stopTimer();
    this._destroyPortal();
    this._revokeBlob();
    if (shouldNotify && typeof this._options.onRenderNeeded === "function") {
      this._options.onRenderNeeded();
    }
  }

  _revokeBlob() {
    if (this._blobUrl) {
      try {
        URL.revokeObjectURL(this._blobUrl);
      } catch {}
      this._blobUrl = null;
    }
  }

  _ensurePortal() {
    if (this._portalRoot && this._portalHost?.isConnected) {
      return this._portalRoot;
    }
    this._destroyPortal();
    const host = document.createElement("div");
    host.setAttribute("data-ps-glance-portal", "1");
    document.body.appendChild(host);
    this._portalHost = host;
    this._portalRoot = host.attachShadow({ mode: "open" });
    return this._portalRoot;
  }

  _destroyPortal() {
    if (this._portalHost) {
      try {
        this._portalHost.remove();
      } catch {}
    }
    this._portalHost = null;
    this._portalRoot = null;
  }

  _syncTimer() {
    this._stopTimer();
    if (this._printerId == null) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    this._timer = setInterval(() => {
      if (this._printerId != null) {
        const p = this._findPrinter(this._printerId);
        if (p && !p.is_powered_off) {
          this._fetchSnapshot(this._printerId);
        }
      }
    }, 2000);
  }

  _stopTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _findPrinter(printerId) {
    const id = Number(printerId);
    if (typeof this._options.getPrinter === "function") {
      return this._options.getPrinter(id);
    }
    const hass = this._options.getHass?.();
    const entity = this._options.getPrintersEntity?.() || "sensor.plastic_slinger_active_prints";
    const printers = hass?.states?.[entity]?.attributes?.printers;
    if (!Array.isArray(printers)) return null;
    const found = printers.find((p) => Number(p?.id) === id);
    if (!found) return null;
    const ov = this._optimistic.get(id);
    return ov ? { ...found, ...ov } : found;
  }

  _statusColors() {
    if (typeof this._options.getStatusColors === "function") {
      return this._options.getStatusColors();
    }
    const hass = this._options.getHass?.();
    const entity = this._options.getPrintersEntity?.() || "sensor.plastic_slinger_active_prints";
    const cc = hass?.states?.[entity]?.attributes?.status_colors || {};
    const paused = cc.paused || DEFAULT_COLORS.paused;
    return {
      printing: cc.printing || DEFAULT_COLORS.printing,
      complete: cc.complete || DEFAULT_COLORS.complete,
      paused,
      busy: cc.busy || paused,
      failed: cc.failed || DEFAULT_COLORS.failed,
    };
  }

  _cameraTransform(p) {
    const parts = [];
    const rot = Number(p.camera_rotation || 0);
    if (rot === 90 || rot === 180 || rot === 270) parts.push(`rotate(${rot}deg)`);
    if (p.camera_flip_h) parts.push("scaleX(-1)");
    if (p.camera_flip_v) parts.push("scaleY(-1)");
    return parts.length ? parts.join(" ") : "none";
  }

  _formatEta(remainingSeconds) {
    const sec = Number(remainingSeconds);
    if (!Number.isFinite(sec) || sec <= 0) return "";
    const eta = new Date(Date.now() + sec * 1000);
    return eta.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  async _fetchSnapshot(printerId) {
    const hass = this._options.getHass?.();
    if (this._fetching || !hass || this._printerId !== Number(printerId)) return;
    this._fetching = true;
    try {
      const resp = await hass.fetchWithAuth(
        `/api/plastic_slinger/snapshot/${printerId}?t=${Date.now()}`
      );
      if (!resp || !resp.ok || this._printerId !== Number(printerId)) return;
      const blob = await resp.blob();
      if (!blob || blob.size === 0 || this._printerId !== Number(printerId)) return;

      const newUrl = URL.createObjectURL(blob);
      const oldUrl = this._blobUrl;
      this._blobUrl = newUrl;
      if (oldUrl) {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {}
      }
      if (this._portalRoot) {
        for (const img of this._portalRoot.querySelectorAll(`img[data-printer-id="${printerId}"]`)) {
          img.src = newUrl;
          img.classList.add("loaded");
        }
      }
    } catch {
      // Keep previous frame on transient error
    } finally {
      this._fetching = false;
    }
  }

  async _callControlService(service, data, optimisticPatch = null, successNotice = null) {
    const hass = this._options.getHass?.();
    if (!hass || this._busy) return;
    const id = Number(data.printer_id);
    this._busy = true;
    this._confirm = null;
    this._notice = null;
    if (optimisticPatch) {
      const prev = this._optimistic.get(id) || {};
      this._optimistic.set(id, { ...prev, ...optimisticPatch });
    }
    this.render();
    if (typeof this._options.onRenderNeeded === "function") {
      this._options.onRenderNeeded();
    }
    try {
      await hass.callService("plastic_slinger", service, data);
      if (successNotice) {
        this._notice = { kind: "ok", text: successNotice };
      }
    } catch (err) {
      this._optimistic.delete(id);
      this._notice = {
        kind: "err",
        text: err?.message || `Command ${service} failed.`,
      };
    } finally {
      this._busy = false;
      this.render();
      if (typeof this._options.onRenderNeeded === "function") {
        this._options.onRenderNeeded();
      }
    }
  }

  _openTapUrl(printerId) {
    const raw = this._options.getTapUrl?.();
    if (!raw || typeof raw !== "string") return;
    const url = raw.replace(/\{printer_id\}/g, String(printerId));
    if (url.startsWith("/")) {
      history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { composed: true }));
    } else {
      window.open(url, "_blank", "noopener");
    }
  }

  render() {
    if (this._printerId == null) {
      this._destroyPortal();
      return;
    }
    const modalPrinter = this._findPrinter(this._printerId);
    if (!modalPrinter) {
      this.close(false);
      return;
    }
    const root = this._ensurePortal();
    const colors = this._statusColors();
    root.innerHTML = `<style>${MODAL_STYLES}</style>${this._renderModalHtml(modalPrinter, colors)}`;
    this._bindEvents(root);
  }

  _renderModalHtml(p, colors) {
    const id = Number(p.id);
    const status = String(p.status || "printing").toLowerCase();
    const accent =
      status === "complete"
        ? colors.complete
        : status === "paused"
          ? colors.paused
          : status === "busy"
            ? colors.busy
            : status === "failed"
              ? colors.failed
              : colors.printing;
    const prog = Math.max(0, Math.min(100, Number(p.progress_percent ?? 0)));
    const blobUrl = this._blobUrl || this._options.getInitialBlobUrl?.(id) || "";
    const transform = this._cameraTransform(p);
    const etaStr = this._formatEta(p.remaining_seconds);
    const rightProgressText = `${prog}% · ${p.sub_text || ""}${etaStr ? ` · ETA ${etaStr}` : ""}`;

    const nozzleHeating = Number(p.nozzle_target || 0) > 0;
    const bedHeating = Number(p.bed_target || 0) > 0;
    const tempPills = [];
    if (p.nozzle_temp != null) {
      const t = nozzleHeating ? ` / ${Math.round(p.nozzle_target)}°C` : "°C";
      tempPills.push(
        `<span class="temp-pill ${nozzleHeating ? "heating" : ""}"><span class="temp-label">Nozzle</span> ${Number(p.nozzle_temp).toFixed(1)}${t}</span>`
      );
    }
    if (p.bed_temp != null) {
      const t = bedHeating ? ` / ${Math.round(p.bed_target)}°C` : "°C";
      tempPills.push(
        `<span class="temp-pill ${bedHeating ? "heating" : ""}"><span class="temp-label">Bed</span> ${Number(p.bed_temp).toFixed(1)}${t}</span>`
      );
    }
    if (p.chamber_temp != null && Number(p.chamber_temp) > 0) {
      tempPills.push(
        `<span class="temp-pill"><span class="temp-label">Chamber</span> ${Number(p.chamber_temp).toFixed(1)}°C</span>`
      );
    }

    const layerHtml =
      p.current_layer != null && p.total_layers != null && p.total_layers > 0
        ? `<span class="layer-pill">Layer ${p.current_layer} / ${p.total_layers}</span>`
        : "";

    const unloadMode = String(p.auto_unload_mode || "off").toLowerCase();
    const unloadLabel =
      unloadMode === "once"
        ? "Unload once"
        : unloadMode === "always"
          ? "Always unload"
          : "Don't unload";
    const unloadClass =
      unloadMode === "once"
        ? "active-once"
        : unloadMode === "always"
          ? "active-always"
          : "";

    const canSkip = Boolean(p.can_skip_parts) && Array.isArray(p.print_objects) && p.print_objects.length > 0;

    let confirmHtml = "";
    if (this._confirm === "pause") {
      confirmHtml = `
        <div class="confirm-bar warn">
          <span>Pause print on <b>${esc(p.name)}</b>?</span>
          <div class="confirm-btns">
            <button type="button" class="pill-btn warn" data-modal-action="confirm-pause" ${this._busy ? "disabled" : ""}>Pause Print</button>
            <button type="button" class="pill-btn" data-modal-action="cancel-confirm">Back</button>
          </div>
        </div>`;
    } else if (this._confirm === "cancel") {
      confirmHtml = `
        <div class="confirm-bar">
          <span>Cancel the active print on <b>${esc(p.name)}</b>?</span>
          <div class="confirm-btns">
            <button type="button" class="pill-btn danger" data-modal-action="confirm-cancel" ${this._busy ? "disabled" : ""}>Cancel Print</button>
            <button type="button" class="pill-btn" data-modal-action="cancel-confirm">Keep Printing</button>
          </div>
        </div>`;
    }

    const noticeHtml = this._notice
      ? `<div class="notice-bar ${esc(this._notice.kind)}">${esc(this._notice.text)}</div>`
      : "";

    const skipDrawerHtml = canSkip && this._skipOpen ? this._renderSkipDrawerHtml(p) : "";
    const orderBannerHtml = p.to_make ? renderModalOrderBannerHtml(p.to_make) : "";
    const hasTapUrl = Boolean(this._options.getTapUrl?.());

    const modalColorStyle = `--tile-accent: ${esc(accent)}; --glance-printing: ${esc(colors.printing)}; --glance-complete: ${esc(colors.complete)}; --glance-paused: ${esc(colors.paused)}; --glance-busy: ${esc(colors.busy)}; --glance-failed: ${esc(colors.failed)}`;
    return `
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" style="${modalColorStyle}" role="dialog" aria-modal="true" aria-label="${esc(p.name)} controls">
          <div class="modal-head">
            <div class="modal-title-group">
              <span class="dot" aria-hidden="true"></span>
              <span class="modal-name">${esc(p.name)}</span>
              ${p.machine_type ? `<span class="modal-badge">${esc(p.machine_type)}</span>` : ""}
              ${p.nozzle_variant ? `<span class="modal-badge">${esc(p.nozzle_variant)}mm</span>` : ""}
              <span class="status">${esc(p.status_label || status.toUpperCase())}</span>
            </div>
            <div class="modal-head-btns">
              ${
                p.has_chamber_light
                  ? `<button type="button" class="icon-btn ${p.chamber_light_on ? "light-on" : ""}" data-modal-action="toggle-light" title="${p.chamber_light_on ? "Turn chamber light off" : "Turn chamber light on"}" aria-label="Toggle chamber light" ${this._busy ? "disabled" : ""}>💡</button>`
                  : ""
              }
              ${
                hasTapUrl
                  ? `<button type="button" class="icon-btn" data-modal-action="open-tap-url" title="Open in Plastic Slinger" aria-label="Open in Plastic Slinger">↗</button>`
                  : ""
              }
              <button type="button" class="icon-btn" data-modal-action="close" title="Close" aria-label="Close">×</button>
            </div>
          </div>

          <div class="cam">
            <span class="cam-placeholder">${esc(p.machine_type || p.name)}</span>
            <img data-printer-id="${id}"
                 class="cam-img ${blobUrl ? "loaded" : ""}"
                 ${blobUrl ? `src="${esc(blobUrl)}"` : ""}
                 alt="${esc(p.name)} live camera"
                 style="transform: ${esc(transform)}" />
            ${tempPills.length ? `<div class="temp-overlay">${tempPills.join("")}</div>` : ""}
            ${layerHtml}
          </div>

          ${orderBannerHtml}

          <div class="modal-progress">
            <div class="fill" style="--progress: ${prog}%"></div>
            <div class="modal-progress-text">
              <span class="modal-file" title="${esc(p.file_name || "")}">${esc(p.file_name || p.status_label || "")}</span>
              <span class="modal-eta">${esc(rightProgressText)}</span>
            </div>
          </div>

          <div class="modal-deck">
            ${noticeHtml}
            ${confirmHtml}
            <div class="action-row">
              ${
                status === "printing"
                  ? `<button type="button" class="pill-btn warn" data-modal-action="prompt-pause" ${this._busy ? "disabled" : ""}>⏸ Pause</button>`
                  : status === "paused"
                    ? `<button type="button" class="pill-btn ok" data-modal-action="resume" ${this._busy ? "disabled" : ""}>▶ Resume</button>`
                    : ""
              }
              ${
                status === "printing" || status === "paused"
                  ? `<button type="button" class="pill-btn danger" data-modal-action="prompt-cancel" ${this._busy ? "disabled" : ""}>⏹ Cancel</button>`
                  : ""
              }
              ${
                canSkip
                  ? `<button type="button" class="pill-btn ${this._skipOpen ? "active-once" : ""}" data-modal-action="toggle-skip" ${this._busy ? "disabled" : ""}>⊘ Skip part</button>`
                  : ""
              }
              ${
                p.can_auto_unload
                  ? `<button type="button" class="pill-btn ${unloadClass}" data-modal-action="cycle-unload" title="Cycle auto-unload after print (Off -> Once -> Always)" ${this._busy ? "disabled" : ""}>⏏ ${esc(unloadLabel)}</button>`
                  : ""
              }
            </div>
            ${skipDrawerHtml}
          </div>
        </div>
      </div>`;
  }

  _renderSkipDrawerHtml(p) {
    const objects = Array.isArray(p.print_objects) ? p.print_objects : [];
    const bounds = Array.isArray(p.bed_bounds) && p.bed_bounds.length === 4 ? p.bed_bounds : [0, 0, 235, 235];
    const [minX, minY, maxX, maxY] = bounds.map(Number);
    const width = Math.max(10, maxX - minX);
    const height = Math.max(10, maxY - minY);
    const radius = Math.max(width, height) * 0.03;
    const svgY = (y) => maxY - Number(y);

    for (const name of [...this._skipSelected]) {
      const obj = objects.find((o) => o.name === name);
      if (!obj || obj.is_excluded) this._skipSelected.delete(name);
    }

    const shapesHtml = objects
      .map((obj) => {
        const isSel = this._skipSelected.has(obj.name);
        const cls = [
          "skip-part",
          obj.is_current ? "is-current" : "",
          obj.is_excluded ? "is-excluded" : "",
          isSel ? "is-selected" : "",
        ]
          .filter(Boolean)
          .join(" ");

        if (Array.isArray(obj.polygon) && obj.polygon.length >= 3) {
          const pts = obj.polygon.map((pt) => `${Number(pt[0]).toFixed(1)},${svgY(pt[1]).toFixed(1)}`).join(" ");
          return `<polygon class="${cls}" points="${pts}" data-skip-part="${esc(obj.name)}"><title>${esc(obj.name)}</title></polygon>`;
        }
        if (Array.isArray(obj.center) && obj.center.length >= 2) {
          return `<circle class="${cls}" cx="${Number(obj.center[0]).toFixed(1)}" cy="${svgY(obj.center[1]).toFixed(1)}" r="${radius.toFixed(1)}" data-skip-part="${esc(obj.name)}"><title>${esc(obj.name)}</title></circle>`;
        }
        return "";
      })
      .join("");

    const listHtml = objects
      .map((obj) => {
        const isSel = this._skipSelected.has(obj.name);
        const cls = [
          "skip-item",
          isSel ? "is-selected" : "",
          obj.is_excluded ? "is-excluded" : "",
        ]
          .filter(Boolean)
          .join(" ");
        const badge = obj.is_excluded
          ? `<span class="skip-tag">Skipped</span>`
          : obj.is_current
            ? `<span class="skip-tag now">Printing now</span>`
            : "";
        return `
          <button type="button" class="${cls}" data-skip-part="${esc(obj.name)}" ${obj.is_excluded ? "disabled" : ""}>
            <span>${esc(obj.name)}</span>
            ${badge}
          </button>`;
      })
      .join("");

    const selCount = this._skipSelected.size;
    const selLabel = selCount === 1 ? "1 part" : `${selCount} parts`;

    let skipFooterHtml = "";
    if (this._confirm === "skip" && selCount > 0) {
      skipFooterHtml = `
        <div class="confirm-bar">
          <span>Skip <b>${esc([...this._skipSelected].join(", "))}</b>? This cannot be undone.</span>
          <div class="confirm-btns">
            <button type="button" class="pill-btn danger" data-modal-action="confirm-skip" ${this._busy ? "disabled" : ""}>Skip ${selLabel}</button>
            <button type="button" class="pill-btn" data-modal-action="cancel-confirm">Back</button>
          </div>
        </div>`;
    } else {
      skipFooterHtml = `
        <div class="confirm-btns" style="justify-content: flex-end;">
          ${selCount > 0 ? `<button type="button" class="pill-btn" data-modal-action="clear-skip">Clear</button>` : ""}
          <button type="button" class="pill-btn danger" data-modal-action="prompt-skip" ${selCount === 0 || this._busy ? "disabled" : ""}>
            ${selCount > 1 ? `Skip ${selCount} parts` : "Skip part"}
          </button>
        </div>`;
    }

    return `
      <div class="skip-drawer">
        <div class="skip-grid">
          <svg class="skip-map" viewBox="${minX} 0 ${width} ${height}" role="img" aria-label="Print bed part map">
            <rect class="skip-bed" x="${minX}" y="0" width="${width}" height="${height}" />
            ${shapesHtml}
          </svg>
          <div class="skip-list">
            ${listHtml}
          </div>
        </div>
        ${skipFooterHtml}
      </div>`;
  }

  _bindEvents(root) {
    if (!root) return;
    const backdrop = root.querySelector(".modal-backdrop[data-modal-backdrop]");
    if (backdrop) {
      backdrop.addEventListener("click", (ev) => {
        if (ev.target === backdrop) {
          this.close();
        }
      });
    }

    for (const el of root.querySelectorAll("[data-modal-action]")) {
      el.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._handleAction(el.dataset.modalAction);
      });
    }

    for (const partEl of root.querySelectorAll("[data-skip-part]")) {
      partEl.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const name = partEl.dataset.skipPart;
        if (!name || this._busy) return;
        const p = this._findPrinter(this._printerId);
        const obj = (p?.print_objects || []).find((o) => o.name === name);
        if (!obj || obj.is_excluded) return;
        if (this._skipSelected.has(name)) {
          this._skipSelected.delete(name);
        } else {
          this._skipSelected.add(name);
        }
        this._confirm = null;
        this.render();
      });
    }
  }

  _handleAction(action) {
    const id = this._printerId;
    if (id == null) return;
    const p = this._findPrinter(id);
    if (!p) return;

    switch (action) {
      case "close":
        this.close();
        break;
      case "open-tap-url":
        this.close();
        this._openTapUrl(id);
        break;
      case "prompt-pause":
        this._confirm = "pause";
        this._notice = null;
        this.render();
        break;
      case "prompt-cancel":
        this._confirm = "cancel";
        this._notice = null;
        this.render();
        break;
      case "prompt-skip":
        if (this._skipSelected.size > 0) {
          this._confirm = "skip";
          this._notice = null;
          this.render();
        }
        break;
      case "cancel-confirm":
        this._confirm = null;
        this.render();
        break;
      case "confirm-pause":
        this._callControlService(
          "pause_print",
          { printer_id: id },
          { status: "paused", status_label: "PAUSED" },
          "Print paused."
        );
        break;
      case "resume":
        this._callControlService(
          "resume_print",
          { printer_id: id },
          { status: "printing", status_label: "PRINTING" },
          "Print resumed."
        );
        break;
      case "confirm-cancel":
        this._callControlService("cancel_print", { printer_id: id }, null, "Print cancelled.");
        this.close();
        break;
      case "toggle-light": {
        const nextOn = !p.chamber_light_on;
        this._callControlService(
          "set_light",
          { printer_id: id, on: nextOn },
          { chamber_light_on: nextOn },
          nextOn ? "Chamber light turned on." : "Chamber light turned off."
        );
        break;
      }
      case "cycle-unload": {
        const cur = String(p.auto_unload_mode || "off").toLowerCase();
        const nextMode = NEXT_UNLOAD_MODE[cur] || "off";
        this._callControlService(
          "set_auto_unload",
          { printer_id: id, mode: nextMode },
          { auto_unload_mode: nextMode },
          nextMode === "once"
            ? "Will unload filament after this print."
            : nextMode === "always"
              ? "Will unload filament after every print."
              : "Auto-unload turned off."
        );
        break;
      }
      case "toggle-skip":
        this._skipOpen = !this._skipOpen;
        this._confirm = null;
        if (this._skipOpen && this._skipSelected.size === 0) {
          const cur = (p.print_objects || []).find((o) => o.is_current && !o.is_excluded);
          if (cur) this._skipSelected.add(cur.name);
        }
        this.render();
        break;
      case "clear-skip":
        this._skipSelected.clear();
        this._confirm = null;
        this.render();
        break;
      case "confirm-skip": {
        const names = [...this._skipSelected];
        if (!names.length) return;
        const updatedObjects = (p.print_objects || []).map((o) =>
          names.includes(o.name) ? { ...o, is_excluded: true, is_current: false } : o
        );
        this._skipSelected.clear();
        this._callControlService(
          "skip_parts",
          { printer_id: id, names },
          { print_objects: updatedObjects },
          `Skipped ${names.join(", ")}.`
        );
        break;
      }
    }
  }
}

class PlasticSlingerGlanceCard extends HTMLElement {
  constructor() {
    super();
    this._blobUrls = new Map();
    this._heldFetched = new Set();
    this._dismissedIds = new Set();
    this._timer = null;
    this._fetching = new Set();
    this._modal = new PlasticSlingerPrinterModalController({
      getHass: () => this._hass,
      getPrintersEntity: () => this._config?.entity || "sensor.plastic_slinger_active_prints",
      getTapUrl: () => this._config?.tap_url || null,
      getStatusColors: () => this._statusColors(),
      getPrinter: (id) => this._visiblePrinters().find((p) => Number(p.id) === Number(id)) || null,
      getInitialBlobUrl: (id) => this._blobUrls.get(Number(id)) || "",
      onRenderNeeded: () => this._render(),
    });
    this._onVisChange = () => {
      this._syncTimer();
    };
  }

  setConfig(config) {
    const interval = Number(config?.snapshot_interval ?? 5);
    const cols = Number(config?.columns ?? 2);
    this._config = {
      entity: "sensor.plastic_slinger_active_prints",
      tap_url: null,
      show_empty: true,
      show_to_make: true,
      ...config,
      snapshot_interval: Number.isFinite(interval) ? Math.max(2, Math.min(60, interval)) : 5,
      columns: cols === 1 ? 1 : 2,
    };
    this._signature = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const stateObj = hass.states?.[this._config.entity];
    const sig = stateObj
      ? `${stateObj.state}|${stateObj.last_updated}|${JSON.stringify(stateObj.attributes?.printers ?? [])}|${JSON.stringify(stateObj.attributes?.status_colors ?? {})}`
      : "missing";
    if (sig !== this._signature) {
      this._signature = sig;
      const currentIds = new Set((stateObj?.attributes?.printers || []).map((p) => Number(p.id)));
      for (const id of [...this._dismissedIds]) {
        if (!currentIds.has(id)) this._dismissedIds.delete(id);
      }
      this._modal.clearOptimistic();
      this._render();
      this._refreshSnapshots(false);
    }
  }

  getCardSize() {
    const printers = this._visiblePrinters();
    if (!printers.length) return this._config?.show_empty === false ? 0 : 1;
    return Math.ceil(printers.length / (this._config?.columns || 2)) * 2;
  }

  getGridOptions() {
    return { columns: 12, rows: "auto" };
  }

  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    document.addEventListener("visibilitychange", this._onVisChange);
    this._modal.connect();
    this._syncTimer();
    if (this._hass && this._config) {
      this._render();
      this._refreshSnapshots(true);
    }
  }

  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this._onVisChange);
    this._stopTimer();
    this._modal.disconnect();
    for (const url of this._blobUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    this._blobUrls.clear();
    this._heldFetched.clear();
  }

  _syncTimer() {
    this._stopTimer();
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    const ms = (this._config?.snapshot_interval || 5) * 1000;
    this._timer = setInterval(() => this._refreshSnapshots(true), ms);
  }

  _stopTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _visiblePrinters() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const raw = Array.isArray(stateObj?.attributes?.printers) ? stateObj.attributes.printers : [];
    return raw
      .filter((p) => p && !this._dismissedIds.has(Number(p.id)))
      .map((p) => {
        const ov = this._modal.getOptimistic(Number(p.id));
        return ov ? { ...p, ...ov } : p;
      });
  }

  _statusColors() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const cc = stateObj?.attributes?.status_colors || {};
    const paused = cc.paused || DEFAULT_COLORS.paused;
    return {
      printing: cc.printing || DEFAULT_COLORS.printing,
      complete: cc.complete || DEFAULT_COLORS.complete,
      paused,
      busy: cc.busy || paused,
      failed: cc.failed || DEFAULT_COLORS.failed,
    };
  }

  _cameraTransform(p) {
    const parts = [];
    const rot = Number(p.camera_rotation || 0);
    if (rot === 90 || rot === 180 || rot === 270) parts.push(`rotate(${rot}deg)`);
    if (p.camera_flip_h) parts.push("scaleX(-1)");
    if (p.camera_flip_v) parts.push("scaleY(-1)");
    return parts.length ? parts.join(" ") : "none";
  }

  async _refreshSnapshots(isTick) {
    if (!this._hass || !this.shadowRoot) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;

    const printers = this._visiblePrinters();
    const activeIds = new Set(printers.map((p) => Number(p.id)));

    for (const [id, url] of this._blobUrls.entries()) {
      if (!activeIds.has(id)) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
        this._blobUrls.delete(id);
        this._heldFetched.delete(id);
      }
    }

    for (const p of printers) {
      const id = Number(p.id);
      if (!p.is_powered_off) {
        this._heldFetched.delete(id);
      }
      if (p.is_powered_off && this._heldFetched.has(id) && this._blobUrls.has(id)) {
        continue;
      }
      if (!isTick && this._blobUrls.has(id)) {
        continue;
      }
      this._fetchOneSnapshot(id, Boolean(p.is_powered_off));
    }
  }

  async _fetchOneSnapshot(printerId, isPoweredOff) {
    if (this._fetching.has(printerId) || !this._hass) return;
    this._fetching.add(printerId);
    try {
      const resp = await this._hass.fetchWithAuth(
        `/api/plastic_slinger/snapshot/${printerId}?t=${Date.now()}`
      );
      if (!resp || !resp.ok) return;
      const blob = await resp.blob();
      if (!blob || blob.size === 0) return;

      const newUrl = URL.createObjectURL(blob);
      const oldUrl = this._blobUrls.get(printerId);
      this._blobUrls.set(printerId, newUrl);
      if (isPoweredOff) this._heldFetched.add(printerId);
      if (oldUrl) {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {}
      }

      if (this.shadowRoot) {
        for (const img of this.shadowRoot.querySelectorAll(`img[data-printer-id="${printerId}"]`)) {
          img.src = newUrl;
          img.classList.add("loaded");
        }
      }
    } catch {
      // Keep previous frame on transient error
    } finally {
      this._fetching.delete(printerId);
    }
  }

  async _dismissPrinter(printerId) {
    const id = Number(printerId);
    this._dismissedIds.add(id);
    if (this._modal._printerId === id) this._modal.close(false);
    this._render();
    try {
      await this._hass.callService("plastic_slinger", "dismiss_print", { printer_id: id });
    } catch {
      this._dismissedIds.delete(id);
      this._render();
    }
  }

  _openTapUrl(printerId) {
    const raw = this._config?.tap_url;
    if (!raw || typeof raw !== "string") return;
    const url = raw.replace(/\{printer_id\}/g, String(printerId));
    if (url.startsWith("/")) {
      history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { composed: true }));
    } else {
      window.open(url, "_blank", "noopener");
    }
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    const stateObj = this._hass?.states?.[this._config.entity];
    const colors = this._statusColors();
    const printers = this._visiblePrinters();
    const cols = this._config.columns || 2;

    if (stateObj && printers.length === 0 && this._config.show_empty === false) {
      this.shadowRoot.innerHTML = `<style>:host { display: none; }</style>`;
      this._modal.close(false);
      return;
    }

    let bodyHtml = "";
    if (!stateObj) {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">Plastic Slinger</span>
          <span class="empty-sub">Waiting for <code>${esc(this._config.entity)}</code>…</span>
        </div>`;
    } else if (stateObj.state === "unavailable") {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">Plastic Slinger unreachable</span>
          <span class="empty-sub">Active prints will reappear automatically when the service responds.</span>
        </div>`;
    } else if (printers.length === 0) {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">All printers idle</span>
          <span class="empty-sub">Active, recently completed, and failed prints appear here automatically.</span>
        </div>`;
    } else {
      bodyHtml = `
        <div class="grid cols-${cols}">
          ${printers.map((p) => this._renderTile(p)).join("")}
        </div>`;
    }

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --glance-printing: ${esc(colors.printing)};
          --glance-complete: ${esc(colors.complete)};
          --glance-paused: ${esc(colors.paused)};
          --glance-busy: ${esc(colors.busy)};
          --glance-failed: ${esc(colors.failed)};
          --ps-teal: #14967f;
          --ps-teal-bright: #2dd4bf;
          --ps-bg: #18181b;
          --ps-surface: #202024;
          --ps-elevated: #28282d;
          --ps-border: #34343b;
          --ps-text: #f4f4f6;
          --ps-muted: #9ca3af;
          font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
        }
        ha-card {
          background: transparent;
          border: none;
          box-shadow: none;
          padding: 0;
          color: var(--ps-text);
        }
        .empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          padding: 14px 16px;
          border-radius: 10px;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
          text-align: center;
        }
        .empty-title {
          font-size: 13px;
          font-weight: 600;
          color: var(--ps-text);
        }
        .empty-sub {
          font-size: 11.5px;
          color: var(--ps-muted);
        }
        .grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .grid.cols-1 {
          grid-template-columns: minmax(0, 1fr);
        }
        .tile {
          position: relative;
          display: flex;
          flex-direction: column;
          border-radius: 10px;
          overflow: hidden;
          background: var(--ps-surface);
          border: 1.5px solid color-mix(in srgb, var(--tile-accent) 70%, var(--ps-border));
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
          user-select: none;
          -webkit-tap-highlight-color: transparent;
          transition: transform 0.12s ease, border-color 0.15s ease;
        }
        .tile.clickable {
          cursor: pointer;
        }
        .tile.clickable:active {
          transform: scale(0.988);
        }
        .tile.is-printing { --tile-accent: var(--glance-printing); }
        .tile.is-complete { --tile-accent: var(--glance-complete); }
        .tile.is-paused   { --tile-accent: var(--glance-paused); }
        .tile.is-busy     { --tile-accent: var(--glance-busy); }
        .tile.is-failed   { --tile-accent: var(--glance-failed); }

        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 6px 8px;
          background: color-mix(in srgb, var(--tile-accent) 16%, var(--ps-elevated));
          border-bottom: 1px solid color-mix(in srgb, var(--tile-accent) 32%, var(--ps-border));
          min-width: 0;
        }
        .title-wrap {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          flex: 1;
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex: none;
          background: var(--tile-accent);
          box-shadow: 0 0 6px var(--tile-accent);
        }
        .name {
          font-size: 12.5px;
          font-weight: 700;
          color: var(--ps-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .head-right {
          display: flex;
          align-items: center;
          gap: 5px;
          flex: none;
        }
        .status {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.04em;
          padding: 2px 6px;
          border-radius: 999px;
          color: #fff;
          background: color-mix(in srgb, var(--tile-accent) 82%, #000);
          border: 1px solid color-mix(in srgb, var(--tile-accent) 60%, #fff);
          line-height: 1.2;
        }
        .dismiss {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 20px;
          height: 20px;
          margin: -2px -2px -2px 0;
          padding: 0;
          border-radius: 5px;
          border: 1px solid rgba(255, 255, 255, 0.22);
          background: rgba(0, 0, 0, 0.35);
          color: var(--ps-text);
          font-size: 14px;
          font-weight: 700;
          line-height: 1;
          cursor: pointer;
        }
        .dismiss:hover {
          background: rgba(255, 255, 255, 0.16);
        }

        .cam {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          background-color: #121215;
          background-image:
            linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
          background-size: 16px 16px;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .cam-placeholder {
          font-size: 11px;
          color: rgba(255, 255, 255, 0.28);
          pointer-events: none;
        }
        .cam-img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          opacity: 0;
          transition: opacity 0.15s ease;
        }
        .cam-img.loaded {
          opacity: 1;
        }
        .cam-tag {
          position: absolute;
          bottom: 6px;
          right: 6px;
          padding: 2px 7px;
          border-radius: 6px;
          font-size: 10px;
          font-weight: 600;
          color: #e5e7eb;
          background: rgba(15, 15, 18, 0.82);
          border: 1px solid rgba(255, 255, 255, 0.16);
          backdrop-filter: blur(4px);
        }

        .order-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          min-height: 23px;
          padding: 3px 8px;
          background: color-mix(in srgb, var(--ps-teal) 10%, var(--ps-elevated));
          border-top: 1px solid var(--ps-border);
          font-size: 10.5px;
          line-height: 1.2;
          min-width: 0;
        }
        .order-strip-left {
          display: flex;
          align-items: center;
          gap: 5px;
          min-width: 0;
          flex: 1;
        }
        .order-strip-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex: none;
          border: 1px solid rgba(255, 255, 255, 0.28);
        }
        .order-strip-title {
          font-weight: 700;
          color: var(--ps-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          min-width: 0;
        }
        .order-strip-part {
          font-weight: 600;
          color: #d1d5db;
          white-space: nowrap;
          flex: none;
        }
        .order-strip-mult {
          font-size: 9.5px;
          font-weight: 800;
          padding: 0 4px;
          border-radius: 4px;
          background: rgba(255, 255, 255, 0.1);
          color: #f4f4f6;
          flex: none;
        }
        .order-strip-right {
          display: flex;
          align-items: center;
          gap: 4px;
          flex: none;
          max-width: 45%;
        }
        .order-strip-buyer {
          font-size: 10px;
          font-weight: 600;
          color: var(--ps-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .due-pill {
          display: inline-flex;
          align-items: center;
          padding: 0 5px;
          border-radius: 4px;
          font-size: 9.5px;
          font-weight: 800;
          line-height: 1.4;
          white-space: nowrap;
          flex: none;
          color: var(--ps-text);
          background: hsl(var(--due-hue, 120) 75% 48% / 0.28);
          border: 1px solid hsl(var(--due-hue, 120) 75% 46% / 0.72);
        }

        .foot {
          position: relative;
          height: 24px;
          background: var(--ps-bg);
          border-top: 1px solid var(--ps-border);
          overflow: hidden;
          display: flex;
          align-items: center;
        }
        .fill {
          position: absolute;
          inset: 0 auto 0 0;
          width: var(--progress, 0%);
          background: linear-gradient(
            90deg,
            color-mix(in srgb, var(--tile-accent) 42%, transparent),
            color-mix(in srgb, var(--tile-accent) 68%, transparent)
          );
          border-right: 1.5px solid var(--tile-accent);
          transition: width 0.3s ease;
        }
        .foot-text {
          position: relative;
          z-index: 1;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 0 8px;
          font-size: 11px;
          line-height: 1;
        }
        .pct {
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          color: var(--ps-text);
        }
        .sub {
          font-weight: 600;
          color: #d1d5db;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .foot.is-busy-foot .busy-sub {
          color: color-mix(in srgb, var(--tile-accent) 45%, #fff);
          font-weight: 700;
        }
      </style>
      <ha-card>${bodyHtml}</ha-card>`;

    this._bindTileEvents();
    this._modal.syncState();
  }

  _renderOrderStrip(tm) {
    if (!tm || typeof tm !== "object") return "";
    const swatchStyle = renderColorSwatchStyle(tm.resolved_colors);
    const label = tm.short_title || tm.title || "To-Make Order";
    const partHtml =
      tm.is_multi_part && tm.part_name
        ? `<span class="order-strip-part">· ${esc(tm.part_name)}</span>`
        : "";
    const multHtml =
      Number(tm.units_per_print || 1) > 1
        ? `<span class="order-strip-mult">×${Number(tm.units_per_print)}</span>`
        : "";
    const due = formatDue(tm.ship_by_ts);
    const dueHtml = due
      ? `<span class="due-pill" style="--due-hue: ${due.hue}" title="${esc(due.full)}">${esc(due.short)}</span>`
      : "";
    const buyerFirst = tm.buyer_name ? String(tm.buyer_name).trim().split(/\s+/)[0] : "";
    const buyerHtml = buyerFirst ? `<span class="order-strip-buyer">${esc(buyerFirst)}</span>` : "";

    return `
      <div class="order-strip" title="${esc(tm.title || label)}${tm.part_name ? ` (${esc(tm.part_name)})` : ""}${tm.buyer_name ? ` · ${esc(tm.buyer_name)}` : ""}">
        <div class="order-strip-left">
          <span class="order-strip-dot" style="${esc(swatchStyle || "background: var(--ps-teal);")}"></span>
          <span class="order-strip-title">${esc(label)}</span>
          ${partHtml}
          ${multHtml}
        </div>
        ${
          buyerHtml || dueHtml
            ? `<div class="order-strip-right">${buyerHtml}${dueHtml}</div>`
            : ""
        }
      </div>`;
  }

  _renderTile(p) {
    const id = Number(p.id);
    const status = String(p.status || "printing").toLowerCase();
    const statusClass =
      status === "complete"
        ? "is-complete"
        : status === "paused"
          ? "is-paused"
          : status === "busy"
            ? "is-busy"
            : status === "failed"
              ? "is-failed"
              : "is-printing";
    const prog = Math.max(0, Math.min(100, Number(p.progress_percent ?? 0)));
    const blobUrl = this._blobUrls.get(id) || "";
    const transform = this._cameraTransform(p);
    const canDismiss = Boolean(p.can_dismiss);
    const isControllable = status === "printing" || status === "paused";
    const clickable = status === "complete" || isControllable || Boolean(this._config?.tap_url);
    const title =
      status === "complete"
        ? `${p.name} · ${p.status_label || "COMPLETE"} · Tap to clear`
        : isControllable
          ? `${p.name} · ${p.status_label || ""} · Tap for printer controls`
          : `${p.name} · ${p.status_label || ""}${status === "busy" && p.sub_text ? ` · ${p.sub_text}` : p.file_name ? ` · ${p.file_name}` : ""}`;
    const orderStripHtml =
      this._config?.show_to_make !== false &&
      p.to_make &&
      (status === "printing" || status === "paused" || status === "complete" || status === "failed")
        ? this._renderOrderStrip(p.to_make)
        : "";
    const footHtml =
      status === "busy"
        ? `<div class="foot is-busy-foot">
             <div class="foot-text">
               <span class="sub busy-sub">${esc(p.sub_text || "Running macro")}</span>
             </div>
           </div>`
        : `<div class="foot" role="progressbar" aria-valuenow="${prog}" aria-valuemin="0" aria-valuemax="100">
             <div class="fill" style="--progress: ${prog}%"></div>
             <div class="foot-text">
               <span class="pct">${prog}%</span>
               <span class="sub">${esc(p.sub_text || "")}</span>
             </div>
           </div>`;

    return `
      <div class="tile ${statusClass} ${clickable ? "clickable" : ""}"
           data-tile-id="${id}"
           data-tile-status="${esc(status)}"
           title="${esc(title)}">
        <div class="head">
          <div class="title-wrap">
            <span class="dot" aria-hidden="true"></span>
            <span class="name">${esc(p.name)}</span>
          </div>
          <div class="head-right">
            <span class="status">${esc(p.status_label || status.toUpperCase())}</span>
            ${
              canDismiss
                ? `<button type="button" class="dismiss" data-dismiss-id="${id}" title="Clear from glance" aria-label="Clear ${esc(p.name)}">×</button>`
                : ""
            }
          </div>
        </div>
        <div class="cam">
          <span class="cam-placeholder">${esc(p.machine_type || p.name)}</span>
          <img data-printer-id="${id}"
               class="cam-img ${blobUrl ? "loaded" : ""}"
               ${blobUrl ? `src="${esc(blobUrl)}"` : ""}
               alt="${esc(p.name)} camera"
               style="transform: ${esc(transform)}" />
          ${p.is_powered_off ? `<span class="cam-tag">Last frame · Off</span>` : ""}
        </div>
        ${orderStripHtml}
        ${footHtml}
      </div>`;
  }

  _bindTileEvents() {
    if (!this.shadowRoot) return;
    for (const btn of this.shadowRoot.querySelectorAll("button[data-dismiss-id]")) {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._dismissPrinter(btn.dataset.dismissId);
      });
    }
    for (const tile of this.shadowRoot.querySelectorAll(".tile[data-tile-id]")) {
      tile.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = tile.dataset.tileId;
        const status = tile.dataset.tileStatus;
        if (status === "complete") {
          this._dismissPrinter(id);
        } else if (status === "printing" || status === "paused") {
          this._modal.open(id);
        } else if (this._config?.tap_url) {
          this._openTapUrl(id);
        }
      });
    }
  }
}

if (!customElements.get("plastic-slinger-glance-card")) {
  customElements.define("plastic-slinger-glance-card", PlasticSlingerGlanceCard);
}

class PlasticSlingerNotificationsCard extends HTMLElement {
  constructor() {
    super();
    this._blobUrls = new Map();
    this._fetchedKeys = new Map();
    this._dismissedIds = new Set();
    this._fetching = new Set();
    this._modalNotificationId = null;
    this._modalBusy = false;
    this._portalHost = null;
    this._portalRoot = null;
    this._editMode = false;
    this._preview = false;
    this._isCollapsed = false;
    this._onKeyDown = (ev) => {
      if (ev.key === "Escape" && this._modalNotificationId != null) {
        this._closeModal();
      }
    };
  }

  get editMode() {
    return this._editMode;
  }

  set editMode(value) {
    const next = Boolean(value);
    if (this._editMode !== next) {
      this._editMode = next;
      this._render();
    }
  }

  get preview() {
    return this._preview;
  }

  set preview(value) {
    const next = Boolean(value);
    if (this._preview !== next) {
      this._preview = next;
      this._render();
    }
  }

  setConfig(config) {
    const cols = Number(config?.columns ?? 2);
    const maxItems = Number(config?.max_items ?? 20);
    let severities = null;
    if (Array.isArray(config?.severity)) {
      severities = config.severity.map((s) => String(s).toLowerCase().trim()).filter(Boolean);
    } else if (typeof config?.severity === "string" && config.severity.trim()) {
      severities = config.severity
        .split(",")
        .map((s) => s.toLowerCase().trim())
        .filter(Boolean);
    }

    this._config = {
      entity: "sensor.plastic_slinger_notifications",
      tap_url: null,
      show_empty: false,
      show_header: true,
      tap_to_dismiss: false,
      ...config,
      columns: cols === 1 ? 1 : 2,
      max_items: Number.isFinite(maxItems) ? Math.max(1, Math.min(200, maxItems)) : 20,
      _severities: severities && severities.length ? new Set(severities) : null,
    };
    this._signature = null;
    if (this._hass) {
      this._render();
      this._refreshImages();
    }
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const stateObj = hass.states?.[this._config.entity];
    const sig = stateObj
      ? `${stateObj.state}|${stateObj.last_updated}|${JSON.stringify(stateObj.attributes?.notifications ?? [])}|${JSON.stringify(stateObj.attributes?.status_colors ?? {})}`
      : "missing";
    if (sig !== this._signature) {
      this._signature = sig;
      const currentIds = new Set((stateObj?.attributes?.notifications || []).map((n) => Number(n.id)));
      for (const id of [...this._dismissedIds]) {
        if (!currentIds.has(id)) this._dismissedIds.delete(id);
      }
      if (this._modalNotificationId != null && !currentIds.has(this._modalNotificationId)) {
        this._closeModal(false);
      }
      this._render();
      this._refreshImages();
    }
  }

  getCardSize() {
    const items = this._visibleNotifications();
    if (!items.length) return this._config?.show_empty === true ? 1 : 0;
    return Math.ceil(items.length / (this._config?.columns || 2)) * 2;
  }

  getGridOptions() {
    const items = this._visibleNotifications();
    if (!items.length && this._config?.show_empty !== true && !this._isEditOrPreview()) {
      return { columns: 12, rows: 0, min_rows: 0 };
    }
    return { columns: 12, rows: "auto" };
  }

  _isEditOrPreview() {
    if (this._editMode || this._preview) return true;
    try {
      if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("edit") === "1") {
        return true;
      }
      let el = this.parentElement;
      while (el) {
        const tag = el.tagName ? el.tagName.toUpperCase() : "";
        if (tag === "HUI-CARD-PREVIEW" || tag === "HUI-CARD-OPTIONS" || el.classList?.contains("edit-mode")) {
          return true;
        }
        el = el.parentElement || el.getRootNode?.()?.host || null;
      }
    } catch {}
    return false;
  }

  _setCollapsed(collapsed) {
    const prev = this._isCollapsed;
    this._isCollapsed = collapsed;
    const huiCard =
      this.closest?.("hui-card") ||
      (this.parentElement?.tagName?.toUpperCase() === "HUI-CARD" ? this.parentElement : null);
    if (collapsed) {
      this.style.display = "none";
      this.setAttribute("hidden", "");
      if (huiCard) {
        huiCard.style.display = "none";
        huiCard.setAttribute("hidden", "");
      }
    } else {
      this.style.display = "";
      this.removeAttribute("hidden");
      if (huiCard) {
        huiCard.style.display = "";
        huiCard.removeAttribute("hidden");
      }
    }
    if (prev !== collapsed && this.isConnected) {
      this.dispatchEvent(new CustomEvent("card-visibility-changed", { bubbles: true, composed: true }));
      this.dispatchEvent(new CustomEvent("iron-resize", { bubbles: true, composed: true }));
    }
  }

  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    document.addEventListener("keydown", this._onKeyDown);
    if (this._config) {
      this._render();
      if (this._hass) {
        this._refreshImages();
      }
      this.dispatchEvent(new CustomEvent("card-visibility-changed", { bubbles: true, composed: true }));
    }
  }

  disconnectedCallback() {
    document.removeEventListener("keydown", this._onKeyDown);
    this._destroyPortal();
    for (const url of this._blobUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    this._blobUrls.clear();
    this._fetchedKeys.clear();
  }

  _ensurePortal() {
    if (this._portalRoot && this._portalHost?.isConnected) {
      return this._portalRoot;
    }
    this._destroyPortal();
    const host = document.createElement("div");
    host.setAttribute("data-ps-notifications-portal", "1");
    document.body.appendChild(host);
    this._portalHost = host;
    this._portalRoot = host.attachShadow({ mode: "open" });
    return this._portalRoot;
  }

  _destroyPortal() {
    if (this._portalHost) {
      try {
        this._portalHost.remove();
      } catch {}
    }
    this._portalHost = null;
    this._portalRoot = null;
  }

  _statusColors() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const fallbackObj = this._hass?.states?.["sensor.plastic_slinger_active_prints"];
    const cc = stateObj?.attributes?.status_colors || fallbackObj?.attributes?.status_colors || {};
    const paused = cc.paused || DEFAULT_COLORS.paused;
    return {
      printing: cc.printing || DEFAULT_COLORS.printing,
      complete: cc.complete || DEFAULT_COLORS.complete,
      paused,
      busy: cc.busy || paused,
      failed: cc.failed || DEFAULT_COLORS.failed,
    };
  }

  _visibleNotifications() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const raw = Array.isArray(stateObj?.attributes?.notifications) ? stateObj.attributes.notifications : [];
    const sevFilter = this._config?._severities;
    const filtered = raw.filter((n) => {
      if (!n || n.is_dismissed) return false;
      const id = Number(n.id);
      if (this._dismissedIds.has(id)) return false;
      if (sevFilter) {
        const sev = String(n.severity || "info").toLowerCase();
        if (!sevFilter.has(sev)) return false;
      }
      return true;
    });
    return filtered.slice(0, this._config?.max_items || 20);
  }

  async _refreshImages() {
    if (!this._hass || !this.shadowRoot) return;
    const items = this._visibleNotifications();
    const activeIds = new Set(items.map((n) => Number(n.id)));

    for (const [id, url] of this._blobUrls.entries()) {
      if (!activeIds.has(id)) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
        this._blobUrls.delete(id);
        this._fetchedKeys.delete(id);
      }
    }

    for (const n of items) {
      if (!n.has_image) continue;
      const id = Number(n.id);
      const versionKey = `${id}|${n.updated_at_ts || n.created_at_ts || 0}`;
      if (this._fetchedKeys.get(id) === versionKey && this._blobUrls.has(id)) {
        continue;
      }
      this._fetchOneImage(id, versionKey);
    }
  }

  async _fetchOneImage(notificationId, versionKey) {
    if (this._fetching.has(notificationId) || !this._hass) return;
    this._fetching.add(notificationId);
    try {
      const resp = await this._hass.fetchWithAuth(
        `/api/plastic_slinger/notification_image/${notificationId}?v=${encodeURIComponent(versionKey)}`
      );
      if (!resp || !resp.ok) return;
      const blob = await resp.blob();
      if (!blob || blob.size === 0) return;

      const newUrl = URL.createObjectURL(blob);
      const oldUrl = this._blobUrls.get(notificationId);
      this._blobUrls.set(notificationId, newUrl);
      this._fetchedKeys.set(notificationId, versionKey);
      if (oldUrl) {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {}
      }

      for (const root of [this.shadowRoot, this._portalRoot]) {
        if (!root) continue;
        for (const img of root.querySelectorAll(`img[data-notification-id="${notificationId}"]`)) {
          img.src = newUrl;
          img.classList.add("loaded");
        }
      }
    } catch {
      // Keep placeholder on error
    } finally {
      this._fetching.delete(notificationId);
    }
  }

  async _dismissNotification(notificationId) {
    const id = Number(notificationId);
    this._dismissedIds.add(id);
    if (this._modalNotificationId === id) {
      this._closeModal(false);
    }
    this._render();
    try {
      await this._hass.callService("plastic_slinger", "dismiss_notification", {
        notification_id: id,
      });
    } catch {
      this._dismissedIds.delete(id);
      this._render();
    }
  }

  async _dismissAllNotifications() {
    const items = this._visibleNotifications();
    if (!items.length || !this._hass) return;
    const ids = items.map((n) => Number(n.id));
    for (const id of ids) this._dismissedIds.add(id);
    this._closeModal(false);
    this._render();
    try {
      await this._hass.callService("plastic_slinger", "dismiss_all_notifications", {});
    } catch {
      for (const id of ids) this._dismissedIds.delete(id);
      this._render();
    }
  }

  _openModal(notificationId) {
    this._modalNotificationId = Number(notificationId);
    this._modalBusy = false;
    this._renderModalPortal();
  }

  _closeModal(shouldRender = true) {
    this._modalNotificationId = null;
    this._modalBusy = false;
    this._destroyPortal();
    if (shouldRender) this._render();
  }

  _openActionUrl(n) {
    const raw = this._config?.tap_url || n?.action_url;
    if (!raw || typeof raw !== "string") return;
    const url = raw
      .replace(/\{printer_id\}/g, String(n?.printer_id ?? ""))
      .replace(/\{notification_id\}/g, String(n?.id ?? ""));
    if (url.startsWith("/")) {
      history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { composed: true }));
    } else if (url.startsWith("http://") || url.startsWith("https://")) {
      window.open(url, "_blank", "noopener");
    }
  }

  _formatRelativeTime(tsSeconds) {
    const ts = Number(tsSeconds);
    if (!Number.isFinite(ts) || ts <= 0) return "";
    const diffSec = Math.max(0, Math.floor(Date.now() / 1000 - ts));
    if (diffSec < 45) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }

  _severityInfo(severity) {
    const sev = String(severity || "info").toLowerCase();
    if (sev === "critical") return { cls: "is-failed", label: "CRITICAL", key: "failed" };
    if (sev === "warning") return { cls: "is-paused", label: "WARNING", key: "paused" };
    if (sev === "success") return { cls: "is-complete", label: "COMPLETE", key: "complete" };
    return { cls: "is-printing", label: "INFO", key: "printing" };
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    const stateObj = this._hass?.states?.[this._config.entity];
    const colors = this._statusColors();
    const items = this._visibleNotifications();
    const cols = this._config.columns || 2;

    if (items.length === 0 && this._config.show_empty !== true && !this._isEditOrPreview()) {
      this.shadowRoot.innerHTML = `<style>:host { display: none !important; margin: 0 !important; padding: 0 !important; height: 0 !important; min-height: 0 !important; border: 0 !important; }</style>`;
      this._destroyPortal();
      this._setCollapsed(true);
      return;
    }

    this._setCollapsed(false);

    const critCount = items.filter((n) => String(n.severity || "").toLowerCase() === "critical").length;
    const warnCount = items.filter((n) => String(n.severity || "").toLowerCase() === "warning").length;

    let headerHtml = "";
    if (items.length > 0 && this._config.show_header !== false) {
      headerHtml = `
        <div class="feed-bar">
          <div class="feed-bar-left">
            <span class="feed-title">Notifications</span>
            <span class="feed-pill">${items.length} active</span>
            ${critCount > 0 ? `<span class="feed-pill crit">${critCount} critical</span>` : ""}
            ${warnCount > 0 ? `<span class="feed-pill warn">${warnCount} warning</span>` : ""}
          </div>
          <button type="button" class="clear-all-btn" data-clear-all="1" title="Dismiss all notifications">
            Clear all
          </button>
        </div>`;
    }

    let bodyHtml = "";
    if (!stateObj) {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">Plastic Slinger Notifications</span>
          <span class="empty-sub">Waiting for <code>${esc(this._config.entity)}</code>…</span>
        </div>`;
    } else if (stateObj.state === "unavailable") {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">Plastic Slinger unreachable</span>
          <span class="empty-sub">Notifications will reappear automatically when the service responds.</span>
        </div>`;
    } else if (items.length === 0) {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">No active notifications</span>
          <span class="empty-sub">Printer, spaghetti, order, and inventory alerts appear here automatically.</span>
        </div>`;
    } else {
      bodyHtml = `
        ${headerHtml}
        <div class="grid cols-${cols}">
          ${items.map((n) => this._renderTile(n)).join("")}
        </div>`;
    }

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --glance-printing: ${esc(colors.printing)};
          --glance-complete: ${esc(colors.complete)};
          --glance-paused: ${esc(colors.paused)};
          --glance-busy: ${esc(colors.busy)};
          --glance-failed: ${esc(colors.failed)};
          --ps-teal: #14967f;
          --ps-teal-bright: #2dd4bf;
          --ps-bg: #18181b;
          --ps-surface: #202024;
          --ps-elevated: #28282d;
          --ps-border: #34343b;
          --ps-text: #f4f4f6;
          --ps-muted: #9ca3af;
          font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
        }
        ha-card {
          background: transparent;
          border: none;
          box-shadow: none;
          padding: 0;
          color: var(--ps-text);
        }
        .empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          padding: 14px 16px;
          border-radius: 10px;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
          text-align: center;
        }
        .empty-title {
          font-size: 13px;
          font-weight: 600;
          color: var(--ps-text);
        }
        .empty-sub {
          font-size: 11.5px;
          color: var(--ps-muted);
        }
        .feed-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 8px;
          padding: 6px 10px;
          border-radius: 9px;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
        }
        .feed-bar-left {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          min-width: 0;
        }
        .feed-title {
          font-size: 12.5px;
          font-weight: 700;
          color: var(--ps-text);
        }
        .feed-pill {
          font-size: 10.5px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #d1d5db;
        }
        .feed-pill.crit {
          background: color-mix(in srgb, var(--glance-failed) 24%, transparent);
          border-color: color-mix(in srgb, var(--glance-failed) 65%, transparent);
          color: color-mix(in srgb, var(--glance-failed) 40%, #fff);
        }
        .feed-pill.warn {
          background: color-mix(in srgb, var(--glance-paused) 24%, transparent);
          border-color: color-mix(in srgb, var(--glance-paused) 65%, transparent);
          color: color-mix(in srgb, var(--glance-paused) 40%, #fff);
        }
        .clear-all-btn {
          height: 24px;
          padding: 0 9px;
          border-radius: 6px;
          border: 1px solid var(--ps-border);
          background: var(--ps-elevated);
          color: var(--ps-text);
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          flex: none;
        }
        .clear-all-btn:hover {
          background: #323238;
        }
        .grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .grid.cols-1 {
          grid-template-columns: minmax(0, 1fr);
        }
        .tile {
          position: relative;
          display: flex;
          flex-direction: column;
          border-radius: 10px;
          overflow: hidden;
          background: var(--ps-surface);
          border: 1.5px solid color-mix(in srgb, var(--tile-accent) 70%, var(--ps-border));
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
          user-select: none;
          -webkit-tap-highlight-color: transparent;
          cursor: pointer;
          transition: transform 0.12s ease, border-color 0.15s ease;
        }
        .tile:active {
          transform: scale(0.988);
        }
        .tile.is-printing { --tile-accent: var(--glance-printing); }
        .tile.is-complete { --tile-accent: var(--glance-complete); }
        .tile.is-paused   { --tile-accent: var(--glance-paused); }
        .tile.is-busy     { --tile-accent: var(--glance-busy); }
        .tile.is-failed   { --tile-accent: var(--glance-failed); }

        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 6px 8px;
          background: color-mix(in srgb, var(--tile-accent) 16%, var(--ps-elevated));
          border-bottom: 1px solid color-mix(in srgb, var(--tile-accent) 32%, var(--ps-border));
          min-width: 0;
        }
        .title-wrap {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          flex: 1;
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex: none;
          background: var(--tile-accent);
          box-shadow: 0 0 6px var(--tile-accent);
        }
        .name {
          font-size: 12.5px;
          font-weight: 700;
          color: var(--ps-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .occ-badge {
          font-size: 10px;
          font-weight: 800;
          padding: 1px 5px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.12);
          color: #f4f4f6;
          flex: none;
        }
        .head-right {
          display: flex;
          align-items: center;
          gap: 5px;
          flex: none;
        }
        .status {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.04em;
          padding: 2px 6px;
          border-radius: 999px;
          color: #fff;
          background: color-mix(in srgb, var(--tile-accent) 82%, #000);
          border: 1px solid color-mix(in srgb, var(--tile-accent) 60%, #fff);
          line-height: 1.2;
        }
        .dismiss {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 20px;
          height: 20px;
          margin: -2px -2px -2px 0;
          padding: 0;
          border-radius: 5px;
          border: 1px solid rgba(255, 255, 255, 0.22);
          background: rgba(0, 0, 0, 0.35);
          color: var(--ps-text);
          font-size: 14px;
          font-weight: 700;
          line-height: 1;
          cursor: pointer;
        }
        .dismiss:hover {
          background: rgba(255, 255, 255, 0.16);
        }

        .cam {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          background-color: #121215;
          background-image:
            linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
          background-size: 16px 16px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
        }
        .cam-img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          opacity: 0;
          transition: opacity 0.15s ease;
        }
        .cam-img.loaded {
          opacity: 1;
        }
        .alert-scrim {
          position: relative;
          z-index: 1;
          width: 100%;
          box-sizing: border-box;
          padding: 10px 9px 8px 9px;
          background: linear-gradient(
            180deg,
            rgba(15, 15, 18, 0.25) 0%,
            rgba(15, 15, 18, 0.86) 45%,
            rgba(15, 15, 18, 0.96) 100%
          );
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .cam.no-image .alert-scrim {
          height: 100%;
          justify-content: center;
          background: radial-gradient(
            circle at top left,
            color-mix(in srgb, var(--tile-accent) 18%, rgba(18, 18, 21, 0.95)),
            rgba(18, 18, 21, 0.98) 70%
          );
        }
        .alert-title {
          font-size: 12px;
          font-weight: 700;
          color: var(--ps-text);
          line-height: 1.25;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .alert-msg {
          font-size: 11px;
          color: #d1d5db;
          line-height: 1.3;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }

        .foot {
          position: relative;
          height: 24px;
          background: var(--ps-bg);
          border-top: 1px solid var(--ps-border);
          overflow: hidden;
          display: flex;
          align-items: center;
        }
        .foot-text {
          position: relative;
          z-index: 1;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 0 8px;
          font-size: 11px;
          line-height: 1;
        }
        .pct {
          font-weight: 700;
          color: var(--ps-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          min-width: 0;
          flex: 1;
        }
        .sub {
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          color: var(--ps-muted);
          white-space: nowrap;
          flex: none;
        }
      </style>
      <ha-card>${bodyHtml}</ha-card>`;

    this._bindEvents();
    this._renderModalPortal();
  }

  _renderTile(n) {
    const id = Number(n.id);
    const sev = this._severityInfo(n.severity);
    const blobUrl = this._blobUrls.get(id) || "";
    const hasImg = Boolean(n.has_image);
    const headName = n.printer_name || n.category || "Plastic Slinger";
    const occCount = Number(n.occurrence_count || 1);
    const relTime = this._formatRelativeTime(n.updated_at_ts || n.created_at_ts);
    const footLeft = n.file_name || n.category || n.event_type || "";

    return `
      <div class="tile ${sev.cls}"
           data-notification-tile-id="${id}"
           title="${esc(n.title || "")}">
        <div class="head">
          <div class="title-wrap">
            <span class="dot" aria-hidden="true"></span>
            <span class="name">${esc(headName)}</span>
            ${occCount > 1 ? `<span class="occ-badge">×${occCount}</span>` : ""}
          </div>
          <div class="head-right">
            <span class="status">${esc(sev.label)}</span>
            <button type="button"
                    class="dismiss"
                    data-dismiss-notification-id="${id}"
                    title="Dismiss alert"
                    aria-label="Dismiss ${esc(n.title || "alert")}">×</button>
          </div>
        </div>
        <div class="cam ${hasImg ? "has-image" : "no-image"}">
          ${
            hasImg
              ? `<img data-notification-id="${id}"
                      class="cam-img ${blobUrl ? "loaded" : ""}"
                      ${blobUrl ? `src="${esc(blobUrl)}"` : ""}
                      alt="${esc(n.title || "Notification image")}" />`
              : ""
          }
          <div class="alert-scrim">
            <div class="alert-title">${esc(n.title || "")}</div>
            <div class="alert-msg">${esc(n.message || "")}</div>
          </div>
        </div>
        <div class="foot">
          <div class="foot-text">
            <span class="pct">${esc(footLeft)}</span>
            <span class="sub">${esc(relTime)}</span>
          </div>
        </div>
      </div>`;
  }

  _renderModalPortal() {
    if (this._modalNotificationId == null) {
      this._destroyPortal();
      return;
    }
    const items = this._visibleNotifications();
    const n = items.find((x) => Number(x.id) === this._modalNotificationId) || null;
    if (!n) {
      this._closeModal(false);
      return;
    }
    const root = this._ensurePortal();
    const colors = this._statusColors();
    const sev = this._severityInfo(n.severity);
    const accent = colors[sev.key] || colors.printing;
    const id = Number(n.id);
    const blobUrl = this._blobUrls.get(id) || "";
    const occCount = Number(n.occurrence_count || 1);
    const relTime = this._formatRelativeTime(n.updated_at_ts || n.created_at_ts);

    const modalColorStyle = `--tile-accent: ${esc(accent)}; --glance-printing: ${esc(colors.printing)}; --glance-complete: ${esc(colors.complete)}; --glance-paused: ${esc(colors.paused)}; --glance-busy: ${esc(colors.busy)}; --glance-failed: ${esc(colors.failed)}`;
    root.innerHTML = `
      <style>${MODAL_STYLES}
        .notif-detail-body {
          padding: 12px 14px;
          background: var(--ps-bg);
          border-top: 1px solid var(--ps-border);
          border-bottom: 1px solid var(--ps-border);
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .notif-detail-title {
          font-size: 14px;
          font-weight: 800;
          color: var(--ps-text);
          line-height: 1.3;
        }
        .notif-detail-msg {
          font-size: 12.5px;
          color: #d1d5db;
          line-height: 1.45;
          white-space: pre-wrap;
        }
        .notif-meta-row {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: 4px;
        }
      </style>
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" style="${modalColorStyle}" role="dialog" aria-modal="true" aria-label="${esc(n.title || "Alert details")}">
          <div class="modal-head">
            <div class="modal-title-group">
              <span class="dot" aria-hidden="true"></span>
              <span class="modal-name">${esc(n.printer_name || n.category || "Plastic Slinger")}</span>
              ${n.machine_type ? `<span class="modal-badge">${esc(n.machine_type)}</span>` : ""}
              ${n.printer_group ? `<span class="modal-badge">${esc(n.printer_group)}</span>` : ""}
              ${occCount > 1 ? `<span class="modal-badge">×${occCount}</span>` : ""}
              <span class="status">${esc(sev.label)}</span>
            </div>
            <div class="modal-head-btns">
              ${
                this._config?.tap_url || n.action_url
                  ? `<button type="button" class="icon-btn" data-notif-modal-action="open-url" title="Open in Plastic Slinger" aria-label="Open in Plastic Slinger">↗</button>`
                  : ""
              }
              <button type="button" class="icon-btn" data-notif-modal-action="close" title="Close" aria-label="Close">×</button>
            </div>
          </div>

          ${
            n.has_image
              ? `<div class="cam">
                  <span class="cam-placeholder">${esc(n.printer_name || n.category || "Snapshot")}</span>
                  <img data-notification-id="${id}"
                       class="cam-img ${blobUrl ? "loaded" : ""}"
                       ${blobUrl ? `src="${esc(blobUrl)}"` : ""}
                       alt="${esc(n.title || "Notification image")}" />
                </div>`
              : ""
          }

          <div class="notif-detail-body">
            <div class="notif-detail-title">${esc(n.title || "")}</div>
            <div class="notif-detail-msg">${esc(n.message || "")}</div>
            <div class="notif-meta-row">
              ${n.category ? `<span class="modal-badge">${esc(n.category)}</span>` : ""}
              ${n.file_name ? `<span class="modal-badge">${esc(n.file_name)}</span>` : ""}
              ${relTime ? `<span class="modal-badge">${esc(relTime)}</span>` : ""}
            </div>
          </div>

          <div class="modal-deck">
            <div class="action-row">
              <button type="button" class="pill-btn ok" data-notif-modal-action="dismiss" ${this._modalBusy ? "disabled" : ""}>
                ✓ Dismiss Alert
              </button>
              <button type="button" class="pill-btn" data-notif-modal-action="close">
                Close
              </button>
            </div>
          </div>
        </div>
      </div>`;

    const backdrop = root.querySelector(".modal-backdrop[data-modal-backdrop]");
    if (backdrop) {
      backdrop.addEventListener("click", (ev) => {
        if (ev.target === backdrop) this._closeModal();
      });
    }
    for (const btn of root.querySelectorAll("[data-notif-modal-action]")) {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const act = btn.dataset.notifModalAction;
        if (act === "close") {
          this._closeModal();
        } else if (act === "dismiss") {
          this._dismissNotification(id);
        } else if (act === "open-url") {
          this._closeModal();
          this._openActionUrl(n);
        }
      });
    }
  }

  _bindEvents() {
    if (!this.shadowRoot) return;
    const clearBtn = this.shadowRoot.querySelector("button[data-clear-all]");
    if (clearBtn) {
      clearBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._dismissAllNotifications();
      });
    }
    for (const btn of this.shadowRoot.querySelectorAll("button[data-dismiss-notification-id]")) {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._dismissNotification(btn.dataset.dismissNotificationId);
      });
    }
    for (const tile of this.shadowRoot.querySelectorAll(".tile[data-notification-tile-id]")) {
      tile.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = Number(tile.dataset.notificationTileId);
        if (this._config?.tap_to_dismiss) {
          this._dismissNotification(id);
        } else {
          this._openModal(id);
        }
      });
    }
  }
}

if (!customElements.get("plastic-slinger-notifications-card")) {
  customElements.define("plastic-slinger-notifications-card", PlasticSlingerNotificationsCard);
}

class PlasticSlingerToMakeCard extends HTMLElement {
  constructor() {
    super();
    this._filter = "all";
    this._selectedShop = null;
    this._modalRowKey = null;
    this._portalHost = null;
    this._portalRoot = null;
    this._editMode = false;
    this._preview = false;
    this._isCollapsed = false;
    this._printerModal = new PlasticSlingerPrinterModalController({
      getHass: () => this._hass,
      getPrintersEntity: () => this._config?.printers_entity || "sensor.plastic_slinger_active_prints",
      getTapUrl: () => this._config?.tap_url || null,
      getStatusColors: () => this._statusColors(),
      onRenderNeeded: () => this._render(),
    });
    this._onKeyDown = (ev) => {
      if (ev.key === "Escape" && this._modalRowKey != null) {
        this._closeModal();
      }
    };
  }

  get editMode() {
    return this._editMode;
  }

  set editMode(value) {
    const next = Boolean(value);
    if (this._editMode !== next) {
      this._editMode = next;
      this._render();
    }
  }

  get preview() {
    return this._preview;
  }

  set preview(value) {
    const next = Boolean(value);
    if (this._preview !== next) {
      this._preview = next;
      this._render();
    }
  }

  setConfig(config) {
    const cols = Number(config?.columns ?? 1);
    const maxItems = Number(config?.max_items ?? 50);
    const rawFilter = String(config?.default_filter || "all").toLowerCase().trim();
    const defaultFilter =
      rawFilter === "printing" || rawFilter === "needs_print" ? rawFilter : "all";

    this._config = {
      entity: "sensor.plastic_slinger_to_make",
      printers_entity: "sensor.plastic_slinger_active_prints",
      tap_url: null,
      shop: null,
      show_header: true,
      show_empty: false,
      ...config,
      columns: cols === 2 ? 2 : 1,
      max_items: Number.isFinite(maxItems) ? Math.max(1, Math.min(200, maxItems)) : 50,
      default_filter: defaultFilter,
    };
    this._filter = defaultFilter;
    this._selectedShop = null;
    this._signature = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const stateObj = hass.states?.[this._config.entity];
    const printersObj = hass.states?.[this._config.printers_entity];
    const sig =
      (stateObj
        ? `${stateObj.state}|${stateObj.last_updated}|${JSON.stringify(stateObj.attributes?.rows ?? [])}|${JSON.stringify(stateObj.attributes?.status_colors ?? {})}`
        : "missing") +
      "||" +
      (printersObj
        ? `${printersObj.state}|${printersObj.last_updated}|${JSON.stringify(printersObj.attributes?.printers ?? [])}`
        : "no-printers");
    if (sig !== this._signature) {
      this._signature = sig;
      this._printerModal.clearOptimistic();
      if (this._modalRowKey != null) {
        const rows = this._allRows();
        if (!rows.some((r) => r.key === this._modalRowKey)) {
          this._closeModal(false);
        }
      }
      this._render();
    }
  }

  getCardSize() {
    const rows = this._filteredRows();
    if (!this._allRows().length) return this._config?.show_empty === true ? 1 : 0;
    const count = Math.max(1, rows.length);
    return Math.min(10, Math.ceil(count / (this._config?.columns || 1)) + 1);
  }

  getGridOptions() {
    const allRows = this._shopRows();
    if (!allRows.length && this._config?.show_empty !== true && !this._isEditOrPreview()) {
      return { columns: 12, rows: 0, min_rows: 0 };
    }
    return { columns: 12, rows: "auto" };
  }

  _isEditOrPreview() {
    if (this._editMode || this._preview) return true;
    try {
      if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("edit") === "1") {
        return true;
      }
      let el = this.parentElement;
      while (el) {
        const tag = el.tagName ? el.tagName.toUpperCase() : "";
        if (tag === "HUI-CARD-PREVIEW" || tag === "HUI-CARD-OPTIONS" || el.classList?.contains("edit-mode")) {
          return true;
        }
        el = el.parentElement || el.getRootNode?.()?.host || null;
      }
    } catch {}
    return false;
  }

  _setCollapsed(collapsed) {
    const prev = this._isCollapsed;
    this._isCollapsed = collapsed;
    const huiCard =
      this.closest?.("hui-card") ||
      (this.parentElement?.tagName?.toUpperCase() === "HUI-CARD" ? this.parentElement : null);
    if (collapsed) {
      this.style.display = "none";
      this.setAttribute("hidden", "");
      if (huiCard) {
        huiCard.style.display = "none";
        huiCard.setAttribute("hidden", "");
      }
    } else {
      this.style.display = "";
      this.removeAttribute("hidden");
      if (huiCard) {
        huiCard.style.display = "";
        huiCard.removeAttribute("hidden");
      }
    }
    if (prev !== collapsed && this.isConnected) {
      this.dispatchEvent(new CustomEvent("card-visibility-changed", { bubbles: true, composed: true }));
      this.dispatchEvent(new CustomEvent("iron-resize", { bubbles: true, composed: true }));
    }
  }

  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    document.addEventListener("keydown", this._onKeyDown);
    this._printerModal.connect();
    if (this._config) {
      this._render();
      this.dispatchEvent(new CustomEvent("card-visibility-changed", { bubbles: true, composed: true }));
    }
  }

  disconnectedCallback() {
    document.removeEventListener("keydown", this._onKeyDown);
    this._printerModal.disconnect();
    this._destroyPortal();
  }

  _ensurePortal() {
    if (this._portalRoot && this._portalHost?.isConnected) {
      return this._portalRoot;
    }
    this._destroyPortal();
    const host = document.createElement("div");
    host.setAttribute("data-ps-tomake-portal", "1");
    document.body.appendChild(host);
    this._portalHost = host;
    this._portalRoot = host.attachShadow({ mode: "open" });
    return this._portalRoot;
  }

  _destroyPortal() {
    if (this._portalHost) {
      try {
        this._portalHost.remove();
      } catch {}
    }
    this._portalHost = null;
    this._portalRoot = null;
  }

  _statusColors() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const printersObj = this._hass?.states?.[this._config?.printers_entity];
    const cc = stateObj?.attributes?.status_colors || printersObj?.attributes?.status_colors || {};
    const paused = cc.paused || DEFAULT_COLORS.paused;
    return {
      printing: cc.printing || DEFAULT_COLORS.printing,
      complete: cc.complete || DEFAULT_COLORS.complete,
      paused,
      busy: cc.busy || paused,
      failed: cc.failed || DEFAULT_COLORS.failed,
    };
  }

  _allRows() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const raw = stateObj?.attributes?.rows;
    return Array.isArray(raw) ? raw.filter(Boolean) : [];
  }

  _shops() {
    const stateObj = this._hass?.states?.[this._config?.entity];
    const raw = stateObj?.attributes?.shops;
    if (Array.isArray(raw) && raw.length) return raw;
    const map = new Map();
    for (const r of this._allRows()) {
      const sid = String(r.shop_id || "");
      const sname = String(r.shop_name || sid || "Shop");
      if (!map.has(sid)) {
        map.set(sid, { shop_id: sid, shop_name: sname, row_count: 0, units_left: 0 });
      }
      const entry = map.get(sid);
      entry.row_count += 1;
      entry.units_left += Number(r.effective_left ?? r.left ?? 0);
    }
    return [...map.values()].sort((a, b) => a.shop_name.localeCompare(b.shop_name));
  }

  _matchesShop(row, shopFilter) {
    if (!shopFilter) return true;
    const needle = String(shopFilter).trim().toLowerCase();
    if (!needle) return true;
    return (
      String(row.shop_id || "").toLowerCase() === needle ||
      String(row.shop_name || "").toLowerCase() === needle
    );
  }

  _shopRows() {
    const fixedShop = this._config?.shop;
    const activeShop = fixedShop || this._selectedShop;
    return this._allRows().filter((r) => this._matchesShop(r, activeShop));
  }

  _filteredRows() {
    const rows = this._shopRows();
    let out = rows;
    if (this._filter === "printing") {
      out = rows.filter((r) => Boolean(r.has_active_prints) || (Array.isArray(r.active_prints) && r.active_prints.length > 0));
    } else if (this._filter === "needs_print") {
      out = rows.filter((r) => {
        const needed = r.still_needed_units != null ? Number(r.still_needed_units) : Number(r.effective_left ?? r.left ?? 0);
        return needed > 0;
      });
    }
    return out.slice(0, this._config?.max_items || 50);
  }

  _hasPrinterInGlance(printerId) {
    const printersObj = this._hass?.states?.[this._config?.printers_entity];
    const printers = printersObj?.attributes?.printers;
    if (!Array.isArray(printers)) return false;
    return printers.some((p) => Number(p?.id) === Number(printerId));
  }

  _openRowModal(rowKey) {
    this._modalRowKey = String(rowKey);
    this._renderModalPortal();
  }

  _closeModal(shouldRender = true) {
    this._modalRowKey = null;
    this._destroyPortal();
    if (shouldRender) this._render();
  }

  _openTapUrl(row = null) {
    const raw = this._config?.tap_url;
    if (!raw || typeof raw !== "string") return;
    const url = raw
      .replace(/\{listing_id\}/g, String(row?.listing_id ?? ""))
      .replace(/\{row_key\}/g, String(row?.key ?? ""));
    if (url.startsWith("/")) {
      history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { composed: true }));
    } else {
      window.open(url, "_blank", "noopener");
    }
  }

  _buyerSummary(row) {
    const items = Array.isArray(row.items) ? row.items : [];
    const open = items.filter((i) => Number(i.effective_left ?? (i.quantity - i.made_quantity)) > 0);
    const list = open.length ? open : items;
    if (!list.length) return { primary: "", more: 0 };
    const first = list[0];
    const name = first.buyer_name || (first.receipt_id ? `Order ${first.receipt_id}` : "");
    return { primary: name, more: Math.max(0, list.length - 1) };
  }

  _renderActivePrintChip(ap, multiPart) {
    const status = String(ap.status || "printing").toLowerCase();
    const cls = status === "paused" ? "is-paused" : status === "waiting" ? "is-waiting" : "is-printing";
    const canControl = status !== "waiting" && this._hasPrinterInGlance(ap.printer_id);
    const partText = multiPart && ap.part_name ? ` · ${ap.part_name}` : "";
    const multText = Number(ap.units_per_print || 1) > 1 ? ` · ×${Number(ap.units_per_print)}` : "";
    const progText =
      status === "waiting"
        ? " · Queued"
        : ` · ${Math.max(0, Math.min(100, Number(ap.progress_percent ?? 0)))}%${ap.sub_text ? ` · ${ap.sub_text}` : ""}`;
    return `
      <button type="button"
              class="ap-chip ${cls} ${canControl ? "is-controllable" : ""}"
              data-open-printer-id="${Number(ap.printer_id)}"
              title="${esc(ap.printer_name || "")}${esc(partText)}${esc(progText)}${canControl ? " · Tap for printer controls" : ""}">
        <span class="ap-dot" aria-hidden="true"></span>
        <span class="ap-text">${esc(ap.printer_name || "")}${esc(partText)}${esc(multText)}${esc(progText)}</span>
      </button>`;
  }

  _renderRow(row, showShopName) {
    const left = Number(row.effective_left ?? row.left ?? 0);
    const qty = Number(row.quantity ?? left);
    const due = formatDue(row.ship_by_ts);
    const shipDate = formatShipByDate(row.ship_by_ts);
    const dueHtml = due
      ? `<span class="due-pill" style="--due-hue: ${due.hue}" title="${esc(due.full)}${shipDate ? ` · ${esc(shipDate)}` : ""}">${esc(due.short)}</span>`
      : `<span class="due-pill is-none">No date</span>`;
    const qtyText = left !== qty && qty > 1 ? `×${left}/${qty}` : `×${left}`;
    const qtyBadge = `<span class="qty-pill" title="${left} left of ${qty}">${esc(qtyText)}</span>`;

    const varsHtml = renderVariationPillsHtml(row.variations);
    const notesHtml = renderPersonalizationsHtml(row.personalizations, true);
    const activePrints = Array.isArray(row.active_prints) ? row.active_prints : [];
    const parts = Array.isArray(row.parts) ? row.parts : [];
    const multiPart = parts.length > 1 || new Set(activePrints.map((a) => a.part_id).filter(Boolean)).size > 1;
    const activeChipsHtml = activePrints.map((ap) => this._renderActivePrintChip(ap, multiPart)).join("");

    const completedParts = parts.filter((p) => Number(p.completed_unclaimed_count || 0) > 0 && Number(p.printing_count || 0) === 0);
    const completedBadgeHtml = completedParts
      .slice(0, 2)
      .map((p) => `<span class="done-part-pill">${esc(p.name)} ready</span>`)
      .join("");

    const statusTags = [];
    if (row.is_fully_printing) {
      statusTags.push(`<span class="state-pill is-printing">All printing</span>`);
    }
    if (!row.is_mapped && activePrints.length === 0) {
      statusTags.push(`<span class="state-pill">Unmapped</span>`);
    } else if (row.needs_temp_file) {
      statusTags.push(`<span class="state-pill is-warn">Needs file</span>`);
    }

    const { primary: buyer, more } = this._buyerSummary(row);
    const swatchStyle = renderColorSwatchStyle(row.resolved_colors);

    return `
      <div class="tm-row ${due?.overdue ? "is-overdue" : ""} ${activePrints.length ? "is-printing-row" : ""}"
           data-tm-row-key="${esc(row.key)}"
           title="${esc(row.title || row.short_title || "")}">
        <div class="tm-top">
          ${
            row.image_url
              ? `<img class="tm-thumb" src="${esc(row.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
              : `<div class="tm-thumb noimg"><span class="order-dot-lg" style="${esc(swatchStyle || "background: var(--ps-teal);")}"></span></div>`
          }
          <div class="tm-body">
            <div class="tm-head">
              <span class="tm-title">${esc(row.short_title || row.title || "Item")}</span>
              <div class="tm-head-badges">
                ${qtyBadge}
                ${dueHtml}
              </div>
            </div>
            ${varsHtml ? `<div class="order-vars">${varsHtml}</div>` : ""}
            ${notesHtml ? `<div class="order-notes">${notesHtml}</div>` : ""}
            ${
              activeChipsHtml || completedBadgeHtml || statusTags.length
                ? `<div class="tm-prints">${activeChipsHtml}${completedBadgeHtml}${statusTags.join("")}</div>`
                : ""
            }
            ${
              buyer || (showShopName && row.shop_name)
                ? `<div class="tm-foot">
                     <span class="tm-buyer">${esc(buyer)}${more > 0 ? `<span class="tm-more">+${more}</span>` : ""}</span>
                     ${showShopName && row.shop_name ? `<span class="tm-shop">${esc(row.shop_name)}</span>` : ""}
                   </div>`
                : ""
            }
          </div>
        </div>
      </div>`;
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    const stateObj = this._hass?.states?.[this._config.entity];
    const colors = this._statusColors();
    const shopRows = this._shopRows();
    const rows = this._filteredRows();
    const shops = this._shops();
    const cols = this._config.columns || 1;
    const showShopName = !this._config.shop && !this._selectedShop && shops.length > 1;

    if (this._allRows().length === 0 && this._config.show_empty !== true && !this._isEditOrPreview()) {
      this.shadowRoot.innerHTML = `<style>:host { display: none !important; margin: 0 !important; padding: 0 !important; height: 0 !important; min-height: 0 !important; border: 0 !important; }</style>`;
      this._destroyPortal();
      this._setCollapsed(true);
      return;
    }

    this._setCollapsed(false);

    const printingRowCount = shopRows.filter(
      (r) => Boolean(r.has_active_prints) || (Array.isArray(r.active_prints) && r.active_prints.length > 0)
    ).length;
    const needsPrintRowCount = shopRows.filter((r) => {
      const needed = r.still_needed_units != null ? Number(r.still_needed_units) : Number(r.effective_left ?? r.left ?? 0);
      return needed > 0;
    }).length;
    const totalUnitsLeft = shopRows.reduce((sum, r) => sum + Number(r.effective_left ?? r.left ?? 0), 0);
    const totalPrintingUnits = shopRows.reduce((sum, r) => sum + Number(r.printing_units ?? 0), 0);

    let headerHtml = "";
    if (this._config.show_header !== false && stateObj && stateObj.state !== "unavailable") {
      const shopSelectHtml =
        !this._config.shop && shops.length > 1
          ? `<select class="tm-shop-select" data-tm-shop-select aria-label="Filter by shop">
               <option value="" ${!this._selectedShop ? "selected" : ""}>All shops (${this._allRows().length})</option>
               ${shops
                 .map(
                   (s) =>
                     `<option value="${esc(s.shop_id)}" ${this._selectedShop === s.shop_id ? "selected" : ""}>${esc(s.shop_name)} (${Number(s.row_count ?? 0)})</option>`
                 )
                 .join("")}
             </select>`
          : "";

      headerHtml = `
        <div class="tm-header">
          <div class="tm-summary">
            <span class="tm-sum-pill"><b>${totalUnitsLeft}</b> unit${totalUnitsLeft === 1 ? "" : "s"} left</span>
            ${
              totalPrintingUnits > 0
                ? `<span class="tm-sum-pill is-printing"><span class="ap-dot"></span><b>${totalPrintingUnits}</b> printing</span>`
                : ""
            }
          </div>
          <div class="tm-controls">
            <div class="tm-filters" role="group" aria-label="Filter to-make items">
              <button type="button" class="tm-filter ${this._filter === "all" ? "is-active" : ""}" data-tm-filter="all">All (${shopRows.length})</button>
              <button type="button" class="tm-filter ${this._filter === "printing" ? "is-active" : ""}" data-tm-filter="printing">Printing (${printingRowCount})</button>
              <button type="button" class="tm-filter ${this._filter === "needs_print" ? "is-active" : ""}" data-tm-filter="needs_print">Needs print (${needsPrintRowCount})</button>
            </div>
            ${shopSelectHtml}
            ${
              this._config.tap_url
                ? `<button type="button" class="tm-open-btn" data-tm-open-url title="Open To make in Plastic Slinger" aria-label="Open To make in Plastic Slinger">↗</button>`
                : ""
            }
          </div>
        </div>`;
    }

    let bodyHtml = "";
    if (!stateObj) {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">Plastic Slinger To Make</span>
          <span class="empty-sub">Waiting for <code>${esc(this._config.entity)}</code>…</span>
        </div>`;
    } else if (stateObj.state === "unavailable") {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">Plastic Slinger unreachable</span>
          <span class="empty-sub">To-Make items will reappear automatically when the service responds.</span>
        </div>`;
    } else if (this._allRows().length === 0) {
      const conn = stateObj.attributes?.connection;
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">${conn === "Unavailable" ? "To-Make unavailable" : "Nothing to make"}</span>
          <span class="empty-sub">${
            conn === "Unavailable"
              ? "Enable File management and connect Etsy Shop Manager in Plastic Slinger."
              : "Every open order is made."
          }</span>
        </div>`;
    } else if (rows.length === 0) {
      bodyHtml = `
        <div class="empty">
          <span class="empty-title">No matching items</span>
          <span class="empty-sub">No rows match this filter.</span>
          <button type="button" class="tm-reset-btn" data-tm-reset>Show all</button>
        </div>`;
    } else {
      bodyHtml = `
        <div class="tm-grid cols-${cols}">
          ${rows.map((r) => this._renderRow(r, showShopName)).join("")}
        </div>`;
    }

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --glance-printing: ${esc(colors.printing)};
          --glance-complete: ${esc(colors.complete)};
          --glance-paused: ${esc(colors.paused)};
          --glance-busy: ${esc(colors.busy)};
          --glance-failed: ${esc(colors.failed)};
          --ps-teal: #14967f;
          --ps-teal-bright: #2dd4bf;
          --ps-bg: #18181b;
          --ps-surface: #202024;
          --ps-elevated: #28282d;
          --ps-border: #34343b;
          --ps-text: #f4f4f6;
          --ps-muted: #9ca3af;
          font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
        }
        ha-card {
          background: transparent;
          border: none;
          box-shadow: none;
          padding: 0;
          color: var(--ps-text);
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          padding: 14px 16px;
          border-radius: 10px;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
          text-align: center;
        }
        .empty-title {
          font-size: 13px;
          font-weight: 600;
          color: var(--ps-text);
        }
        .empty-sub {
          font-size: 11.5px;
          color: var(--ps-muted);
        }
        .tm-reset-btn {
          margin-top: 4px;
          padding: 4px 10px;
          border-radius: 7px;
          border: 1px solid var(--ps-border);
          background: var(--ps-elevated);
          color: var(--ps-text);
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .tm-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          padding: 7px 10px;
          border-radius: 10px;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
        }
        .tm-summary {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .tm-sum-pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 8px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 600;
          background: var(--ps-bg);
          border: 1px solid var(--ps-border);
          color: #e5e7eb;
        }
        .tm-sum-pill.is-printing {
          border-color: color-mix(in srgb, var(--glance-printing) 65%, var(--ps-border));
          background: color-mix(in srgb, var(--glance-printing) 16%, var(--ps-bg));
        }
        .tm-controls {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .tm-filters {
          display: inline-flex;
          align-items: center;
          border-radius: 8px;
          border: 1px solid var(--ps-border);
          background: var(--ps-bg);
          overflow: hidden;
        }
        .tm-filter {
          border: none;
          background: transparent;
          color: var(--ps-muted);
          font-size: 11px;
          font-weight: 600;
          padding: 4px 8px;
          cursor: pointer;
          white-space: nowrap;
        }
        .tm-filter:hover {
          color: var(--ps-text);
        }
        .tm-filter.is-active {
          background: var(--ps-elevated);
          color: var(--ps-text);
        }
        .tm-shop-select {
          height: 25px;
          padding: 0 6px;
          border-radius: 7px;
          border: 1px solid var(--ps-border);
          background: var(--ps-bg);
          color: var(--ps-text);
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
        }
        .tm-open-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 26px;
          height: 25px;
          border-radius: 7px;
          border: 1px solid var(--ps-border);
          background: var(--ps-bg);
          color: var(--ps-text);
          font-size: 12px;
          cursor: pointer;
        }
        .tm-open-btn:hover {
          background: var(--ps-elevated);
        }
        .tm-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 8px;
        }
        .tm-grid.cols-2 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        @media (max-width: 560px) {
          .tm-grid.cols-2 {
            grid-template-columns: minmax(0, 1fr);
          }
        }
        .tm-row {
          border-radius: 10px;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
          padding: 8px 10px;
          cursor: pointer;
          user-select: none;
          -webkit-tap-highlight-color: transparent;
          transition: border-color 0.15s ease, transform 0.12s ease;
        }
        .tm-row:hover {
          border-color: #4b5563;
        }
        .tm-row:active {
          transform: scale(0.992);
        }
        .tm-row.is-printing-row {
          border-color: color-mix(in srgb, var(--glance-printing) 55%, var(--ps-border));
        }
        .tm-row.is-overdue {
          border-left: 3px solid var(--glance-failed);
        }
        .tm-top {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          min-width: 0;
        }
        .tm-thumb {
          width: 48px;
          height: 48px;
          border-radius: 7px;
          object-fit: cover;
          background: var(--ps-bg);
          border: 1px solid var(--ps-border);
          flex: none;
        }
        .tm-thumb.noimg {
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .tm-body {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .tm-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 8px;
          min-width: 0;
        }
        .tm-title {
          font-size: 13px;
          font-weight: 700;
          color: var(--ps-text);
          line-height: 1.25;
          overflow-wrap: anywhere;
          min-width: 0;
        }
        .tm-head-badges {
          display: flex;
          align-items: center;
          gap: 4px;
          flex: none;
        }
        .qty-pill {
          display: inline-flex;
          align-items: center;
          padding: 1px 6px;
          border-radius: 5px;
          font-size: 10.5px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          background: var(--ps-bg);
          border: 1px solid var(--ps-border);
          color: var(--ps-text);
        }
        .tm-prints {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 5px;
          min-width: 0;
        }
        .ap-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 8px;
          border-radius: 999px;
          border: 1px solid color-mix(in srgb, var(--glance-printing) 65%, var(--ps-border));
          background: color-mix(in srgb, var(--glance-printing) 18%, var(--ps-bg));
          color: var(--ps-text);
          font-size: 10.5px;
          font-weight: 700;
          line-height: 1.3;
          max-width: 100%;
          cursor: pointer;
        }
        .ap-chip.is-paused {
          border-color: color-mix(in srgb, var(--glance-paused) 65%, var(--ps-border));
          background: color-mix(in srgb, var(--glance-paused) 18%, var(--ps-bg));
        }
        .ap-chip.is-waiting {
          border-color: var(--ps-border);
          background: var(--ps-bg);
          color: #d1d5db;
        }
        .ap-chip.is-controllable:hover {
          filter: brightness(1.12);
        }
        .ap-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex: none;
          background: var(--glance-printing);
          box-shadow: 0 0 5px var(--glance-printing);
        }
        .ap-chip.is-paused .ap-dot {
          background: var(--glance-paused);
          box-shadow: 0 0 5px var(--glance-paused);
        }
        .ap-chip.is-waiting .ap-dot {
          background: var(--ps-muted);
          box-shadow: none;
        }
        .ap-text {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          font-variant-numeric: tabular-nums;
        }
        .done-part-pill, .state-pill {
          display: inline-flex;
          align-items: center;
          padding: 2px 7px;
          border-radius: 999px;
          font-size: 10px;
          font-weight: 700;
          border: 1px solid var(--ps-border);
          background: var(--ps-bg);
          color: var(--ps-muted);
        }
        .done-part-pill {
          border-color: color-mix(in srgb, var(--glance-complete) 55%, var(--ps-border));
          background: color-mix(in srgb, var(--glance-complete) 16%, var(--ps-bg));
          color: color-mix(in srgb, var(--glance-complete) 40%, #fff);
        }
        .state-pill.is-printing {
          border-color: color-mix(in srgb, var(--glance-printing) 45%, var(--ps-border));
          color: color-mix(in srgb, var(--glance-printing) 35%, #fff);
        }
        .state-pill.is-warn {
          border-color: color-mix(in srgb, var(--glance-paused) 55%, var(--ps-border));
          color: color-mix(in srgb, var(--glance-paused) 45%, #fff);
        }
        .tm-foot {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 11px;
          color: var(--ps-muted);
          min-width: 0;
        }
        .tm-buyer {
          font-weight: 600;
          color: #d1d5db;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          min-width: 0;
        }
        .tm-more {
          margin-left: 4px;
          padding: 0 4px;
          border-radius: 4px;
          font-size: 10px;
          background: var(--ps-elevated);
          color: var(--ps-muted);
        }
        .tm-shop {
          font-size: 10.5px;
          color: var(--ps-muted);
          white-space: nowrap;
          flex: none;
        }
        ${ORDER_COLOR_STYLES}
      </style>
      <ha-card>${headerHtml}${bodyHtml}</ha-card>`;

    this._bindEvents();
    this._renderModalPortal();
    this._printerModal.syncState();
  }

  _renderModalPortal() {
    if (this._modalRowKey == null) {
      this._destroyPortal();
      return;
    }
    const row = this._allRows().find((r) => r.key === this._modalRowKey) || null;
    if (!row) {
      this._closeModal(false);
      return;
    }
    const root = this._ensurePortal();
    const colors = this._statusColors();
    const left = Number(row.effective_left ?? row.left ?? 0);
    const qty = Number(row.quantity ?? left);
    const due = formatDue(row.ship_by_ts);
    const shipDate = formatShipByDate(row.ship_by_ts);
    const varsHtml = renderVariationPillsHtml(row.variations);
    const notesHtml = renderPersonalizationsHtml(row.personalizations, false);
    const largeImg = upgradeListingImageUrl(row.image_url);

    const fileSets = Array.isArray(row.file_sets) ? row.file_sets : [];
    const partsSource = fileSets.length ? fileSets[0].parts || [] : Array.isArray(row.parts) ? row.parts : [];
    const multiPart = partsSource.length > 1;
    const partsHtml = partsSource.length
      ? partsSource
          .map((p) => {
            const pPrints = Array.isArray(p.active_prints) ? p.active_prints : [];
            const chips = pPrints.map((ap) => this._renderActivePrintChip(ap, false)).join("");
            const stats = [
              Number(p.printing_count || 0) > 0 ? `${p.printing_count} printing` : "",
              Number(p.completed_unclaimed_count || 0) > 0 ? `${p.completed_unclaimed_count} ready` : "",
              Number(p.still_needed_count || 0) > 0 ? `${p.still_needed_count} needed` : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return `
              <div class="tm-modal-part">
                <div class="tm-modal-part-head">
                  <span class="tm-modal-part-name">${esc(p.name || "Part")}</span>
                  <span class="tm-modal-part-stat">${esc(stats || "Covered")}</span>
                </div>
                ${p.problem ? `<div class="tm-modal-part-warn">${esc(p.problem)}</div>` : ""}
                ${chips ? `<div class="tm-prints">${chips}</div>` : ""}
              </div>`;
          })
          .join("")
      : (Array.isArray(row.active_prints) && row.active_prints.length
          ? `<div class="tm-prints">${row.active_prints.map((ap) => this._renderActivePrintChip(ap, multiPart)).join("")}</div>`
          : `<div class="tm-modal-muted">${row.is_mapped ? "No parts matched." : "No product mapping yet."}</div>`);

    const items = Array.isArray(row.items) ? row.items : [];
    const openItems = items.filter((i) => Number(i.effective_left ?? (i.quantity - i.made_quantity)) > 0);
    const itemsHtml = (openItems.length ? openItems : items)
      .map((it) => {
        const itLeft = Number(it.effective_left ?? (it.quantity - it.made_quantity));
        const itDue = formatDue(it.ship_by_ts);
        const itDate = formatShipByDate(it.ship_by_ts);
        return `
          <div class="tm-modal-order">
            <div class="tm-modal-order-left">
              <span class="tm-modal-order-buyer">${esc(it.buyer_name || `Order ${it.receipt_id}`)}</span>
              <span class="tm-modal-muted">Receipt #${esc(it.receipt_id)}${itDate ? ` · ${esc(itDate)}` : ""}</span>
            </div>
            <div class="tm-head-badges">
              <span class="qty-pill">×${itLeft}${it.quantity > 1 ? `/${it.quantity}` : ""}</span>
              ${itDue ? `<span class="due-pill" style="--due-hue: ${itDue.hue}">${esc(itDue.short)}</span>` : ""}
            </div>
          </div>`;
      })
      .join("");

    const accent = row.has_active_prints ? colors.printing : "#14967f";
    const modalColorStyle = `--tile-accent: ${esc(accent)}; --glance-printing: ${esc(colors.printing)}; --glance-complete: ${esc(colors.complete)}; --glance-paused: ${esc(colors.paused)}; --glance-busy: ${esc(colors.busy)}; --glance-failed: ${esc(colors.failed)}`;

    root.innerHTML = `
      <style>${MODAL_STYLES}
        .tm-modal-hero {
          display: flex;
          gap: 12px;
          padding: 12px;
          background: var(--ps-bg);
          border-bottom: 1px solid var(--ps-border);
          align-items: flex-start;
        }
        .tm-modal-img {
          width: 84px;
          height: 84px;
          border-radius: 9px;
          object-fit: cover;
          border: 1px solid var(--ps-border);
          background: var(--ps-surface);
          flex: none;
        }
        .tm-modal-hero-body {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .tm-modal-fulltitle {
          font-size: 13.5px;
          font-weight: 700;
          color: var(--ps-text);
          line-height: 1.3;
        }
        .tm-modal-badges {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          align-items: center;
        }
        .tm-modal-sec {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .tm-modal-sec-title {
          font-size: 10.5px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--ps-muted);
        }
        .tm-modal-part, .tm-modal-order {
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 8px 10px;
          border-radius: 8px;
          background: var(--ps-bg);
          border: 1px solid var(--ps-border);
        }
        .tm-modal-order {
          flex-direction: row;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .tm-modal-order-left {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }
        .tm-modal-order-buyer {
          font-size: 12.5px;
          font-weight: 700;
          color: var(--ps-text);
        }
        .tm-modal-part-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .tm-modal-part-name {
          font-size: 12.5px;
          font-weight: 700;
          color: var(--ps-text);
        }
        .tm-modal-part-stat {
          font-size: 11px;
          font-weight: 600;
          color: var(--ps-muted);
        }
        .tm-modal-part-warn {
          font-size: 11px;
          color: var(--glance-paused);
        }
        .tm-modal-muted {
          font-size: 11.5px;
          color: var(--ps-muted);
        }
        .tm-prints {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
        }
        .ap-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 9px;
          border-radius: 999px;
          border: 1px solid color-mix(in srgb, var(--glance-printing) 65%, var(--ps-border));
          background: color-mix(in srgb, var(--glance-printing) 18%, var(--ps-surface));
          color: var(--ps-text);
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
        }
        .ap-chip.is-paused {
          border-color: color-mix(in srgb, var(--glance-paused) 65%, var(--ps-border));
          background: color-mix(in srgb, var(--glance-paused) 18%, var(--ps-surface));
        }
        .ap-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--glance-printing);
        }
        .ap-chip.is-paused .ap-dot {
          background: var(--glance-paused);
        }
        .qty-pill {
          display: inline-flex;
          align-items: center;
          padding: 1px 6px;
          border-radius: 5px;
          font-size: 10.5px;
          font-weight: 800;
          background: var(--ps-surface);
          border: 1px solid var(--ps-border);
          color: var(--ps-text);
        }
        .tm-head-badges {
          display: flex;
          align-items: center;
          gap: 5px;
          flex: none;
        }
      </style>
      <div class="modal-backdrop" data-modal-backdrop="1">
        <div class="modal-card" style="${modalColorStyle}" role="dialog" aria-modal="true" aria-label="${esc(row.short_title || row.title || "To-Make details")}">
          <div class="modal-head">
            <div class="modal-title-group">
              <span class="dot" aria-hidden="true"></span>
              <span class="modal-name">${esc(row.short_title || row.title || "To Make")}</span>
              ${row.shop_name ? `<span class="modal-badge">${esc(row.shop_name)}</span>` : ""}
              ${due ? `<span class="due-pill" style="--due-hue: ${due.hue}">${esc(due.full)}</span>` : ""}
            </div>
            <div class="modal-head-btns">
              ${
                this._config?.tap_url
                  ? `<button type="button" class="icon-btn" data-tm-modal-action="open-url" title="Open in Plastic Slinger" aria-label="Open in Plastic Slinger">↗</button>`
                  : ""
              }
              <button type="button" class="icon-btn" data-tm-modal-action="close" title="Close" aria-label="Close">×</button>
            </div>
          </div>

          <div class="tm-modal-hero">
            ${
              largeImg
                ? `<img class="tm-modal-img" src="${esc(largeImg)}" alt="" referrerpolicy="no-referrer" />`
                : ""
            }
            <div class="tm-modal-hero-body">
              <div class="tm-modal-fulltitle">${esc(row.title || "")}</div>
              <div class="tm-modal-badges">
                <span class="modal-badge">${left} left${qty > 1 ? ` of ${qty}` : ""}</span>
                ${row.sku ? `<span class="modal-badge">${esc(row.sku)}</span>` : ""}
                ${shipDate ? `<span class="modal-badge">Ship by ${esc(shipDate)}</span>` : ""}
              </div>
              ${varsHtml ? `<div class="order-vars">${varsHtml}</div>` : ""}
            </div>
          </div>

          <div class="modal-deck">
            ${notesHtml ? `<div class="tm-modal-sec"><div class="tm-modal-sec-title">Personalization</div><div class="order-notes">${notesHtml}</div></div>` : ""}
            <div class="tm-modal-sec">
              <div class="tm-modal-sec-title">Parts &amp; Print Status</div>
              ${partsHtml}
            </div>
            ${
              itemsHtml
                ? `<div class="tm-modal-sec">
                     <div class="tm-modal-sec-title">Open Orders</div>
                     ${itemsHtml}
                   </div>`
                : ""
            }
          </div>
        </div>
      </div>`;

    const backdrop = root.querySelector(".modal-backdrop[data-modal-backdrop]");
    if (backdrop) {
      backdrop.addEventListener("click", (ev) => {
        if (ev.target === backdrop) this._closeModal();
      });
    }
    for (const btn of root.querySelectorAll("[data-tm-modal-action]")) {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const act = btn.dataset.tmModalAction;
        if (act === "close") {
          this._closeModal();
        } else if (act === "open-url") {
          this._closeModal();
          this._openTapUrl(row);
        }
      });
    }
    for (const chip of root.querySelectorAll("button[data-open-printer-id]")) {
      chip.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const pid = Number(chip.dataset.openPrinterId);
        if (this._hasPrinterInGlance(pid)) {
          this._closeModal();
          this._printerModal.open(pid);
        }
      });
    }
  }

  _bindEvents() {
    if (!this.shadowRoot) return;
    for (const btn of this.shadowRoot.querySelectorAll("button[data-tm-filter]")) {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._filter = btn.dataset.tmFilter || "all";
        this._render();
      });
    }
    const shopSel = this.shadowRoot.querySelector("select[data-tm-shop-select]");
    if (shopSel) {
      shopSel.addEventListener("change", (ev) => {
        this._selectedShop = ev.target.value || null;
        this._render();
      });
    }
    const resetBtn = this.shadowRoot.querySelector("button[data-tm-reset]");
    if (resetBtn) {
      resetBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        this._filter = "all";
        this._selectedShop = null;
        this._render();
      });
    }
    const openBtn = this.shadowRoot.querySelector("button[data-tm-open-url]");
    if (openBtn) {
      openBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        this._openTapUrl(null);
      });
    }
    for (const chip of this.shadowRoot.querySelectorAll("button[data-open-printer-id]")) {
      chip.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const pid = Number(chip.dataset.openPrinterId);
        if (this._hasPrinterInGlance(pid)) {
          this._printerModal.open(pid);
        } else {
          const rowEl = chip.closest("[data-tm-row-key]");
          if (rowEl?.dataset?.tmRowKey) {
            this._openRowModal(rowEl.dataset.tmRowKey);
          }
        }
      });
    }
    for (const rowEl of this.shadowRoot.querySelectorAll(".tm-row[data-tm-row-key]")) {
      rowEl.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._openRowModal(rowEl.dataset.tmRowKey);
      });
    }
  }
}

if (!customElements.get("plastic-slinger-to-make-card")) {
  customElements.define("plastic-slinger-to-make-card", PlasticSlingerToMakeCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "plastic-slinger-glance-card")) {
  window.customCards.push({
    type: "plastic-slinger-glance-card",
    name: "Plastic Slinger Glance Card",
    description:
      "Compact 2xX 16:9 active-print camera glance grid with native printer control modal, status colors, To-Make order strip, and click-to-dismiss.",
    preview: true,
  });
}
if (!window.customCards.some((c) => c.type === "plastic-slinger-notifications-card")) {
  window.customCards.push({
    type: "plastic-slinger-notifications-card",
    name: "Plastic Slinger Notifications Card",
    description:
      "Visual farm alert tiles styled to match the glance card with camera/PrintGuard snapshots, severity filtering, detail modal, and click-to-dismiss.",
    preview: true,
  });
}
if (!window.customCards.some((c) => c.type === "plastic-slinger-to-make-card")) {
  window.customCards.push({
    type: "plastic-slinger-to-make-card",
    name: "Plastic Slinger To Make Card",
    description:
      "Compact To-Make order queue sorted by ship-by urgency with live active print chips, color pills, detail modal, and zero-height auto-collapse.",
    preview: true,
  });
}
