// Listing text checks for print-on-demand marketplaces.
export const LISTING_RULES = {
  merch_on_demand: {
    name: "Amazon Merch on Demand",
    fields: { brand: 50, title: 60, bullet1: 256, bullet2: 256, description: 2000 },
    required: ["brand", "title"],
    sources: [
      "https://merch.amazon.com (FAQ: What can I include on my detail page?, Content Policy, Guide to Merch Product Quality; sign-in required)",
      "https://podly.co/tools/merch-listing-checker/",
    ],
    verified: "2026-12-06",
  },
  etsy: {
    name: "Etsy",
    fields: { title: 140, description: 102400 },
    maxTags: 13,
    maxTagLength: 20,
    required: ["title"],
    sources: [
      "https://help.etsy.com/hc/en-us/articles/115015628707-How-to-Create-a-Listing",
      "https://help.etsy.com/hc/en-us/articles/360000336307-How-to-Use-Tags-to-Get-Found-in-Search",
    ],
    verified: "2026-12-06",
  },
};

// Well-known marks that print-on-demand marketplaces routinely remove. Not exhaustive:
// a clean result never means a phrase is free to use.
export const FAMOUS_MARKS = [
  "disney", "pixar", "marvel", "avengers", "star wars", "jedi", "harry potter", "hogwarts", "pokemon", "pokémon", "nintendo", "mario",
  "zelda", "minecraft", "fortnite", "roblox", "barbie", "hot wheels", "lego", "hello kitty", "sanrio", "peanuts", "snoopy", "grinch",
  "dr. seuss", "dr seuss", "sesame street", "looney tunes", "scooby doo", "spongebob", "paw patrol", "bluey", "care bears", "my little pony",
  "transformers", "gi joe", "teenage mutant ninja turtles", "batman", "superman", "spider-man", "spiderman", "dc comics", "game of thrones",
  "stranger things", "yellowstone", "friends tv", "the office", "taylor swift", "swiftie", "beatles", "grateful dead", "nfl", "nba", "mlb",
  "nhl", "ncaa", "mls", "super bowl", "superbowl", "march madness", "final four", "world series", "stanley cup", "olympic", "olympics",
  "nike", "just do it", "adidas", "puma", "under armour", "coca-cola", "coke", "pepsi", "starbucks", "mcdonald's", "budweiser", "jack daniel's",
  "harley-davidson", "harley davidson", "john deere", "jeep", "ford", "chevy", "chevrolet", "tesla", "ferrari", "porsche", "nasa", "pony express",
  "apple hill", "route 66", "iphone", "google", "youtube", "tiktok", "instagram", "facebook", "netflix", "playstation", "xbox",
];

