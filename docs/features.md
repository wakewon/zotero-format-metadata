# Features and Rules

This page outlines the rules supported (or planned) by this plugin. The purpose is to ensure the **existence, correctness, and accuracy** of all items and fields in a Zotero library.

Unlike traditional linting tools, this plugin focuses on **direct fixes**. There is no "warn-only" mode for most rules.

⚠️ Please note: due to technical limitations, the plugin can never fully replace human review. After automatic corrections, you should still carefully check each field for accuracy.

## Item-Level Rules

### No Duplicate Items (`no-item-duplication`)

Warns with a popup when an imported item duplicates an existing one in the library.

### Correct Item Type (`no-article-webpage`, `no-journal-preprint`)

- If an item is imported as `Webpage` but the URL points to a major journal publisher, it is likely that the Zotero Connector was not ready and misclassified the item. A warning popup is shown.
- If the item type is `journalArticle` but the `url` contains `arxiv`, the item is probably a preprint and should be changed to `preprint`.

_Todo:_ Automatically resolve identifiers from URLs and enforce metadata updates.

## Title Rules

### Require Title (`require-title`) _(planned)_

If the title is missing, try to retrieve it via DOI. Otherwise, show an error.

### Require Sentence Case (`require-title-sentence-case`, `require-shortTitle-sentence-case`)

Zotero recommends storing titles in **Sentence case**, which makes it easier for CSL styles to apply “Title Case” transformations [^sentenceCase].

Zotero 7 has built-in sentence casing with exceptions, but this plugin extends it with better handling for chemical formulas, country names, and proper nouns.

[^sentenceCase]: <https://www.zotero.org/support/kb/sentence_casing>

Sentence casing preserves symbols such as `A*` and `D∗`. Language exclusions match regional tags written with dashes or underscores. User-defined terms are applied last, including for excluded languages.

An existing short title may be a translation or an acronym. Cleanup leaves it in place and autofill only runs on an empty field. The separate short-title casing rule still follows the title preferences.

### Rich Text in Titles

Zotero’s bibliography rich text requires raw HTML tags (see [^rich_text_bibliography]), which is not user-friendly. While Zotero has promised visual rich text editing, it has not materialized after years.

This plugin provides a toolbar and shortcuts to insert tags for **superscript, subscript, bold, italics, and nocase** formatting.

[^rich_text_bibliography]: <https://www.zotero.org/support/kb/rich_text_bibliography>

- **Shortcuts**
  - Superscript: `Ctrl` + `Shift` + `+`
  - Subscript: `Ctrl` + `=`
  - Bold: `Ctrl` + `B`
  - Italic: `Ctrl` + `I`
  - Nocase: `Ctrl` + `N`

- **Toolbar**
  A floating toolbar appears when editing the title field. It can be disabled in preferences.

- **Preview**
  A preview of the title rich text is available when editing the title field.

### `correct-title-chemical-formula`

Automatically corrects chemical formulae in titles. Supports Charge Number (e.g. `Co2+` -> `Co<sup>2+</sup>`) and Stoichiometric Number (e.g. `Cu2O` → `Cu<sub>2</sub>O`)

## Author Rules

### Require Authors (`require-creators`) _(planned)_

For `journalArticle`, authors must exist.
If missing, they are retrieved via DOI or title; otherwise, an error is shown.

### Correct Author Case (`correct-creators-case`)

Capitalizes uniformly upper- or lowercase parts of personal names. The case and punctuation rules preserve single-field names such as institutions. Mixed-case spellings such as `McCue` survive a correction to the other part of the name.

### Correct Full Author Names (`correct-creators-full`) _(planned)_

- If initials or abbreviations are found, query full names.
- For Chinese names, hyphenated pinyin (e.g., `Zhang Jian-Bei`) is supported, but an option can remove hyphens.
- For abbreviated names with `.` (e.g., `J.`), attempt to expand to full names.

### Correct Chinese Name Pinyin (`correct-creators-pinyin`)

Converts names such as `Zhang Jianbei` → `Zhang Jian Bei`.

This helps generate correct CSL abbreviations (`Zhang J. B.`).

## Language Rules

### Require Language (`require-language`)

CSL styles rely on the language field for localization (e.g., mixing _et al._ with“等”).
By default, a valid two-letter language code or a tag such as `de-DE` or `zh_Hant` is kept. When the language is missing or unrecognized, the rule infers it from a nonempty title. Disable the check for existing codes to run detection again.

By default, only **Simplified Chinese** and **English** are detected. You can disable the restriction or add other [ISO 639-1 codes].

[ISO 639-1 codes]: https://github.com/komodojp/tinyld/blob/develop/docs/langs.md

## Journal Rules

### Correct Journal Title (`correct-publication-title`)

