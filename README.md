# Plastic Slinger Glance Card

A Lovelace card for the [Plastic Slinger Home Assistant integration](https://github.com/TopHATTwaffle/Plastic-Slinger-HA):
renders a compact **2-column 16:9 camera glance grid** of active, paused, busy, recently completed, and failed 3D prints with a
built-in **native printer control modal** (Pause, Resume, Cancel, Chamber Light, Auto-Unload, and 2D bed-map Skip Part),
without iframes or Ingress session cookies.

## Features

- **Works locally and remotely (Mobile Companion App / Nabu Casa / Cloudflare):** camera snapshots are fetched via
  `hass.fetchWithAuth('/api/plastic_slinger/snapshot/<id>')` into object URLs, so they load everywhere Home Assistant
  works.
- **Tap a printing or paused tile for native printer controls:** opens a popup modal right inside Home Assistant with:
  - Enlarged 16:9 camera feed (refreshing every 2 seconds while open) with live Nozzle / Bed / Chamber temperature pills and layer progress.
  - **To-Make order strip & modal banner:** when a printer is printing (or holding a completed/failed) a tracked To-Make order, tiles show a slim order strip below the camera (`short_title`, part name, multiplier, buyer, and ship-by urgency), and the modal displays the full listing thumbnail, colored variation pills, personalization notes, buyer, and ship-by time (`show_to_make: true` by default).
  - **Pause / Resume** and **Cancel** (with inline confirmation so stray taps never interrupt a print).
  - **Chamber Light** toggle button (`💡`) in the modal header when supported.
  - **Skip Part** (`EXCLUDE_OBJECT`) drawer with an interactive top-down **2D SVG bed map** and parts list for Klipper/Moonraker prints.
  - **Auto-Unload** toggle (`Don't unload` → `Unload once` → `Always unload`) for Moonraker printers with an unload macro.
- **Status accent colors & sort order from Plastic Slinger:** automatically uses the **Printing**, **Complete**,
  **Paused**, and **Failed** colors (with **Busy** tiles, modal status controls/banners, and notification alerts all following those configured status colors) and **Default / Completion Time** sort order configured in Plastic Slinger under
  **Settings → Printer status colors & active prints glance**.
- **Held completed prints & powered-off frames:** completed prints stay on the card until tapped (or `×` is clicked) to
  call `plastic_slinger.dismiss_print`. When a completed printer has been powered off at its smart plug, its last
  captured camera frame stays displayed with a `Last frame · Off` badge and stops re-polling.
- **Visibility-aware:** pauses snapshot polling while the browser tab or companion app is in the background.

## Install

### HACS (recommended)

1. HACS → **⋮** (top right) → **Custom repositories**.
2. Add `https://github.com/TopHATTwaffle/Plastic-Slinger-HA-Card` with category **Dashboard**.
3. Install **Plastic Slinger Glance Card** — HACS registers the frontend resource automatically.

### Manual

Copy `plastic-slinger-glance-card.js` into your Home Assistant `config/www/` folder and add `/local/plastic-slinger-glance-card.js`
as a **JavaScript Module** under **Settings → Dashboards → ⋮ → Resources**.

## Usage

### Minimal

```yaml
type: custom:plastic-slinger-glance-card
```

### All options (`custom:plastic-slinger-glance-card`)

```yaml
type: custom:plastic-slinger-glance-card
entity: sensor.plastic_slinger_active_prints
snapshot_interval: 5
columns: 2
show_empty: true
```

| Option | Default | Description |
| :--- | :--- | :--- |
| `entity` | `sensor.plastic_slinger_active_prints` | The Active prints sensor from the `plastic_slinger` integration. |
| `snapshot_interval` | `5` | Seconds between camera snapshot refreshes while the dashboard is visible (`2`–`60`). |
| `columns` | `2` | Grid columns (`1` or `2`). |
| `show_empty` | `true` | When `false`, hides the card completely when no printers are active or held. |
| `show_to_make` | `true` | Shows the slim To-Make order strip on printer tiles tied to a tracked To-Make order. |
| `tap_url` | *(none)* | Optional path or URL to open from the modal header `↗` button (supports `{printer_id}`). |

---

## Notifications Card (`custom:plastic-slinger-notifications-card`)

Included in the same `plastic-slinger-glance-card.js` bundle: renders active visual alerts from `sensor.plastic_slinger_notifications` using the exact same dark zinc-slate 16:9 tile design, status accent colors, authenticated image loading (`/api/plastic_slinger/notification_image/<id>`), and popup detail modal.

### Minimal

```yaml
type: custom:plastic-slinger-notifications-card
```

### All options (`custom:plastic-slinger-notifications-card`)

```yaml
type: custom:plastic-slinger-notifications-card
entity: sensor.plastic_slinger_notifications
columns: 2
max_items: 20
severity:
  - warning
  - critical
show_header: true
show_empty: false
tap_to_dismiss: false
```

| Option | Default | Description |
| :--- | :--- | :--- |
| `entity` | `sensor.plastic_slinger_notifications` | The Notifications sensor from the `plastic_slinger` integration. |
| `columns` | `2` | Grid columns (`1` or `2`). |
| `max_items` | `20` | Maximum number of active notification tiles to display (`1`–`200`). |
| `severity` | *(all)* | Optional filter list or comma-separated string (`info`, `success`, `warning`, `critical`). |
| `show_header` | `true` | Shows a top summary bar with active/critical/warning counts and a **Clear all** button when notifications are present. |
| `show_empty` | `false` | By default (`false`), collapses the card and its `<hui-card>` container to zero vertical space unless there is an active notification (stays visible while editing the dashboard). Set to `true` to always show an empty-state placeholder. |
| `tap_to_dismiss` | `false` | When `true`, tapping a tile dismisses it immediately instead of opening the detail modal. |
| `tap_url` | *(none)* | Optional path or URL to open from the detail modal `↗` button (supports `{printer_id}` and `{notification_id}`). |

---

## To Make Card (`custom:plastic-slinger-to-make-card`)

Included in the same `plastic-slinger-glance-card.js` bundle: renders your open Etsy To-Make queue from `sensor.plastic_slinger_to_make` sorted by ship-by urgency, with listing thumbnails, colored variation & personalization pills, live active print chips (tapping an active printer chip opens the native printer control modal), quick filters (`All` / `Printing` / `Needs print` + shop filter), detail modal, and zero-height auto-collapse when empty.

### Minimal

```yaml
type: custom:plastic-slinger-to-make-card
```

### All options (`custom:plastic-slinger-to-make-card`)

```yaml
type: custom:plastic-slinger-to-make-card
entity: sensor.plastic_slinger_to_make
printers_entity: sensor.plastic_slinger_active_prints
columns: 1
max_items: 50
default_filter: all
show_header: true
show_empty: false
```

| Option | Default | Description |
| :--- | :--- | :--- |
| `entity` | `sensor.plastic_slinger_to_make` | The To make sensor from the `plastic_slinger` integration. |
| `printers_entity` | `sensor.plastic_slinger_active_prints` | Active prints sensor used when tapping an active printer chip to open the live printer control modal. |
| `columns` | `1` | List columns (`1` or `2`). |
| `max_items` | `50` | Maximum number of To-Make rows to display (`1`–`200`). |
| `shop` | *(all)* | Optional shop ID or shop name to filter rows to a single shop. |
| `default_filter` | `all` | Initial filter tab (`all`, `printing`, or `needs_print`). |
| `show_header` | `true` | Shows the summary bar (`units left`, `printing`), filter tabs, and shop picker (when multiple shops exist). |
| `show_empty` | `false` | By default (`false`), collapses the card and its `<hui-card>` container to zero vertical space when nothing needs to be made (stays visible while editing the dashboard). Set to `true` to always show an empty-state placeholder. |
| `tap_url` | *(none)* | Optional path or URL to open from the header or detail modal `↗` button (supports `{listing_id}` and `{row_key}`). |
