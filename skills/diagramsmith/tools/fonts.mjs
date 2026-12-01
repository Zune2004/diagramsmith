// Excalidraw embeds a glyph SUBSET of each font in every exported SVG, under the same family name
// ("Excalifont", ...). When several SVGs share one page those subsets collide (the last rule wins and
// glyphs go missing). hoistFonts() renames the fonts and returns all @font-face rules once so the page can
// declare them globally.
//
// Without `carriers` every distinct subset gets its own family name (correct, but one font file per SVG).
// With `carriers` - SVGs exported from a scene that contains EVERY character the document uses, one scene per
// font - each family is declared once and every SVG simply points at it. That is what keeps a page with
// 150 pre-rendered variants small.

const STYLE = /<style class="style-fonts">([\s\S]*?)<\/style>/;
const BLOCK = /@font-face\s*\{[^}]*\}/g;
const FAMILY = /font-family:\s*([^;]+);/;
const familyOf = (block) => (block.match(FAMILY) || [])[1]?.trim().replace(/^["']|["']$/g, "");
const blocksOf = (svg) => { const m = svg.match(STYLE); return m ? m[1].match(BLOCK) || [] : []; };

export function hoistFonts(svgs, carriers = []) {
  const shared = new Map();                 // family -> unique name, from the carriers
  const names = new Map();                  // @font-face text -> unique family name (per-SVG fallback)
  const css = [];
  let n = 0;
  for (const c of carriers) {
    for (const block of blocksOf(c)) {
      const fam = familyOf(block);
      if (!fam || shared.has(fam)) continue;
      const name = `${fam.replace(/\s+/g, "")}-${++n}`;
      shared.set(fam, name);
      css.push(block.replace(FAMILY, `font-family: ${name};`));
    }
  }
  const out = svgs.map((svg) => {
    let body = svg.replace(STYLE, "");
    for (const block of blocksOf(svg)) {
      const fam = familyOf(block);
      if (!fam) continue;
      let name = shared.get(fam);
      if (!name) {
        name = names.get(block);
        if (!name) {
          name = `${fam.replace(/\s+/g, "")}-${++n}`;
          names.set(block, name);
          css.push(block.replace(FAMILY, `font-family: ${name};`));
        }
      }
      body = body.split(`font-family="${fam}`).join(`font-family="${name}`);   // the attribute starts with the family
    }
    return body;
  });
  return { svgs: out, css: css.join("\n") };
}
