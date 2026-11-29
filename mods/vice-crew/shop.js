// The Vice shop: money the crew earned buys looks (backdrops, colors, fonts, add-ons
// such as radar skins) and real-life rewards the person sets for themselves.
//
// State, all shared so every mod follows at once:
//   vice.shop     { owned: { id: true }, palette, font, radar, addons: { id: true } }
//   vice.look     what the other mods draw with, resolved from vice.shop: { sunset, accent,
//                 font, fontScale, radar, clock, flame, backdrops: [{ id, label, background }] }
//   vice.backdrop the backdrop shown (vice-brand cycles the owned ones)
//   vice.rewards  { list: [{ id, name, price }], goal: id | null }
// Every purchase and reward is a ledger line (types "purchase" and "reward").
//
// The person adds their own items in ~/.config/herdr-app/vice-shop.json (the shop's
// Customize button makes a starter file and opens it): backdrops, palettes, fonts and
// radar skins, plus "prices" to reprice any item by id and "hide" to take items out.

import { div, image, svg, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, closeOverlay, props, notify, appHome, checking, exec, fonts, window as appWindow } from "herdr";
import * as fs from "fs/promises";
import { cash, money, spend, readLedger, EARNED } from "./cash.js";

export const SHOP_KEY = "vice.shop";
export const LOOK_KEY = "vice.look";
export const REWARDS_KEY = "vice.rewards";
const BG_KEY = "vice.backdrop";
const DISPLAY = "Anton";
const INK = "#1a0f2e";
const CASH = "#4fd66a";
const ARM_MS = 3000;

// Free backdrops are the person's own images in backgrounds/vice/ (as before the shop).
const FREE_BACKDROPS = [
  { id: "beach", label: "Beach", image: "backgrounds/vice/beach.jpg", price: 0, desc: "Your beach.jpg. The default." },
  { id: "neon", label: "Neon", image: "backgrounds/vice/neon.jpg", price: 0, desc: "Your neon.jpg." },
  { id: "vi", label: "VI", image: "backgrounds/vice/vi.jpg", price: 0, desc: "Your vi.jpg." },
];
// Drawn backdrops, no art needed: a gradient behind the glass panes.
const GRADIENTS = [
  { id: "g-ocean", label: "Ocean Drive", from: "#0f2a5c", to: "#ff5fa8", angle: 160, price: 15000, desc: "Deep blue water into a pink sky." },
  { id: "g-nights", label: "Miami Nights", from: "#12002e", to: "#6a00f4", angle: 170, price: 20000, desc: "Club purple, after midnight." },
  { id: "g-golden", label: "Golden Hour", from: "#ff7a45", to: "#ffd36e", angle: 165, price: 25000, desc: "The last hour of sun on the Keys." },
  { id: "g-glades", label: "Everglades", from: "#06291f", to: "#7a8f2a", angle: 170, price: 25000, desc: "Swamp green. Mind the gators." },
  { id: "g-midnight", label: "Midnight Run", from: "#050510", to: "#2a1450", angle: 180, price: 30000, desc: "Nearly black. Easy on the eyes." },
  { id: "g-flamingo", label: "Flamingo", from: "#ff4f9a", to: "#3fe0d0", angle: 135, price: 40000, desc: "Pink into teal, loud on purpose." },
];
// Any other image you put in backgrounds/vice/ shows up in the shop as a postcard.
const POSTCARD_PRICE = 35000;
const IMAGE_RE = /\.(jpe?g|png)$/i;

export const PALETTES = [
  { id: "vice", label: "Vice Pink", sunset: ["#ff4f9a", "#ff9447"], accent: null, price: 0, desc: "The sunset you started with." },
  { id: "ocean", label: "Ocean Drive", sunset: ["#3fe0d0", "#3b7bff"], accent: "#22b8d6", price: 20000, desc: "Teal and blue, accent in teal." },
  { id: "gold", label: "Gold Rush", sunset: ["#ffe08a", "#ff9447"], accent: "#f0a92e", price: 25000, desc: "Money colors. Accent in gold." },
  { id: "lime", label: "Neon Lime", sunset: ["#c6ff4a", "#3fe0d0"], accent: "#5ed65a", price: 25000, desc: "Acid green under neon." },
  { id: "haze", label: "Purple Haze", sunset: ["#c98bff", "#ff4f9a"], accent: "#b45cff", price: 30000, desc: "Violet into pink." },
  { id: "heat", label: "Red Heat", sunset: ["#ff5a5a", "#ffb347"], accent: "#ff4f4f", price: 30000, desc: "Five stars and climbing." },
];