const RULES = [
  { id: "contact_info", level: "fail", re: /\b(https?:\/\/|www\.)\S+|\b[\w.+-]+@[\w-]+\.[\w.]+\b|\b\S+\.(com|net|org|shop|store|co)\b|\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/i, msg: "Contact details, emails, URLs or phone numbers are not allowed." },
  { id: "reviews", level: "fail", re: /\b(reviews?|5[- ]stars?|five[- ]stars?|testimonials?|rate us|leave a review)\b/i, msg: "Reviews, quotes or requests for reviews are not allowed." },
  { id: "shipping", level: "fail", re: /\b(shipping|ships (fast|free|today)|fast delivery|free delivery|delivered|fulfil+ment|fulfilled by|amazon prime|prime eligible)\b/i, msg: "Shipping or fulfilment details (including Prime) are not allowed." },
  { id: "amazon", level: "fail", re: /\bamazon\b/i, msg: "Do not reference Amazon in the listing." },
  { id: "charity", level: "fail", re: /\b(proceeds|donat(e|ed|es|ion|ions|ing)|charity|charities|a portion of|portion of (the )?sales|profits go)\b/i, msg: "Promises that proceeds go to a cause are not allowed." },
  { id: "suggested_use", level: "fail", re: /\b(gifts?|present for|perfect for|great for|ideal for|stocking stuffer)\b/i, msg: "Suggested use such as \"gift\" is not allowed. Name the theme instead (\"Christmas cat\", not \"Christmas gift\")." },
  { id: "promotional", level: "fail", re: /\b(best[- ]?sellers?|best[- ]?selling|#1|number one seller|top[- ]rated|limited time|on sale|discount(ed)?|free gift|free shipping|buy now|hurry|bestseller)\b/i, msg: "Promotional phrases are not allowed." },
  { id: "quality_claims", level: "fail", re: /\b(high[- ]quality|premium quality|best quality|super soft|soft fabric|100% cotton|cotton|polyester|true to size|machine wash(able)?|durable print|won't fade|fade[- ]resistant|vibrant print)\b/i, msg: "Describe the design, not the garment: fabric, fit, sizing and print-quality claims are not allowed." },
  { id: "official_claim", level: "fail", re: /\b(official(ly)? licensed|official merch|licensed product|authentic merchandise)\b/i, msg: "Do not claim official or licensed status." },
  { id: "print_effects", level: "warn", re: /\b(neon|metallic|glitter|glow(s|ing)?( in the dark)?|foil|embroidered|embroidery|wood(en)?|leather|sequin|holographic|3d print)\b/i, msg: "Words implying special print effects or materials are not allowed unless they describe the drawing itself (a neon sign in the art is fine)." },
  { id: "html", level: "fail", re: /<\/?[a-z][^>]*>/i, msg: "HTML tags are not allowed." },
];

const EMOJI = /\p{Extended_Pictographic}/u;
const STOP = new Set("a an the and or of for to in on with your my our is it this that be by at from as are i you me we he she they".split(" "));

export function checkListing(platform, fields = {}) {
  const rules = LISTING_RULES[platform];
  if (!rules) throw new Error(`Unknown platform "${platform}". Use one of: ${Object.keys(LISTING_RULES).join(", ")}`);
  const issues = [];
  const counts = {};
  const add = (level, field, rule, message, match) => issues.push({ level, field, rule, message, ...(match ? { match } : {}) });

  for (const f of rules.required) if (!fields[f] || !String(fields[f]).trim()) add("fail", f, "required", `${f} is required.`);
  for (const [f, max] of Object.entries(rules.fields)) {
    const v = fields[f];
    if (v == null || v === "") continue;
    const len = [...String(v)].length;
    counts[f] = { length: len, limit: max };
    if (len > max) add("fail", f, "length", `${f} is ${len} characters; the limit is ${max}.`);
  }
  for (const f of Object.keys(fields)) if (!(f in rules.fields) && f !== "tags") add("info", f, "unknown_field", `${rules.name} has no "${f}" field; it was ignored.`);

  if (platform === "etsy" && fields.tags) {
    const tags = Array.isArray(fields.tags) ? fields.tags : String(fields.tags).split(",");
    const clean = tags.map((t) => String(t).trim()).filter(Boolean);
    counts.tags = { count: clean.length, limit: rules.maxTags };
    if (clean.length > rules.maxTags) add("fail", "tags", "tag_count", `${clean.length} tags; Etsy allows ${rules.maxTags}.`);
    if (clean.length < rules.maxTags) add("info", "tags", "tag_count", `Only ${clean.length} of ${rules.maxTags} tags used; every unused tag is a missed search phrase.`);
    for (const t of clean) if ([...t].length > rules.maxTagLength) add("fail", "tags", "tag_length", `Tag "${t}" is ${[...t].length} characters; the limit is ${rules.maxTagLength}.`);
    const seen = new Set();
    for (const t of clean) { const k = t.toLowerCase(); if (seen.has(k)) add("warn", "tags", "duplicate_tag", `Tag "${t}" is repeated.`); seen.add(k); }
  }

  const textFields = Object.entries(fields).filter(([k, v]) => k in rules.fields && typeof v === "string" && v.trim());
  if (platform === "merch_on_demand") {
    for (const [f, v] of textFields) {
      for (const r of RULES) {
        const m = v.match(r.re);
        if (m) add(r.level, f, r.id, r.msg, m[0]);
      }
    }
    const title = String(fields.title || "");
    if (/\b(t-?shirts?|tees?|shirts?|hoodies?|sweatshirts?)\b/i.test(title)) add("warn", "title", "product_words", "Merch best practice: you pick the product type in the form, so words like \"T-Shirt\" waste title characters.");
  }
  for (const [f, v] of textFields) {
    if (EMOJI.test(v)) add("warn", f, "emoji", "Emoji are likely to be stripped or rejected; use plain text.");
    const caps = v.split(/\s+/).filter((w) => w.length > 2 && /[A-Z]/.test(w) && w === w.toUpperCase() && /^[A-Z'-]+$/.test(w));
    if (caps.length > 2) add("warn", f, "all_caps", `${caps.length} words in ALL CAPS read as shouting; use title case.`, caps.slice(0, 5).join(" "));
    const words = v.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
    const freq = {};
    for (const w of words) if (!STOP.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1;
    const stuffed = Object.entries(freq).filter(([, n]) => n >= (f === "title" || f === "brand" ? 2 : 4)).map(([w, n]) => `${w} x${n}`);
    if (stuffed.length) add(f === "title" ? "warn" : "info", f, "repetition", `Repeated words can read as keyword stuffing: ${stuffed.join(", ")}.`);
    if (f.startsWith("bullet") && (v.match(/,/g) || []).length >= 7) add("warn", f, "keyword_list", "This bullet reads like a keyword list; write one or two real sentences.");
  }

  const allText = [...textFields.map(([, v]) => v), ...(Array.isArray(fields.tags) ? fields.tags : [])].join(" \n ").toLowerCase();
  const marks = FAMOUS_MARKS.filter((m) => new RegExp(`(^|[^\\p{L}\\p{N}])${m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(allText));
  const AMBIGUOUS = new Set(["ford", "mario", "coke", "jeep", "tesla", "olympic", "route 66", "yellowstone", "apple hill", "mls", "the office", "google", "pony express"]);
  for (const m of marks) add(AMBIGUOUS.has(m) ? "warn" : "fail", "any", "trademark_risk", AMBIGUOUS.has(m) ? `"${m}" is a registered mark in some classes. Check it at https://tmsearch.uspto.gov before using it.` : `"${m}" is a well-known trademark or franchise name. Remove it unless you own it or have a licence.`, m);

  const fails = issues.filter((i) => i.level === "fail").length;
  const warns = issues.filter((i) => i.level === "warn").length;
  return {
    platform, platformName: rules.name,
    status: fails ? "fail" : warns ? "warn" : "pass",
    summary: { fail: fails, warn: warns, info: issues.filter((i) => i.level === "info").length },
    counts, issues,
    trademarkNote: "This screens for famous names and policy phrases only. It is not a trademark clearance. Search every key phrase at https://tmsearch.uspto.gov before publishing, and look for live registrations in Class 25 (clothing).",
    sources: rules.sources, verified: rules.verified,
  };
}

export function etsyFees({ item_price, shipping_price = 0, sales_tax = 0, quantity = 1, production_cost = 0, offsite_ads_rate = 0 }) {
  if (!(item_price > 0)) throw new Error("item_price must be a positive number (USD).");
  const listing = 0.2 * quantity;
  const itemTotal = item_price * quantity;
  const transaction = 0.065 * (itemTotal + shipping_price);
  const processing = 0.03 * (itemTotal + shipping_price + sales_tax) + 0.25;
  const offsite = offsite_ads_rate ? Math.min(offsite_ads_rate * (itemTotal + shipping_price), 100) : 0;
  const fees = listing + transaction + processing + offsite;
  const r = (n) => Math.round(n * 100) / 100;
  return {
    currency: "USD",
    revenue: r(itemTotal + shipping_price),
    fees: { listing: r(listing), transaction_6_5pct: r(transaction), payment_processing_3pct_plus_25c: r(processing), offsite_ads: r(offsite), total: r(fees) },
    production_cost: r(production_cost),
    profit: r(itemTotal + shipping_price - fees - production_cost),
    assumptions: "US seller with Etsy Payments: $0.20 listing fee per item sold, 6.5% transaction fee on item price plus shipping, 3% + $0.25 payment processing on the order total including tax. Offsite Ads (12% or 15%, capped at $100) only when an order comes from one. Sales tax collected is passed through, not counted as revenue.",
    sources: ["https://www.etsy.com/legal/fees/", "https://help.etsy.com/hc/en-us/articles/115015628847-What-are-Payment-Processing-Fees-for-Selling-on-Etsy"],
    verified: "2026-12-06",
  };
}
