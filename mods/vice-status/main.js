import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, shared, openOverlay } from "herdr";

export default class WorkspaceStatus extends View {
  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  // Today's takings and the balance, in the cash colors.
  money(t) {
    const c = shared("vice.cash") ?? {};
    const today = c.day === new Date().toISOString().slice(0, 10) ? (c.today ?? 0) : 0;
    const fmt = (n, sign) => `${n < 0 ? "-" : sign ? "+" : ""}$${String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
    return h_flex().gap(10).items_center()
      .child(div().text_color(today < 0 ? t.blocked : "#4fd66a").child(`Today ${fmt(today, true)}`))
      .child(div().text_color(t.muted).child(`Balance ${fmt(c.balance ?? 0)}`))
      .when((c.streak ?? 0) > 1, (el) => el.child(div().text_color(t.working).child(`Streak x${c.streak}`)));
  }

  // The shop's Punch clock: minutes the crew really worked today (paid jobs).
  clock(t) {
    const c = shared("vice.cash") ?? {};
    if (!shared("vice.look")?.clock) return null;
    const min = Math.round(c.day === new Date().toISOString().slice(0, 10) ? (c.todayMin ?? 0) : 0);
    const text = min < 60 ? `${min}m` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
    return h_flex().gap(5).items_center().text_color(t.working).tooltip("Time your agents spent working on paid jobs today")
      .child(svg("mods/vice-tabs/clock.svg").size(13)).child(`On the clock ${text}`);
  }

  // The real-life reward picked as the goal: how far the balance is. Click: the rewards.
  goal(t) {
    const r = shared("vice.rewards");
    const g = r?.list?.find((x) => x.id === r.goal);
    if (!g) return null;
    const balance = shared("vice.cash")?.balance ?? 0;
    const share = Math.max(0, Math.min(1, balance / g.price));
    const ready = share >= 1;
    return h_flex().id("goal").gap(6).items_center().cursor_pointer().text_color(ready ? "#4fd66a" : t.muted).hover((s) => s.text_color(t.foreground))
      .tooltip(ready ? `You can afford ${g.name}. Click to redeem it.` : `Goal: ${g.name}. Click for your rewards.`)
      .on_click(() => openOverlay({ mod: "vice-crew", kind: "dialog", width: 700, height: 0.86, props: { shop: true, tab: "rewards" } }))
      .child(svg("mods/vice-tabs/star.svg").size(12).text_color("#ffd166"))
      .child(div().max_w(160).truncate().child(ready ? `${g.name}: ready` : g.name))
      .child(div().relative().w(60).h(5).rounded(3).bg(t.border).overflow_hidden()
        .child(div().absolute().top(0).left(0).h_full().w(`${Math.round(share * 100)}%`).bg(ready ? "#4fd66a" : t.working)))
      .when(!ready, (el) => el.child(div().text_color(t.dim).child(`${Math.floor(share * 100)}%`)));
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const count = (st) => list.filter(a => a.status === st).length;
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    // The crew by state, most urgent first; states nobody is in stay out.
    const STATES = [
      { st: "blocked", word: "wanted", icon: "badge-siren-red" },
      { st: "done", word: "got paid", icon: "badge-cash" },
      { st: "working", word: "on a job", icon: null },
      { st: "idle", word: "laying low", icon: null },
    ];
    const counts = STATES.map(s => ({ ...s, n: count(s.st) })).filter(s => s.n > 0);
    const chip = (s) => h_flex().gap(5).items_center().text_color(s.st === "blocked" ? t.blocked : t.muted)
      .child(s.icon ? image(`mods/vice-crew/sprites/${s.icon}.svg`).size(14) : div().size(7).rounded(4).bg(t[s.st]))
      .child(`${s.n} ${s.word}`);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .when(counts.length === 0, el => el.child(div().text_color(t.dim).child("The streets are quiet")))
      .children(counts.map(chip))
      .child(div().flex_1())
      .when(Boolean(this.goal(t)), el => el.child(this.goal(t)))
      .when(Boolean(this.clock(t)), el => el.child(this.clock(t)))
      .child(this.money(t))
      .child(div().id("palette").text_color(t.dim).hover(s => s.text_color(t.foreground)).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