// Display fonts (names, headers, the shown tab). All ship in mods/vice-crew/fonts/.
export const FONTS = [
  { id: "anton", label: "Anton", family: "Anton", scale: 1, price: 0, desc: "Tall and tight. The default." },
  { id: "bebas", label: "Bebas Neue", family: "Bebas Neue", scale: 1.08, price: 15000, desc: "Clean poster caps." },
  { id: "russo", label: "Russo One", family: "Russo One", scale: 0.9, price: 18000, desc: "Wide and sporty, like a car decal." },
  { id: "marker", label: "Permanent Marker", family: "Permanent Marker", scale: 0.9, price: 22000, desc: "Written on the wall by hand." },
  { id: "pixel", label: "Press Start 2P", family: "Press Start 2P", scale: 0.62, price: 25000, desc: "Arcade pixels." },
  { id: "monoton", label: "Monoton", family: "Monoton", scale: 0.82, price: 30000, desc: "A neon sign over the bar." },
];

// Minimap skins (one at a time) and add-ons you switch on and off.
export const RADARS = [
  { id: "classic", label: "Classic radar", map: null, price: 0, desc: "Light by day, dark by night." },
  { id: "neon", label: "Neon radar", map: "mods/vice-radar/map-neon.svg", price: 35000, desc: "A synthwave grid with glowing roads, all day." },
  { id: "blueprint", label: "Blueprint radar", map: "mods/vice-radar/map-blueprint.svg", price: 30000, desc: "The city as a heist plan." },
];
export const ADDONS = [
  { id: "clock", label: "Punch clock", price: 40000, desc: "The status bar shows how long your crew really worked today." },
  { id: "flame", label: "Hot streak", price: 45000, desc: "A flame by the balance while the streak multiplier is maxed out (x2)." },
];

// Presets for the real-life rewards, priced by work: a busy hour of agents is
// roughly $15,000-$25,000.
const DEFAULT_REWARDS = [
  { id: "r-coffee", name: "Coffee break", price: 5000 },
  { id: "r-walk", name: "Walk outside, no phone", price: 10000 },
  { id: "r-episode", name: "One episode of a series", price: 25000 },
  { id: "r-takeout", name: "Takeout dinner", price: 60000 },
  { id: "r-evening", name: "Evening off, no laptop", price: 120000 },
  { id: "r-game", name: "Buy a new game", price: 400000 },
];

const fmt = money;

export function shopState() {
  const s = shared(SHOP_KEY);
  const o = s && typeof s === "object" ? s : {};
  return { owned: o.owned ?? {}, palette: o.palette ?? "vice", font: o.font ?? "anton", radar: o.radar ?? "classic", addons: o.addons ?? {} };
}

export function rewardsState() {
  const r = shared(REWARDS_KEY);
  return r && typeof r === "object" && Array.isArray(r.list) ? r : { list: DEFAULT_REWARDS, goal: null };
}

const owns = (s, item) => item.price === 0 || Boolean(s.owned[item.id]);
const gradientOf = (g) => ({ gradient: [g.from, g.to], angle: g.angle });

// ---- The person's own items: vice-shop.json ----

export const customPath = () => `${appHome()}/vice-shop.json`;
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const slug = (t) => String(t).toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
// The free defaults stay: hiding them would leave nothing to fall back to.
const KEEP = new Set(["beach", "vice", "anton", "classic"]);

const STARTER = {
  _help: [
    "Your own items for the Vice shop. Save this file, then press Reload in the shop.",
    "Every item needs a label and a price (0 = free). An id is optional; keep it the same once bought.",
    "backdrops: an image (a path in ~/.config/herdr-app, e.g. backgrounds/vice/pier.jpg) or a gradient of two colors.",
    "palettes: sunset (two colors for the band and the shown tab) and an optional accent.",
    "fonts: family is a font installed on this computer, or a .ttf/.otf you put in ~/.config/herdr-app/fonts/ (switch layouts once after adding one). scale sizes it next to Anton (default 1).",
    "radars: map is an image of 248x150 (svg or png) shown as the minimap.",
    "prices: a new price for any item by id (built-in ids: g-ocean, g-nights, ocean, gold, bebas, monoton, neon, blueprint, clock, flame, ...).",
    "hide: ids of items to take out of the shop.",
    "Copy what you need from 'examples' into the lists above it.",
  ],
  backdrops: [],
  palettes: [],
  fonts: [],
  radars: [],
  prices: {},
  hide: [],
  examples: {
    backdrops: [
      { label: "Sunset Pier", image: "backgrounds/vice/pier.jpg", price: 30000, desc: "My own photo." },
      { label: "Toxic Swamp", gradient: ["#00ff99", "#003322"], angle: 160, price: 20000 },
    ],
    palettes: [{ label: "Mint Julep", sunset: ["#9effc9", "#3fe0d0"], accent: "#2fd39a", price: 25000 }],
    fonts: [{ label: "Comic Neue", family: "Comic Neue", scale: 1, price: 10000 }],
    radars: [{ label: "Treasure map", map: "backgrounds/vice/treasure-map.png", price: 50000 }],
    prices: { "g-ocean": 5000 },
    hide: ["g-flamingo"],
  },
};

