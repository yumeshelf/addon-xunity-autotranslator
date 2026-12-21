# XUnity.AutoTranslator Wrapper

Unity add-on for YumeShelf bundling [BepInEx](https://github.com/BepInEx/BepInEx) and [XUnity.AutoTranslator](https://github.com/bbepis/XUnity.AutoTranslator) across all four Windows Unity targets:

- `mono-x64`
- `mono-x86`
- `il2cpp-x64`
- `il2cpp-x86`

## Configuration

Per-game settings in YumeShelf's Add-ons UI populate `BepInEx/config/AutoTranslatorConfig.ini`:

- `endpoint` (default: `GoogleTranslateV2`)
- `targetLanguage` (default: `en`)
- `fromLanguage` (default: `ja`)

User translation dictionaries under `BepInEx/Translation/**` are preserved across game sessions.

## Deployment & Managed Items

Requires YumeShelf `>= 3.2.0`. BepInEx and XUnity.AutoTranslator remain deployed across game sessions by default (`cleanOnExitDefault: false`).

YumeShelf's **Items** tab exposes three categories for inspection and independent deletion:

- **Cached Translations** (`BepInEx/Translation`)
- **Logs & Cache** (`BepInEx/LogOutput.log`, `BepInEx/cache`)
- **Deployed BepInEx Files** (BepInEx and XUnity.AutoTranslator shim files deployed into the game directory)

## Building Locally

```bash
node scripts/build-bundle.mjs
```
