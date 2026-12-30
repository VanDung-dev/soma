# Vietnamese and English anatomy names

`anatomy-terminology.json` is a display glossary keyed by the **exact source name**. Each entry has separate `vi` and `en` names. Vietnamese is the default in the tree, search results, hover labels and information panel; English appears underneath. Latin remains a separate field from the original metadata. Search accepts all three, including Vietnamese without diacritics and Vietnamese or English laterality.

The Vietnamese labels are project-authored drafts, including expanded names for repeated anatomical parts. They have not received an independent medical terminology review. They are not an official Vietnamese edition of [FIPAT Terminologia Anatomica](https://ifaa.net/committees/anatomical-terminology-fipat/fipat-ifaa-terminologies/). FIPAT's Latin terminology and English equivalents are reference nomenclature; a valid UI mapping does not establish anatomical accuracy.

The English display field follows the source wording, with surrounding whitespace, technical attachment suffixes such as `.e1`, outer variant parentheses and root numbering removed where applicable. This does not correct the source's anatomical claims or numbering. For example, liver segment labels retain the source's stated position and segment number even when these need review. The raw English name, object name, Latin, structure IDs, hierarchy, model files and Wikipedia mappings remain unchanged. Wikipedia article content still uses the existing English links.

## Coverage and unresolved source labels

The glossary covers **3,660 of 3,666 distinct source names** across the model inventory and catalog, and **3,866 of 3,874 model structures**. It also translates the metadata-only `Bonus collection` label. Two source labels, `????????` and `?x`, name nothing. They show as an unnamed cardiac vein and an unnamed artery of the head, after their source collections, until someone identifies the vessels. Six source labels remain untranslated because their identity or intended wording needs source inspection:

- `Insertions of adductor hallucis brevis`
- `Insertions of coracoradialis muscle`
- `Lat_Fis-ant-Horizont`
- `Lat_Fis-ant-Vertical`
- `Lat_Fis-post`
- `Sulcus interm_prim-Jensen`

These labels, and any new names added by a later model import, fall back to the original name. The app never creates a translation by matching a substring or translating unknown anatomical names at runtime.

## Detailed model names

Detailed models do not use this glossary. Soma shows their names and descriptions exactly as the pack supplies them, in both interface languages.

Detailed models are private. Names that exist only in a pack, their grouping into body regions and their tissue classes stay in that model's `soma.json`, which is packed with the model and never committed. See [Content tools](../README.md#content-tools).

## Editing and reuse

Update `vi` to refine a draft translation; retain the exact JSON key so its source identity stays stable. `en` is the international/source display name, not an identifier. Check the actual structure and its Latin field when correcting ambiguous terms. The model importer writes the source names to the bundled model metadata. The glossary is maintained separately.

[`crates/content/src/data.rs`](../crates/content/src/data.rs) pairs Vietnamese and English display names and adds laterality. The language selector in Settings chooses the primary label while preserving source metadata and reference keys. User-interface strings are loaded from `ui-translations.json`; those translations remain drafts and can be refined without changing anatomy source data.

Run `npm test`, `npm run check`, and `npm run build` after editing. The glossary test checks source keys, nonempty bilingual fields, fallback behavior, source immutability and at least 99% model coverage. The search/browser checks verify that Vietnamese, English and Latin identify the same model structure. These checks validate software behavior, not the medical correctness of the translations.