const EMPTY = () => ({ backdrops: [], palettes: [], fonts: [], radars: [], prices: {}, hide: [], errors: [], found: false });

// Reads vice-shop.json into the person's items, prices and hidden ids, with what was
// wrong in it. A missing file is no error.
export async function loadCustom() {
  const out = EMPTY();
  let text;
  try { text = await fs.readFile(customPath(), "utf8"); } catch { globalThis.__viceCustom = out; return out; }
  out.found = true;
  let j;
  try { j = JSON.parse(text); } catch (e) { out.errors.push(`Not valid JSON: ${e?.message ?? e}`); globalThis.__viceCustom = out; return out; }
  const seen = new Set();
  const take = (kind, prefix, check) => {
    const list = Array.isArray(j?.[kind]) ? j[kind] : [];
    list.forEach((x, i) => {
      const where = `${kind}[${i}]`;
      if (!x || typeof x !== "object") { out.errors.push(`${where}: not an object`); return; }
      if (!x.label || typeof x.label !== "string") { out.errors.push(`${where}: needs a "label"`); return; }
      const price = Number(x.price ?? 0);
      if (!Number.isFinite(price) || price < 0) { out.errors.push(`${where} (${x.label}): "price" must be 0 or more`); return; }
      const id = String(x.id ?? `${prefix}${slug(x.label)}`);
      if (seen.has(id)) { out.errors.push(`${where} (${x.label}): the id "${id}" is used twice`); return; }
      const item = check(x, where);
      if (!item) return;
      seen.add(id);
      out[kind].push({ ...item, id, label: x.label.slice(0, 40), price: Math.round(price), desc: typeof x.desc === "string" ? x.desc.slice(0, 120) : "Your own item.", custom: true });
    });
  };
  const two = (v) => Array.isArray(v) && v.length === 2 && v.every((c) => HEX.test(c));
  const path = (v) => String(v).replace(/\\/g, "/");
  take("backdrops", "my-bg-", (x, where) => {
    if (typeof x.image === "string" && x.image) return { image: path(x.image) };
    if (two(x.gradient)) return { from: x.gradient[0], to: x.gradient[1], angle: Number(x.angle ?? 160) || 160 };
    out.errors.push(`${where} (${x.label}): needs an "image" path or a "gradient" of two #rrggbb colors`);
  });
  take("palettes", "my-pal-", (x, where) => {
    if (!two(x.sunset)) { out.errors.push(`${where} (${x.label}): "sunset" must be two #rrggbb colors`); return; }
    if (x.accent != null && !HEX.test(x.accent)) { out.errors.push(`${where} (${x.label}): "accent" must be a #rrggbb color`); return; }
    return { sunset: x.sunset, accent: x.accent ?? null };
  });
  take("fonts", "my-font-", (x, where) => {
    if (typeof x.family !== "string" || !x.family) { out.errors.push(`${where} (${x.label}): needs a "family"`); return; }
    const scale = Number(x.scale ?? 1);
    return { family: x.family, scale: Number.isFinite(scale) && scale > 0.3 && scale < 2 ? scale : 1 };
  });
  take("radars", "my-radar-", (x, where) => {
    if (typeof x.map !== "string" || !x.map) { out.errors.push(`${where} (${x.label}): needs a "map" image path`); return; }
    return { map: path(x.map) };
  });
  if (j?.prices && typeof j.prices === "object") {
    for (const [id, v] of Object.entries(j.prices)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) out.prices[id] = Math.round(n);
      else out.errors.push(`prices.${id}: must be 0 or more`);
    }
  }
  if (Array.isArray(j?.hide)) out.hide = j.hide.map(String).filter((id) => !KEEP.has(id));
  globalThis.__viceCustom = out;
  return out;
}

