# Catalog sources — provenance, coverage, verification

`standalone/catalog.json` is a pointer index: it records **where** public CAD component
libraries live, not the geometry itself. RigForge hosts no models and ships no
third-party geometry. Each entry is a plain object:

```json
{
  "name": "TraceParts",
  "url": "https://www.traceparts.com/en",
  "category": "General",
  "tags": ["multi-vendor", "component library"],
  "formats": ["STEP", "IGES"],
  "access": "Free account required for downloads"
}
```

- `category` is one of `Mechanical`, `Electrical`, `Electronics`, `Automation`, `General`.
- `tags` and `formats` are plain strings, lower-noise, for filtering and search.
- `access` states the known restriction, otherwise `Check provider terms`. It is not a
  licence statement.

## Provenance

- Compiled 2026-12-11 from public web sources only. No credentials, no paid accounts, no
  scraping behind a login, no downloads of geometry.
- Candidate lists were seeded from known worldwide supplier portals and then checked with
  HTTP requests (`curl -sL`, desktop browser user agent, 15 s timeout) against the exact
  URL stored in the JSON.
- The repeat check on 2026-12-11 returned 78 HTTP 200 responses, 28 HTTP 403,
  two HTTP 429 and one HTTP 302. The last 31 addresses need manual confirmation.
  A successful response alone does not establish download availability.
- `item24.com` briefly returned 404 on one pass and 200 on the next with a different UA;
  it is recorded at its canonical root.

## Coverage

| Category | Entries | What it covers |
| --- | --- | --- |
| General | 13 | Multi-vendor portals, 3DEXPERIENCE, BIM, public model repositories |
| Mechanical | 24 | Fasteners, bearings, linear motion, motors, pneumatics hardware, optomechanics, extrusion, enclosures |
| Automation | 28 | PLCs, sensors, drives, grippers, industrial and collaborative robots, pneumatics |
| Electrical | 23 | MCBs and switchgear, DIN rail, terminal blocks, cables, enclosures, EPLAN data |
| Electronics | 21 | Connectors, passives, EDA footprints/symbols, 3D packages, distributors, KiCad and maker repos |

Examples include TraceParts, 3Dfindit, 3D ContentCentral,
McMaster-Carr, MISUMI, igus, vendor libraries across Siemens/ABB/Schneider/Eaton/Legrand/
Hager/CHINT/LS, electronics portals (SnapEDA/SnapMagic, Ultra Librarian, Component Search
Engine, PCB Libraries, Mouser, Digi-Key, LCSC, JLCPCB, Octopart) and 3DEXPERIENCE
(platform plus Marketplace).

## Coverage limits

- **Vendor-portal granularity, not per-SKU.** For MCBs the index points at the
  manufacturer's CAD/download channel (e.g. Schneider Acti9, Siemens SENTRON, ABB S200,
  Eaton xPole, Legrand DX3, Hager MBN, CHINT NB1, LS BK) rather than one URL per breaker.
  Product-level URLs churn and often sit behind a configurator, so a stable portal root is
  the honest pointer.
- **Formats are advertised capability, not a verified per-part list.** A portal tagged
  `STEP` may not offer STEP for every catalogue item; per-part format menus vary by supplier
  and by part family.
- **Access is best-effort.** "Free account required" and "paid tiers" reflect what the
  provider publicly states. Whether a specific download needs approval, a VAT number or a
  distributor relationship is not tested here. Anything unknown is `Check provider terms`.
- **No licence claims.** No entry asserts that a model is free to redistribute, only how it
  is accessed. Redistribution terms live with each provider and must be read there.
- **Bot-blocked entries were not content-verified.** Their landing pages could not be read
  from this environment, so their descriptions rely on public knowledge of the portal, not
  on a fetched page.
- **Regional portals.** Some suppliers run per-country sites with different catalogues
  (MISUMI, RS, Farnell/Newark, Würth). The URL stored is the global or primary English
  entry point; local catalogues may differ.
- **3DEXPERIENCE is gated.** The platform and Marketplace require an account and most
  design apps are paid. Treat those entries as discovery pointers, not download sources.
- **BIM/architecture entries** (BIMobject, CADdetails, Polantis) are included for breadth
  but are building-product oriented, not machine design.
- No pricing, stock, lead time or distributor availability is recorded. Live pricing stays
  in the existing LCSC path in the engine.

## Re-verifying

Any entry can be re-checked without credentials:

```sh
jq -r '.[].url' standalone/catalog.json |
  xargs -P 16 -I{} sh -c 'echo "$(curl -sL -o /dev/null --max-time 15 \
    -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/121.0 Safari/537.36" \
    -w "%{http_code}" "{}") {}"'
```

Treat 403/429 as unverified. Add a source only after its URL resolves
to a real portal page, and write `access` from the provider's own wording — never infer a
licence from the fact that a file downloads.

## Studio distribution

The build combines the 109 portal pointers with two Schneider Electric references in [components.json](../standalone/components.json). The [Acti9 catalog](https://download.se.com/files?p_Doc_Ref=Acti-9-Catalogue-EN&p_File_Name=Acti-9-Miniature-Circuit-Breaker-Catalogue.pdf&p_enDocType=Catalog#page=39) informed the illustrative breaker envelope. Confirm the supplier drawing for the exact order code.

The gzip file contains one JSON array. Each row adds a classification object with model version, suggested label and confidence. A filter accepts either the reviewed discipline or the predicted one. Search never needs an API key.

To refresh suggestions, set TYPESAFE_API_KEY in the build environment and run `python3 tools/classify-catalog.py`, review the changes to [labels.json](../standalone/labels.json), then run `npm run build`. This optional step sends public names, tags and formats to [TypeSafe Jev](https://api.typesafe.ai/redoc). It sends no design, supplier file or user query. Provider links and access conditions can change.
