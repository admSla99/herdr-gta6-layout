// Vice City layout's sidebar head: a sunset band with "Leonida", the island clock,
// search and the sidebar fold. Clicking the name cycles the backdrops you own
// (beach, neon and VI are free; more come from the shop, shared "vice.look").
// It also carries the shop's look onto the layout: the backdrop, the color scheme and the accent.

import { View, div, svg, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, layout, settings, shared, setShared, fonts, window as appWindow } from "herdr";

const DISPLAY = "Anton";
// The heading's face: Pricedown when this machine has it, else Anton. Pricedown's
// license forbids shipping it, so it isn't in the layout: each person installs it
// (any installed font works, or put the .otf in the Herdr home's fonts/ folder).
const title = () => fonts().find((f) => /^pricedown/i.test(f)) ?? DISPLAY;
// Pricedown's default ligatures fuse letter pairs ("Le" tucks a long L foot under
// the e), which reads as stretched letters. The text API sets no font features,
// so a zero-width non-joiner between letters keeps each glyph on its own.
const loose = (text) => (title() === DISPLAY ? text : [...text].join(String.fromCharCode(0x200c)));
const INK = "#1a0f2e";
const SUNSET = ["#ff4f9a", "#ff9447"];
const DEFAULT_BACKDROPS = [
  { id: "beach", label: "Beach", background: { image: "backgrounds/vice/beach.jpg", fit: "cover" } },
  { id: "neon", label: "Neon", background: { image: "backgrounds/vice/neon.jpg", fit: "cover" } },
  { id: "vi", label: "VI", background: { image: "backgrounds/vice/vi.jpg", fit: "cover" } },
];
const BG_KEY = "vice.backdrop";
const look = () => shared("vice.look") ?? {};
const sunsetColors = () => look().sunset ?? SUNSET;
const owned = () => (Array.isArray(look().backdrops) && look().backdrops.length ? look().backdrops : DEFAULT_BACKDROPS);

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : appWindow()?.platform === "macos" ? 76 : 44 });
}

const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const sunset = (angle = 100) =>
  window.paint_path(RECT(), Background.linear_gradient(angle, sunsetColors()[0], sunsetColors()[1])).absolute().top(0).left(0).size_full();

const choice = () => owned().find((b) => b.id === shared(BG_KEY)) ?? owned()[0];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default class ViceBrand extends View {
  init(_props, cx) {
    // The clock shows minutes: a redraw every 20 s is plenty.
    cx.timer.every(20000, (cx) => {
      if (appWindow()?.visible === false) return;
      cx.notify();
    });
  }

  // The backdrop, the scheme's colors and the accent follow the shop: only while this layout shows a backdrop
  // (an image or a gradient), so a layout without one is left alone.
  syncBackdrop(cx) {
    const root = layout();
    if (!root?.background || !(root.background.image || root.background.gradient)) return;
    const bg = choice().background;
    const accent = look().accent ?? null;
    const colors = { ...(root.colors ?? {}) };
    // The names a scheme owns are cleared first, so a scheme swapped out leaves nothing behind.
    for (const name of look().colorNames ?? []) delete colors[name];
    Object.assign(colors, look().colors ?? {});
    if (accent) colors.accent = accent; else delete colors.accent;
    const changed = !same(root.background, bg) || !same(root.colors ?? {}, colors);
    const key = JSON.stringify([bg, colors]);
    if (!changed || this.pending === key) return;
    this.pending = key;
    cx.spawn(async () => {
      const next = { ...layout(), background: bg };
      if (Object.keys(colors).length) next.colors = colors; else delete next.colors;
      run("layout.set", { layout: next });
      this.pending = null;
    });
  }

  button(id, icon, tip, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(4)
      .bg(INK + "26").text_color(INK).hover((s) => s.bg(INK + "4d")).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(15));
  }

  render(cx) {
    this.syncBackdrop(cx);
    const collapsed = narrow();
    const w = appWindow();
    const list = owned();
    const c = choice();
    const next = list[(list.indexOf(c) + 1) % list.length];
    const band = div().relative().size_full().overflow_hidden().child(sunset())
      .child(svg("mods/vice-brand/palm.svg").absolute().right(-10).top(-6).size(70).text_color(INK + "40"))
      .child(svg("mods/vice-brand/palm.svg").absolute().right(34).top(10).size(46).text_color(INK + "2b"));
    if (collapsed) {
      return band.child(h_flex().absolute().size_full().items_center().justify_center()
        .child(div().id("brand-fold").font_family(title()).text_size(22).text_color(INK).cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(toggleSidebar).tooltip("Open sidebar").child(loose("L"))));
    }
    return band.child(
      h_flex().absolute().size_full().pl(14).pr(10).gap(6).items_center()
        .when(w?.platform === "macos" && !w?.fullscreen, (el) => el.pl(76))
        .child(v_flex().flex_1().min_w(0)
          .child(div().id("brand-name").flex_none().font_family(title()).text_size(26).line_height("30px").text_color(INK).cursor_pointer()
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => setShared(BG_KEY, next.id))
            .tooltip(list.length > 1 ? `Backdrop: ${c.label}. Click for ${next.label}.` : `Backdrop: ${c.label}. More in the shop.`)
            .child(loose("Leonida")))
          .child(div().font_family(title()).text_size(14).line_height("17px").text_color(INK).child(loose(`Vice City · ${clock()}`))))
        .child(this.button("search", "search", "Find a space or tab", () => run("mod.open", { name: "picker" })))
        .child(this.button("sidebar-toggle", "sidebar", "Fold sidebar", toggleSidebar)),
    );
  }
}
