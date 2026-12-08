// Platform artwork rules. Every number carries a source. Sizes are pixels (width x height).
// "verified" is the date these numbers were last checked against the listed source.
const MB = 1024 * 1024;

export const PLATFORMS = {
  merch_on_demand: {
    name: "Amazon Merch on Demand",
    formats: ["png"],
    maxFileBytes: 25 * MB,
    hardMinPx: { width: 485, height: 485 },
    transparency: "required for apparel (a solid background prints as a box)",
    colorMode: "RGB, 8 bits per channel (Amazon converts to CMYK)",
    products: {
      standard_tshirt: { recommended: { width: 4500, height: 5400 }, note: "15 x 18 in at 300 DPI. Recommended working size, no longer an exact-size gate." },
    },
    defaultProduct: "standard_tshirt",
    tips: [
      "Any PNG above 485 x 485 px is accepted; the editor scales it to each product, but never scales up past 100%.",
      "Trim the empty transparent margin: Merch's centering tools measure the bounds of the file.",
      "Keep the file under 25 MB.",
    ],
    sources: [
      "https://merch.amazon.com/resource (Best Practices > Artwork, sign-in required)",
      "https://peliex.com/merch-by-amazon-image-requirements",
      "https://peliex.com/blog/merch-dropped-the-4500x5400-rule",
    ],
    verified: "2026-12-06",
  },
  redbubble: {
    name: "Redbubble",
    formats: ["png", "jpeg"],
    maxFileBytes: 300 * MB,
    maxSidePx: 13500,
    transparency: "recommended for apparel (without alpha, a white background prints as ink)",
    colorMode: "RGB",
    products: {
      graphic_tshirt: { min: { width: 3873, height: 4814 } },
      premium_tshirt: { min: { width: 2875, height: 3900 } },
      other_apparel: { min: { width: 2400, height: 3200 } },
      womens_sleeveless_top: { min: { width: 3870, height: 4280 } },
      cotton_tote: { min: { width: 2400, height: 3200 } },
      sticker_large: { min: { width: 1700, height: 1700 } },
      sticker_extra_large: { min: { width: 2800, height: 2800 } },
      standard_mug: { min: { width: 2700, height: 1120 } },
      throw_pillow: { min: { width: 3225, height: 3225 } },
      phone_case: { min: { width: 1187, height: 1852 } },
      poster_art_board_square: { min: { width: 3060, height: 3060 } },
    },
    defaultProduct: "graphic_tshirt",
    tips: [
      "Minimums are per product; a file below a product's minimum cannot enable that product.",
      "Low resolution only produces a warning, so check sizes yourself before enabling large products.",
    ],
    sources: [
      "https://help.redbubble.com/hc/en-us/articles/202270679",
      "https://peliex.com/redbubble-image-requirements",
    ],
    verified: "2026-12-06",
  },
  printful: {
    name: "Printful",
    formats: ["png", "jpeg", "pdf"],
    maxFileBytes: 200 * MB,
    maxSidePx: 20000,
    minDpiOverPrintArea: 150,
    transparency: "recommended for apparel",
    colorMode: "RGB (sRGB)",
    products: {
      dtg_tshirt_15x18: { printAreaIn: { width: 15, height: 18 }, min: { width: 2250, height: 2700 }, recommended: { width: 4500, height: 5400 }, note: "Common DTG print area. Check each product's File Guidelines tab." },
    },
    defaultProduct: "dtg_tshirt_15x18",
    tips: [
      "Printful sets print areas per product; 150 DPI over the print area is the floor, 300 DPI is the target.",
      "The same file prints larger on bigger garment sizes, so leave headroom above the minimum.",
    ],
    sources: [
      "https://help.printful.com (How should I prepare my print file for the best results?)",
      "https://peliex.com/printful-image-requirements",
    ],
    verified: "2026-12-06",
  },
  teepublic: {
    name: "TeePublic",
    formats: ["png"],
    maxFileBytes: null,
    transparency: "required (transparent PNG)",
    colorMode: "RGB",
    measureVisibleArtwork: true,
    products: {
      any_product: { min: { width: 1500, height: 1995 }, note: "Measured on the visible design, not counting outer transparent pixels." },
      all_products: { min: { width: 5000, height: 5500 }, note: "Needed to enable every product." },
    },
    defaultProduct: "any_product",
    tips: ["TeePublic measures the design without its outer transparent margin."],
    sources: ["https://teepublic.zendesk.com/hc/en-us/articles/4409831531031-Designing-for-Specific-Product-Dimensions"],
    verified: "2026-12-06",
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS);

export function getSpecs(platform, product) {
  if (!platform) {
    return PLATFORM_IDS.map((id) => ({ id, name: PLATFORMS[id].name, products: Object.keys(PLATFORMS[id].products) }));
  }
  const p = PLATFORMS[platform];
  if (!p) throw new Error(`Unknown platform "${platform}". Use one of: ${PLATFORM_IDS.join(", ")}`);
  if (product && !p.products[product]) throw new Error(`Unknown product "${product}" for ${platform}. Use one of: ${Object.keys(p.products).join(", ")}`);
  const out = { id: platform, ...p };
  if (product) out.products = { [product]: p.products[product] };
  return out;
}
