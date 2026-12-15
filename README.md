# XUnity.AutoTranslator (YumeShelf Add-on)

Multi-variant Unity shim add-on for YumeShelf bundling [BepInEx](https://github.com/BepInEx/BepInEx) and [XUnity.AutoTranslator](https://github.com/bbepis/XUnity.AutoTranslator) across all four Windows Unity targets:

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

## Building Locally

```bash
node scripts/build-bundle.mjs
```