// Makes the starter file when there's none, then opens it in an editor.
export async function editCustom() {
  const path = customPath();
  try { await fs.readFile(path, "utf8"); } catch { await fs.writeFile(path, JSON.stringify(STARTER, null, 2) + "\n"); }
  const platform = appWindow()?.platform;
  const tries = platform === "windows"
    ? [["cmd", ["/c", "code", path]], ["notepad", [path]]]
    : platform === "macos" ? [["code", [path]], ["open", ["-t", path]]] : [["code", [path]], ["xdg-open", [path]]];
  for (const [cmd, args] of tries) {
    try { const r = await exec(cmd, args, { timeout: 15000 }); if (r.code === 0) return; } catch {}
  }
  notify({ title: "Vice shop", body: `Open ${path} in an editor to add your items.`, level: "info" });
}

// Everything on sale: built-in, postcards from disk and the person's own, repriced,
// with hidden items taken out.
export function catalog(cards = globalThis.__viceCards, custom = globalThis.__viceCustom) {
  const c = custom ?? EMPTY();
  const hide = new Set(c.hide ?? []);
  const fix = (list) => list.filter((x) => !hide.has(x.id)).map((x) => (x.id in (c.prices ?? {}) ? { ...x, price: c.prices[x.id] } : x));
  const bg = (b) => ({ ...b, background: b.image ? { image: b.image, fit: "cover" } : gradientOf(b) });
  return {
    backdrops: fix([...FREE_BACKDROPS, ...GRADIENTS, ...(cards ?? []), ...c.backdrops].map(bg)),
    palettes: fix([...PALETTES, ...c.palettes]),
    fonts: fix([...FONTS, ...c.fonts]),
    radars: fix([...RADARS, ...c.radars]),
    addons: fix(ADDONS),
  };
}

// Writes vice.look from vice.shop: what the other mods actually read.
export function applyLook(s = shopState(), cards = globalThis.__viceCards) {
  const cat = catalog(cards);
  const palette = cat.palettes.find((p) => p.id === s.palette && owns(s, p)) ?? PALETTES[0];
  const font = cat.fonts.find((f) => f.id === s.font && owns(s, f)) ?? FONTS[0];
  const radar = cat.radars.find((r) => r.id === s.radar && owns(s, r)) ?? RADARS[0];
  const addon = (id) => Boolean(s.addons[id] && cat.addons.some((a) => a.id === id && owns(s, a)));
  const look = {
    sunset: palette.sunset,
    accent: palette.accent,
    font: font.family,
    fontScale: font.scale,
    radar: radar.id,
    radarMap: radar.map ?? null,
    clock: addon("clock"),
    flame: addon("flame"),
    backdrops: cat.backdrops.filter((b) => owns(s, b)).map((b) => ({ id: b.id, label: b.label, background: b.background })),
  };
  if (JSON.stringify(look) !== JSON.stringify(shared(LOOK_KEY))) setShared(LOOK_KEY, look);
}