1. Unifies journal names to their official form.

   For example, `Applied Catalysis B-environmental` → `Applied Catalysis B: Environmental`.

2. Converts all-uppercase journal names to **capitalized words**, while keeping special words (e.g., acronyms) uppercase.

### Require ISO4 Abbreviation (`require-journal-abbr`)

Uses a built-in dataset (JabRef + Woodward Library) to look up journal abbreviations.

- If missing, infers abbreviation from the bundled [ISSN LTWA list](https://www.issn.org/services/online-services/access-to-the-ltwa/) per ISO 4, fully offline.
- If still missing, defaults to full journal title (can be disabled).

### No Leading Zeros (`no-issue-extra-zeros`, `no-volume-extra-zeros`)

Removes leading zeros in volume and issue numbers. A trailing zero in a range start is preserved.

### Check Page Numbers (`no-pages-extra-zeros`, `correct-pages-range`)

Both checks are off by default. If enabled, they only report ranges starting at zero, empty fields and ranges with a missing endpoint. Their existing preference keys still work. A range such as `400-410`, an article number like `0351` and a single page such as `19` are preserved. PDF length cannot establish the final page or distinguish an article number from a page.

### Correct Page Connector (`correct-pages-connector`)

The separate connector rule still replaces `~` with `-` and `+` with `,`.

## Thesis Rules

### Require University Place (`require-university-place`)

For `thesis` items, fills in the university’s location automatically (based on built-in data).

This is GB/T 7714-2015 formatting requirements [^gb7714].

[^gb7714]: <http://www.cessp.org.cn/a258.html>

### Correct Thesis Type (`correct-thesis-type`)

Ensures full dissertation type names are set: `硕士学位论文`, `博士学位论文`, `Master thesis`, or `Doctoral dissertation`.

### Correct University Pronunciation (`correct-university-pronunciation`)

Normalizes university names.

For example, in Chinese entries, replaces half-width parentheses `()` with full-width ones `（）`.

## Book Rules

### Correct Edition/Volume Numeral (`correct-edition-numeral`)

Automatically normalizes the `edition` and `volume` field for books:

- Converts English ordinal words, numeric ordinals, Roman numerals, and Chinese ordinals to numbers.
- Converts incomplete names to full forms (`修订` → `修订版`, `Revised` → `Revised Edition`).
- Removes trailing `"ed."` or `"edition"`.

**Example**:

| Original        | Normalized |
| --------------- | ---------- |
| `first edition` | `1`        |
| `2nd ed.`       | `2`        |
| `III`           | `3`        |
| `第一版`        | `1`        |
| `修订`          | `修订版`   |

## Identifier Rules

### Require DOI (`require-doi`)

For `journalArticle`, DOI must exist.

If missing, attempt to retrieve it.

### No DOI Prefix (`no-doi-prefix`)

Removes URL prefixes like `https://doi.org/` and stores only the DOI string.

### Correct DOI to long form (`correct-doi-long`)

If DOI is short form (e.g. `10/p6kd`), converts it to long form (e.g. `10.1016/j.fuel.2022.126104`).

### Tool: Get Short DOI (`tool-get-short-doi`)

Retrieves short DOI from the DOI, and stores it in the `extra.short-doi` field.

## Other Field Rules

### Correct Date Format (`correct-date-format`)

Ensures ISO format: `YYYY-MM-DD`.

Example: `2023-01-01`.

## Check Pages by DOI (`tool-check-pages`)

Select journal articles or conference papers and choose **Check pages by DOI** from the Linter item menu. This manual tool sends the DOI field to [Crossref](https://api.crossref.org/) and [OpenAlex](https://developers.openalex.org/) over HTTPS. It sends no titles, item URLs, attachment contents or credentials. It does not run on import or during standard linting. Missing, unsupported or recognized preprint DOIs are skipped.

The results window lists differences and incomplete checks. It shows local pages alongside Crossref's page and article number and OpenAlex's first and last pages. The tool compares text, including significant zeros. It ignores dash variants in page ranges. A lone first page needs a matching Crossref article number. Identical, complete comparisons produce no warning.

Each batch shares requests for repeated DOIs and pauses a source if it returns HTTP 429 or 503. A missing or mismatched DOI invalidates the response. No items are written. Even two agreeing sources can describe an early online version, so check the publisher's final issue before editing.

## Metadata Update Tool (`tool-update-metadata`)

This separate command uses the existing metadata services and no longer starts standard linting afterward. New settings default to filling empty fields and keeping the item type. Previously saved options still apply. With an expected DOI, records must return a matching DOI. An empty list from a service cannot erase existing authors.

To convert a preprint to a published record, select **all fields** and allow item type changes. Check the published DOI and type before using this option. The all-fields mode can overwrite existing data, including pagination. Use the read-only comparison above when investigating differences.
