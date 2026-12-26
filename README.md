# xSilkroad Hybrid Calculator

Static Chinese STR/INT build calculator with six separate results: normal attack, physical skill, nuke, normal + imbue, physical skill + imbue, and nuke + imbue. Critical ranges double only the physical component before core truncation.

The first screen holds only level, weapon, STR/INT distribution, physical skill and imbue, next to one large result. Your own extra stats and attack power, the full list of six results, Advanced Settings and the build comparison open on demand.

The UI starts with a Lv80 plain-bow build, database-backed starter skills and a Lv74 thief as the target; the headline is the average non-critical hit (5,842 at full STR, 6,486 at 1:1, 8,313 at full INT). Attack power is automatic by default: the best plain +0 weapon for the level (`weapon-data.js`, degrees 1-8, up to Lv72) combined with the build's STR/INT and weapon mastery. Typing C-screen ranges replaces it, and "Back to automatic" restores it. The target is chosen by name from `monster-data.js` (field monsters and uniques, levels 1-80), which fills its level, defense and absorption; it follows the character level until one is picked, and "Another target" opens the fields for manual values. Learned mastery **levels** are in Advanced Settings and must not exceed character level; zero means no learned mastery. Changing the normal-attack mastery preserves manual equipment, skill and stat entries.

Normal descriptors are Bicheon sword/blade 60%, Heuksal spear/glaive 117%, Pacheon bow 84%. Physical skills and nukes use their own rates. The default historical imbue mapping uses the attacking normal/physical skill rate and applies elemental mastery to magical AP plus imbue AP. The alternative recovered secondary caller requires explicit descriptor secondary percentages; see [the adapter specification](docs/HYBRID_FORMULA.md).

Automatic and weapon-tooltip modes estimate AP from weapon values and reinforcement and compare Full STR / Your Build / Full INT. Character-displayed-AP mode accepts the selected build's AP directly; other builds cannot be predicted from that AP alone, so their comparisons are unavailable. Physical displayed AP is never mastered twice. Magical AP in this adapter is the base before the selected elemental mastery.

[Recovered binary formula](docs/DAMAGE_FORMULA.md) · [Validation and known differences](docs/VALIDATION.md)

## Verification

- `npm test` (or `node --test tests/*.cjs`): core, hybrid and live-game regressions.
- `npm run build`: script syntax checks; there is no generated bundle.
- `npm install` then `npm run test:ui`: Playwright end-to-end test with installed Chrome. Set `BROWSER_CHANNEL=msedge` to use Edge. Screenshots are written to the system temporary directory, or `UI_ARTIFACT_DIR` when specified.

The runtime has no package dependencies. Serve this directory over HTTP: skill catalogues and non-English language packs use relative fetches. Browser tests cover all six results, manual data preservation, mastery validation, reset, localization and mobile overflow.

## Languages and skill names

Use the header language selector for English, Turkish, Arabic, Persian, Vietnamese, Thai, Indonesian, Russian, Brazilian Portuguese, Spanish, German, French, Polish, Romanian, Korean or Simplified Chinese. The first visit follows the browser language, with English as the fallback; your choice is saved locally. Arabic and Persian support RTL. Language changes preserve build inputs and calculation results.

UI translations are separate from sourced game names. Exact client text is available for English, Vietnamese and Korean; other languages use clearly marked English names. Unverified names retain their DB codes. [Community evidence, naming provenance, limitations and translation maintenance](docs/LOCALIZATION.md) documents why each language is included without claiming unsupported country popularity. Edit `locales/*.json`; run `npm run i18n:sync` after changing English messages.

## Publication

Review the working branch/PR before merging. The existing main branch may publish GitHub Pages; this implementation does not merge or deploy automatically.