// Postcards: images in backgrounds/vice/ that aren't the three free ones.
export async function findPostcards() {
  try {
    const names = await fs.readdir(`${appHome()}/backgrounds/vice`);
    const free = new Set(FREE_BACKDROPS.map((b) => b.image.split("/").pop().toLowerCase()));
    return names.filter((n) => IMAGE_RE.test(n) && !free.has(n.toLowerCase())).sort().map((n) => ({
      id: `card:${n}`,
      label: n.replace(IMAGE_RE, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Postcard",
      image: `backgrounds/vice/${n}`,
      price: POSTCARD_PRICE,
      desc: "Your own picture from backgrounds/vice/.",
    }));
  } catch { return []; }
}

const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const gradient = (from, to, angle) => window.paint_path(RECT(), Background.linear_gradient(angle, from, to)).absolute().top(0).left(0).size_full();

const TABS = [
  { id: "backdrops", label: "Backdrops" },
  { id: "colors", label: "Colors" },
  { id: "fonts", label: "Fonts" },
  { id: "addons", label: "Add-ons" },
  { id: "rewards", label: "Real life" },
];

export class Shop {
  constructor(view, cx) {
    this.view = view;
    this.tab = TABS.some((t) => t.id === props()?.tab) ? props().tab : "backdrops";
    this.armed = null; // { id, until }: the second click confirms
    this.cards = globalThis.__viceCards ?? [];
    this.ledger = [];
    this.nameInput = InputState.new({ placeholder: "A reward, e.g. Pizza with friends" });
    this.priceInput = InputState.new({ placeholder: "Price, e.g. 50000" });
    this.error = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.cards = await findPostcards();
      globalThis.__viceCards = this.cards;
      this.custom = await loadCustom();
      this.ledger = await readLedger(1000);
      applyLook();
      cx.notify();
    });
  }

  // First click arms, a second within 3 s does it.
  confirm(id, cx, action) {
    if (this.armed?.id === id && Date.now() < this.armed.until) { this.armed = null; action(); cx.notify(); return; }
    this.armed = { id, until: Date.now() + ARM_MS };
    cx.timer.after(ARM_MS + 50, (cx) => cx.notify());
    cx.notify();
  }
  isArmed(id) { return this.armed?.id === id && Date.now() < this.armed.until; }

  buy(item, equip) {
    const s = shopState();
    if (owns(s, item)) { equip(s); return; }
    if (!spend(item.price, "purchase", `Bought ${item.label}`, item.id)) return;
    const next = { ...s, owned: { ...s.owned, [item.id]: true } };
    equip(next);
    this.ledger = [{ at: new Date().toISOString(), type: "purchase", label: `Bought ${item.label}`, amount: -item.price }, ...this.ledger];
  }

  save(next) { setShared(SHOP_KEY, next); applyLook(next, this.cards); }

  // The shop's button for one item, by state.
  action(t, item, { active, toggle, equip }) {
    const s = shopState();
    const balance = cash().balance ?? 0;
    const owned = owns(s, item);
    const base = (id) => h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(4).text_size(12).font_semibold();
    if (active && !toggle) return base(`eq-${item.id}`).bg(t.raised).text_color(t.dim).child("Equipped");
    if (owned) {
      return base(`use-${item.id}`).cursor_pointer().border_1().border_color(active ? CASH : t.input).bg(active ? CASH + "26" : t.raised)
        .text_color(active ? CASH : t.foreground).hover((x) => x.opacity(0.85))
        .on_click((_e, cx) => { this.armed = null; equip(s); cx.notify(); })
        .child(toggle ? (active ? "On" : "Off") : "Equip");
    }
    if (balance < item.price) {
      return base(`need-${item.id}`).bg(t.raised).text_color(t.dim).tooltip(`You need ${fmt(item.price - balance)} more.`)
        .child(h_flex().gap(6).items_center().child(div().font_family("Bungee").text_size(11.5).child(fmt(item.price))).child("Locked"));
    }
    const armed = this.isArmed(item.id);
    return base(`buy-${item.id}`).cursor_pointer().bg(armed ? t.accent : CASH).text_color(INK).hover((x) => x.opacity(0.88))
      .tooltip(armed ? "Click again to pay" : `Pay ${fmt(item.price)} from your balance`)
      .on_click((_e, cx) => this.confirm(item.id, cx, () => this.buy(item, equip)))
      .when(armed, (el) => el.loop("opacity", { from: 1, to: 0.7, period: 600 }))
      .child(h_flex().gap(6).items_center().child(armed ? "Confirm" : "Buy").child(div().font_family("Bungee").text_size(11.5).child(fmt(item.price))));
  }

  card(t, item, preview, state) {
    const s = shopState();
    return v_flex().w(318).flex_none().rounded(6).overflow_hidden().border_1().border_color(state.active ? t.accent : t.border).bg(t.surface)
      .child(div().relative().h(78).w_full().overflow_hidden().bg(t.raised).child(preview))
      .child(h_flex().p(10).gap(10).items_center()
        .child(v_flex().flex_1().min_w(0)
          .child(h_flex().gap(6).items_center()
            .child(div().truncate().font_family(DISPLAY).text_size(15).text_color(t.foreground).child(item.label))
            .when(!owns(s, item), (el) => el.child(svg("mods/vice-tabs/lock.svg").size(11).flex_none().text_color(t.dim)))
            .when(Boolean(item.custom), (el) => el.child(div().flex_none().px(4).rounded(3).bg(t.accent + "26").text_size(9.5).font_semibold().text_color(t.accent).child("YOURS"))))
          .child(div().text_size(11).line_height("14px").text_color(t.dim).child(item.desc ?? "")))
        .child(this.action(t, item, state)));
  }

  grid(cards) {
    return h_flex().flex_wrap().gap(10).items_start().children(cards);
  }

  backdropsTab(t) {
    const s = shopState();
    const on = shared(BG_KEY) ?? "beach";
    const equip = (b) => (next) => { this.save(next); setShared(BG_KEY, b.id); };
    const img = (path) => image(path).absolute().top(0).left(0).w_full().h_full();
    return v_flex().gap(10)
      .child(this.note(t, "The backdrop glows through the panes. Click \"Leonida\" in the sidebar to flip through the ones you own."))
      .child(this.grid(catalog(this.cards).backdrops.map((b) =>
        this.card(t, b, b.image ? img(b.image) : gradient(b.from, b.to, b.angle), { active: on === b.id, equip: equip(b) }))))
      .child(this.note(t, `Put more .jpg or .png pictures in ${appHome()}/backgrounds/vice/ and they show up here as postcards for ${fmt(POSTCARD_PRICE)}.`));
  }

  colorsTab(t) {
    const s = shopState();
    const sample = (p) => div().size_full().relative().child(gradient(p.sunset[0], p.sunset[1], 100))
      .child(h_flex().absolute().size_full().px(14).gap(10).items_center()
        .child(div().font_family(DISPLAY).text_size(26).text_color(INK).child("Leonida"))
        .child(div().flex_1())
        .when(Boolean(p.accent), (el) => el.child(div().size(18).rounded_full().bg(p.accent).border_2().border_color(INK))));
    return v_flex().gap(10)
      .child(this.note(t, "A palette paints the sunset band, the shown tab and the toasts, and sets the accent (focus rings, the shown district)."))
      .child(this.grid(catalog(this.cards).palettes.map((p) => this.card(t, p, sample(p), {
        active: s.palette === p.id && owns(s, p),
        equip: (next) => this.save({ ...next, palette: p.id }),
      }))));
  }

  fontsTab(t) {
    const s = shopState();
    const have = new Set(fonts());
    const bundled = new Set(FONTS.map((f) => f.family));
    const sample = (f) => v_flex().size_full().px(14).justify_center().bg(t.background)
      .child(div().font_family(f.family).text_size(26 * f.scale).text_color(t.foreground).child("Big score $10,000"))
      .when(!bundled.has(f.family) && !have.has(f.family), (el) => el.child(div().text_size(10.5).text_color(t.blocked)
        .child(`"${f.family}" isn't installed: it shows in the UI font.`)));
    return v_flex().gap(10)
      .child(this.note(t, "The display font sets the crew's names, the headers and the shown tab."))
      .child(this.grid(catalog(this.cards).fonts.map((f) => this.card(t, f, sample(f), {
        active: s.font === f.id && owns(s, f),
        equip: (next) => this.save({ ...next, font: f.id }),
      }))));
  }

  addonsTab(t) {
    const s = shopState();
    const cat = catalog(this.cards);
    const map = (r) => image(r.map ?? "mods/vice-radar/map-night.svg").absolute().top(2).left(97).w(124).h(75);
    const samples = {
      clock: h_flex().size_full().items_center().justify_center().bg(t.chrome).text_size(12).gap(8)
        .child(svg("mods/vice-tabs/clock.svg").size(13).text_color(t.working))
        .child(div().text_color(t.working).child("On the clock 2h 14m")),
      flame: h_flex().size_full().items_center().justify_center().gap(8).bg(t.chrome)
        .child(h_flex().gap(4).px(6).h(20).rounded(3).bg("#ff7a1a33").items_center()
          .child(svg("mods/vice-tabs/flame.svg").size(13).text_color("#ff9447"))
          .child(div().font_family("Bungee").text_size(11).text_color("#ff9447").child("x2 HOT")))
        .child(div().font_family("Bungee").text_size(17).text_color("#ffffff").child("$52,630")),
    };
    return v_flex().gap(10)
      .child(this.title(t, "Radar skins"))
      .child(this.grid(cat.radars.map((r) => this.card(t, r, map(r), {
        active: s.radar === r.id && owns(s, r),
        equip: (next) => this.save({ ...next, radar: r.id }),
      }))))
      .child(this.title(t, "Gadgets"))
      .child(this.grid(cat.addons.map((a) => this.card(t, a, samples[a.id], {
        active: Boolean(owns(s, a) && s.addons[a.id]),
        toggle: true,
        // Bought: switched on. After that the button switches it.
        equip: (next) => this.save({ ...next, addons: { ...next.addons, [a.id]: owns(s, a) ? !s.addons[a.id] : true } }),
      }))));
  }

  // ---- Real life ----

  addReward(cx) {
    const name = this.nameInput.value().trim();
    const price = Number(this.priceInput.value().replace(/[^\d]/g, ""));
    if (!name) { this.error = "Give the reward a name."; cx.notify(); return; }
    if (!(price >= 100)) { this.error = "Give it a price of at least $100."; cx.notify(); return; }
    const r = rewardsState();
    setShared(REWARDS_KEY, { ...r, list: [...r.list, { id: `r-${Date.now()}`, name: name.slice(0, 60), price }] });
    this.nameInput.set_value("");
    this.priceInput.set_value("");
    this.error = null;
    cx.notify();
  }

  redeem(r) {
    if (!spend(r.price, "reward", `Reward: ${r.name}`, r.id)) return;
    this.ledger = [{ at: new Date().toISOString(), type: "reward", label: `Reward: ${r.name}`, amount: -r.price }, ...this.ledger];
    notify({ title: "Reward unlocked", body: `${r.name} · ${fmt(r.price)}. You worked for it: go enjoy it.`, level: "info" });
  }

  rewardRow(t, r, goal, balance) {
    const st = rewardsState();
    const share = Math.min(1, Math.max(0, balance / r.price));
    const ready = balance >= r.price;
    const armed = this.isArmed(r.id);
    const isGoal = goal === r.id;
    const icon = (id, path, tip, color, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(4)
      .cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(tip).on_click(action).child(svg(path).size(14).text_color(color));
    return h_flex().id(`rw-${r.id}`).p(10).gap(10).items_center().rounded(6).border_1().border_color(isGoal ? t.accent : t.border).bg(t.surface)
      .child(v_flex().flex_1().min_w(0).gap(5)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().font_family(DISPLAY).text_size(15).text_color(t.foreground).child(r.name))
          .child(div().flex_none().font_family("Bungee").text_size(13).text_color(ready ? CASH : t.muted).child(fmt(r.price))))
        .child(h_flex().gap(8).items_center()
          .child(div().relative().flex_1().h(6).rounded(3).bg(t.raised).overflow_hidden()
            .child(div().absolute().top(0).left(0).h_full().w(`${Math.round(share * 100)}%`).rounded(3).bg(ready ? CASH : t.working)))
          .child(div().flex_none().w(84).text_size(11).text_color(ready ? CASH : t.dim)
            .child(ready ? "You can afford it" : `${fmt(r.price - balance)} to go`))))
      .child(icon(`goal-${r.id}`, "mods/vice-tabs/star.svg", isGoal ? "Your goal. Click to drop it." : "Make this your goal (shown in the status bar)",
        isGoal ? "#ffd166" : t.dim, (_e, cx) => { setShared(REWARDS_KEY, { ...st, goal: isGoal ? null : r.id }); cx.notify(); }))
      .child(ready
        ? h_flex().id(`redeem-${r.id}`).h(28).px(12).flex_none().items_center().rounded(4).text_size(12).font_semibold().cursor_pointer()
          .bg(armed ? t.accent : CASH).text_color(INK).hover((x) => x.opacity(0.88))
          .tooltip(armed ? "Click again: the money is spent" : "Spend it on this, for real")
          .when(armed, (el) => el.loop("opacity", { from: 1, to: 0.7, period: 600 }))
          .on_click((_e, cx) => this.confirm(r.id, cx, () => this.redeem(r)))
          .child(armed ? "Confirm" : "Redeem")
        : h_flex().h(28).px(12).flex_none().items_center().rounded(4).text_size(12).bg(t.raised).text_color(t.dim).child("Keep working"))
      .child(icon(`del-${r.id}`, "mods/vice-tabs/win-close.svg", "Remove this reward", t.dim, (_e, cx) => {
        if (!this.isArmed(`del-${r.id}`)) { this.confirm(`del-${r.id}`, cx, () => {}); return; }
        this.armed = null;
        setShared(REWARDS_KEY, { ...st, list: st.list.filter((x) => x.id !== r.id), goal: st.goal === r.id ? null : st.goal });
        cx.notify();
      }));
  }

  rewardsTab(t) {
    const c = cash();
    const balance = c.balance ?? 0;
    const { list, goal } = rewardsState();
    const now = Date.now();
    const week = this.ledger.filter((r) => EARNED.has(r.type) && now - Date.parse(r.at) <= 7 * 86400000);
    const weekMin = week.reduce((n, r) => n + (r.type === "payout" ? r.minutes ?? 0 : 0), 0);
    const today = c.day === new Date().toISOString().slice(0, 10) ? c : { todayMin: 0, today: 0 };
    const redeemed = this.ledger.filter((r) => r.type === "reward").slice(0, 6);
    const stat = (label, value, color) => v_flex().flex_1().min_w(0).p(10).rounded(4).bg(t.raised)
      .child(div().text_size(11).text_color(t.dim).child(label))
      .child(div().truncate().font_family("Bungee").text_size(15).text_color(color ?? t.foreground).child(value));
    const field = (state, w) => Input.new(state).h(32).px(10).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)
      .when(Boolean(w), (el) => el.w(w)).when(!w, (el) => el.flex_1());
    return v_flex().gap(10)
      .child(this.note(t, "Money only comes from your agents' working time, so it is a fair measure of the work you got done. Set yourself rewards in real life and spend it on them."))
      .child(h_flex().gap(8)
        .child(stat("Balance", fmt(balance), balance < 0 ? t.blocked : CASH))
        .child(stat("Worked today", hours(today.todayMin ?? 0)))
        .child(stat("Worked this week", hours(weekMin))))
      .children([...list].sort((a, b) => a.price - b.price).map((r) => this.rewardRow(t, r, goal, balance)))
      .child(this.title(t, "Add a reward"))
      .child(h_flex().gap(8).items_center()
        .child(field(this.nameInput))
        .child(field(this.priceInput, 150))
        .child(h_flex().id("rw-add").h(32).px(14).flex_none().items_center().rounded(6).bg(t.solid).text_color(t.solid_foreground)
          .text_size(12.5).font_semibold().cursor_pointer().hover((x) => x.opacity(0.88)).on_click((_e, cx) => this.addReward(cx)).child("Add")))
      .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(redeemed.length > 0, (el) => el.child(this.title(t, "Lately enjoyed"))
        .children(redeemed.map((r, i) => h_flex().id(`rd-${i}`).h(26).px(10).gap(10).items_center().text_size(12)
          .child(div().flex_1().truncate().text_color(t.foreground).child(r.label.replace(/^Reward: /, "")))
          .child(div().text_color(t.dim).child(when(r.at)))
          .child(div().w(90).flex_none().font_family("Bungee").text_size(11.5).text_color(t.blocked).child(money(r.amount))))));
  }

  small(t, id, label, tip, action) {
    return div().id(id).px(10).h(26).flex().items_center().rounded(4).text_size(12).cursor_pointer()
      .border_1().border_color(t.input).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip).on_click(action).child(label);
  }

  async reload(cx) {
    cx.spawn(async (cx) => {
      this.cards = await findPostcards();
      globalThis.__viceCards = this.cards;
      this.custom = await loadCustom();
      applyLook();
      cx.notify();
    });
  }

  note(t, text) { return div().text_size(11.5).line_height("16px").text_color(t.dim).child(text); }
  title(t, text) { return div().pt(4).font_family(DISPLAY).text_size(15).text_color(t.muted).child(text); }

  render(t) {
    const c = cash();
    const balance = c.balance ?? 0;
    const tab = (x) => div().id(`tab-${x.id}`).px(12).h(30).flex().items_center().rounded(4).cursor_pointer()
      .font_family(DISPLAY).text_size(14)
      .when(this.tab === x.id, (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(this.tab !== x.id, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { this.tab = x.id; this.armed = null; cx.notify(); })
      .child(x.label);
    const body = { backdrops: () => this.backdropsTab(t), colors: () => this.colorsTab(t), fonts: () => this.fontsTab(t), addons: () => this.addonsTab(t), rewards: () => this.rewardsTab(t) }[this.tab]();
    return v_flex().size_full().bg(t.popover).p(16).gap(12)
      .child(h_flex().items_center().gap(12)
        .child(div().font_family(DISPLAY).text_size(24).text_color(t.foreground).child("Vice Shop"))
        .child(div().flex_1())
        .child(div().font_family("Bungee").text_size(17).text_color(balance < 0 ? t.blocked : CASH).child(money(balance)))
        .child(div().id("shop-close").px(8).py(4).rounded(4).text_size(12).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(props().overlay)).child("Close")))
      .child(h_flex().gap(4).items_center().children(TABS.map(tab))
        .child(div().flex_1())
        .when(this.tab !== "rewards", (el) => el
          .child(this.small(t, "shop-reload", "Reload", "Read vice-shop.json again", (_e, cx) => this.reload(cx)))
          .child(this.small(t, "shop-custom", "Customize", "Add your own items in vice-shop.json", (_e, cx) => {
            cx.spawn(async (cx) => { await editCustom(); await this.reload(cx); });
          }))))
      .when(this.tab !== "rewards" && (this.custom?.errors?.length ?? 0) > 0, (el) => el.child(v_flex().p(8).gap(2).rounded(4)
        .bg(t.blocked + "1f").border_1().border_color(t.blocked + "66").text_size(11).text_color(t.blocked)
        .child(div().font_semibold().child(`vice-shop.json: ${this.custom.errors.length} problem${this.custom.errors.length > 1 ? "s" : ""} (those items are left out)`))
        .children(this.custom.errors.slice(0, 5).map((e) => div().child(e)))))
      .child(v_flex().id("shop-body").flex_1().min_h(0).overflow_y_scrollbar().pr(6).child(body));
  }
}

export const hours = (min) => {
  const m = Math.round(min);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

const when = (iso) => {
  const d = new Date(iso);
  return `${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
