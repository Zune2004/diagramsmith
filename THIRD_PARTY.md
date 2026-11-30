# Third-Party Notices and Licenses

This project incorporates and interacts with open-source third-party software and typefaces.

---

### Runtime and Tool Dependencies

1. **@dagrejs/dagre**
   - License: MIT License
   - Usage: Graph layout algorithm for node positioning and edge routing.

2. **@excalidraw/utils**
   - License: MIT License
   - Copyright (c) Excalidraw contributors
   - Usage: SVG and canvas export generation.
   - Note: This project is an independent toolkit and is not affiliated with or endorsed by Excalidraw.

3. **@mermaid-js/mermaid-cli**
   - License: MIT License
   - Copyright (c) Mermaid contributors
   - Usage: Local Mermaid diagram rendering to SVG and PNG.

4. **puppeteer / puppeteer-core**
   - License: Apache License 2.0
   - Copyright (c) Google Inc.
   - Usage: Headless Chromium automation for SVG/PNG rendering and interactive viewer self-tests.

---

### Embedded Fonts

The interactive and exported diagrams embed subsetted web fonts to maintain visual styling offline across operating systems:

1. **Excalifont**
   - Typeface used in the `sketch` and `mono` presets.
   - Source: Excalidraw project.
   - License: SIL Open Font License 1.1 / MIT.

2. **Nunito**
   - Typeface used in the `clean`, `midnight`, and `corporate` presets.
   - Designed by Vernon Adams.
   - License: SIL Open Font License 1.1.

3. **Cascadia Code**
   - Typeface used for monospace linework and code labels in the `blueprint` preset.
   - Copyright (c) Microsoft Corporation.
   - License: SIL Open Font License 1.1.

4. **Comic Shanns**
   - Monospace handwriting typeface used in `code` font mode.
   - Created by Shannon Miwa.
   - License: MIT License.
