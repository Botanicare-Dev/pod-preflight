import test from "node:test";
import assert from "node:assert/strict";
import { checkListing, etsyFees } from "../lib/listing.js";

test("clean Merch listing passes", () => {
  const r = checkListing("merch_on_demand", { brand: "Foothill Gold Goods", title: "Old Hangtown Horse Rider Placerville Relay Station", bullet1: "A hand-drawn horse and rider in the style of an old Gold Country relay station sign." });
  assert.equal(r.status, "pass", JSON.stringify(r.issues));
});

test("Merch limits and policy phrases", () => {
  const r = checkListing("merch_on_demand", {
    brand: "x".repeat(51),
    title: "Best Seller Cat Dad Gift T-Shirt Disney",
    bullet1: "Free shipping with Amazon Prime! 100% cotton, super soft. Visit www.example.com",
    bullet2: "A portion of proceeds goes to charity. Leave a review!",
  });
  const rules = new Set(r.issues.map((i) => i.rule));
  for (const k of ["length", "promotional", "suggested_use", "shipping", "amazon", "quality_claims", "contact_info", "charity", "reviews", "trademark_risk", "product_words"]) assert.ok(rules.has(k), k);
  assert.equal(r.status, "fail");
});

test("missing required fields", () => {
  const r = checkListing("merch_on_demand", {});
  assert.equal(r.issues.filter((i) => i.rule === "required").length, 2);
});

test("whole-word matching avoids false positives", () => {
  const r = checkListing("merch_on_demand", { brand: "Hollywood Woodland Co", title: "Gifted Fordham Prospector Mule Train" });
  assert.equal(r.status, "pass", JSON.stringify(r.issues));
});

test("ambiguous marks are warnings, famous franchises fail", () => {
  assert.equal(checkListing("merch_on_demand", { brand: "Trail Co", title: "Pony Express Rider Vintage" }).status, "warn");
  assert.equal(checkListing("merch_on_demand", { brand: "Trail Co", title: "Pokemon Trainer Vintage" }).status, "fail");
});

test("Etsy tags", () => {
  const r = checkListing("etsy", { title: "Placerville shirt", tags: ["gold country", "gold country", "this tag is way too long for etsy", ...Array(11).fill("x")] });
  const rules = r.issues.map((i) => i.rule);
  assert.ok(rules.includes("tag_count")); assert.ok(rules.includes("tag_length")); assert.ok(rules.includes("duplicate_tag"));
});

test("Etsy fees match the published example ($25 + $5 shipping => $3.30 fees)", () => {
  const r = etsyFees({ item_price: 25, shipping_price: 5 });
  assert.equal(r.fees.total, 3.3);
  assert.equal(r.profit, 26.7);
  assert.throws(() => etsyFees({ item_price: 0 }));
});
