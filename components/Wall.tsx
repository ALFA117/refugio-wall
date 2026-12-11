"use client";

import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
  type Variants,
} from "framer-motion";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Flame, Crown, ArrowUpRight, Search, ChevronDown, ChevronUp, Share2, Check } from "lucide-react";
import type { LeaderboardBundle, Guardian, Timeframe } from "@/lib/leaderboard";
import { DICTS, type Dict } from "@/lib/i18n";
import { badgeForBrasas } from "@/lib/badges";
import { diffActivity } from "@/lib/activity";
import { EASE_OUT, TAP_PRESS, SNAPPY } from "@/lib/motion";
import { useLang } from "./useLang";
import { TickerNumber } from "./TickerNumber";
import { LangToggle } from "./LangToggle";
import { ErrorBoundary } from "./ErrorBoundary";
import { useReducedMotionSafe } from "./useReducedMotionSafe";

// Deep-linkable profile URL for a guardian.
export const guardianHref = (name: string) => `/guardians/${encodeURIComponent(name)}`;

const MEDAL = ["var(--gold)", "var(--silver)", "var(--bronze)"];

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05, delayChildren: 0.06 } },
};
const rowItem: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 280, damping: 26 } },
};
const podiumItem: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.9 },
  show: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 260, damping: 24 } },
};

export function Wall({ bundle }: { bundle: LeaderboardBundle }) {
  const reduce = useReducedMotionSafe();
  const [lang, setLang] = useLang();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tf, setTf] = useState<Timeframe>(() => {
    const p = searchParams.get("tf");
    return p === "week" || p === "today" ? p : "all";
  });
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  // Keep the filter in the URL (shareable as ?tf=week) without a full navigation/reload.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (tf === "all") params.delete("tf");
    else params.set("tf", tf);
    const qs = params.toString();
    router.replace(qs ? `/?${qs}` : "/", { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tf]);

  // Auto-refresh: when the data is real (KV), poll the active timeframe every 30s so
  // the Wall stays live without a reload. The layout animation handles any reordering.
  const [frames, setFrames] = useState(bundle.frames);
  // Surfaces honestly once refreshes keep failing, instead of silently going stale forever —
  // the data on screen is still the last good snapshot, just aging.
  const [staleConnection, setStaleConnection] = useState(false);
  const failCount = useRef(0);
  // Rank-change indicators: diff each poll's order against the previous one so a row can show
  // "moved up 2" / "moved down 1" instead of just silently re-sorting via layout animation.
  const prevRankRef = useRef<Record<string, number> | null>(null);
  const [rankDelta, setRankDelta] = useState<Record<string, number>>({});
  useEffect(() => {
    prevRankRef.current = null;
    setRankDelta({});
  }, [tf]);
  const [retrying, setRetrying] = useState(false);
  // Activity feed: a handful of human-readable events synthesized from the same poll diff that
  // already drives rankDelta — "X joined the leaderboard" / "X moved up to #N" — instead of a
  // second data source. Newest first, capped so it never grows unbounded across a long session.
  const [activity, setActivity] = useState<{ id: string; text: string }[]>([]);
  const activityId = useRef(0);

  // Plain function, redefined each render — closes over the current `tf`/setters freshly, no
  // ref indirection needed. The effect below already tears down and recreates its interval
  // whenever `tf`/`bundle.source` change, so each interval tick already calls a fresh closure;
  // the manual retry button (onClick, also re-created each render) gets the same freshness.
  async function pollLeaderboard() {
    try {
      const res = await fetch(`/api/leaderboard?timeframe=${tf}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { entries: Guardian[] };
      setFrames((prev) => ({ ...prev, [tf]: data.entries }));
      failCount.current = 0;
      setStaleConnection(false);

      const newRanks: Record<string, number> = {};
      data.entries.forEach((e, i) => { newRanks[e.displayName] = i; });
      if (prevRankRef.current) {
        const deltas: Record<string, number> = {};
        for (const name in newRanks) {
          const prev = prevRankRef.current[name];
          if (prev !== undefined && prev !== newRanks[name]) deltas[name] = prev - newRanks[name];
        }
        const events = diffActivity(prevRankRef.current, newRanks, d.activityFeed);
        if (Object.keys(deltas).length) {
          setRankDelta(deltas);
          setTimeout(() => setRankDelta({}), 6000);
        }
        if (events.length) {
          setActivity((prevList) => [
            ...events.map((text) => ({ id: `a${activityId.current++}`, text })),
            ...prevList,
          ].slice(0, 5));
        }
      }
      prevRankRef.current = newRanks;
    } catch {
      failCount.current += 1;
      if (failCount.current >= 2) setStaleConnection(true);
    }
  }

  useEffect(() => {
    if (bundle.source !== "live") return;
    const id = setInterval(() => void pollLeaderboard(), 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tf, bundle.source]);

  // "Reconnecting…" shouldn't just be a passive label — a real retry button lets a visitor
  // force an immediate attempt instead of waiting up to 30s for the next scheduled poll.
  async function retryNow() {
    setRetrying(true);
    await pollLeaderboard();
    setRetrying(false);
  }

  const d = DICTS[lang];
  const entries = frames[tf];
  const top3 = entries.slice(0, 3);
  const rest = entries.slice(3, 10);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean) as Guardian[];
  const query = q.trim().toLowerCase();
  const anyMatch = query ? entries.some((e) => e.displayName.toLowerCase().includes(query)) : true;
  const leader = entries[0] ?? null;
  const empty = entries.length === 0;
  const totalBrasas = entries.reduce((sum, g) => sum + g.brasas, 0);

  // "New record" pulse: only meaningful with real live data (auto-refresh polling), so this
  // only ever fires when bundle.source === "live" and a fresh poll shows the leader's embers
  // increased. First run just establishes the baseline — it never pulses on initial mount.
  const leaderBaseline = useRef<number | null>(null);
  const [recordPulse, setRecordPulse] = useState(false);
  useEffect(() => {
    if (!leader) return;
    const prev = leaderBaseline.current;
    leaderBaseline.current = leader.brasas;
    if (prev !== null && leader.brasas > prev) {
      setRecordPulse(true);
      const t = setTimeout(() => setRecordPulse(false), 2200);
      return () => clearTimeout(t);
    }
    // Only re-run when the embers value actually changes — `leader` is a fresh object
    // reference every render, deliberately excluded to avoid firing on every poll no-op.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leader?.brasas]);

  const anim = (v: Variants) =>
    reduce ? {} : ({ variants: v, initial: "hidden", animate: "show" } as const);

  // Easter egg: 5 rapid taps on the language toggle (within 2s) sets off a burst of embers
  // across the screen. A hidden little "wink" rather than a permanent, always-visible control.
  const langClicks = useRef<number[]>([]);
  const [easterEgg, setEasterEgg] = useState(false);
  function handleLangClick() {
    setLang(lang === "en" ? "es" : "en");
    if (reduce) return;
    const now = Date.now();
    langClicks.current = [...langClicks.current.filter((t) => now - t < 2000), now];
    if (langClicks.current.length >= 5) {
      langClicks.current = [];
      setEasterEgg(true);
      setTimeout(() => setEasterEgg(false), 1500);
    }
  }

  // First-visit onboarding — 3 short steps explaining what the Wall is, that the demo is
  // playable, and where the rest of the site lives. Shown once (localStorage flag), Skip
  // always available. Reads localStorage in an effect (not useState initializer) so SSR and
  // the first client render agree — no hydration mismatch.
  const [onboardStep, setOnboardStep] = useState<number | null>(null);
  useEffect(() => {
    try {
      if (!localStorage.getItem("refugio-onboarding-seen")) setOnboardStep(0);
    } catch {
      /* localStorage unavailable — just skip onboarding rather than throw */
    }
  }, []);
  function dismissOnboarding() {
    setOnboardStep(null);
    try {
      localStorage.setItem("refugio-onboarding-seen", "1");
    } catch {
      /* best-effort persistence */
    }
  }

  // Keyboard shortcuts: "/" jumps to search (common site convention), "?" toggles the help
  // overlay that documents them, Escape closes the overlay or blurs whatever's focused. Only
  // fires when not already typing in a field, so it doesn't hijack normal text entry.
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping = tag === "INPUT" || tag === "TEXTAREA";
      if (e.key === "Escape") {
        if (isTyping) (e.target as HTMLElement).blur();
        setShowShortcuts(false);
        if (onboardStep !== null) dismissOnboarding();
        return;
      }
      // The onboarding overlay already has its own Skip/Next flow — "/" and "?" underneath it
      // would open the search box or a second modal behind/over it, so they're a no-op while
      // it's showing (caught live: both dialogs rendered stacked before this guard existed).
      if (onboardStep !== null) return;
      if (e.key === "/" && !isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "?" && !isTyping) {
        setShowShortcuts((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onboardStep]);

  return (
    <main className="relative mx-auto min-h-dvh w-full max-w-3xl px-5 pb-24 pt-14 sm:pt-20" key={reduce ? "reduced-motion" : "motion"}>
      <AmbientEmbers reduce={!!reduce} />
      {leader && <LeaderBar leader={leader} d={d} reduce={!!reduce} newRecord={recordPulse} />}
      <EasterEggBurst active={easterEgg} />

      {/* Language toggle + shortcuts help */}
      <div className="relative z-10 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowShortcuts(true)}
          aria-label={d.shortcuts.hint}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border font-mono-num text-[13px] font-semibold transition-colors hover:text-[var(--warm-white)]"
          style={{ borderColor: "rgba(162, 129, 255, 0.55)", background: "rgba(139,124,255,0.08)", color: "var(--ash)" }}
        >
          ?
        </button>
        <LangToggle lang={lang} onClick={handleLangClick} reduce={!!reduce} />
      </div>
      <ShortcutsHelp open={showShortcuts} onClose={() => setShowShortcuts(false)} d={d} />
      <OnboardingTour step={onboardStep} onNext={() => setOnboardStep((s) => (s === null ? null : s + 1))} onDismiss={dismissOnboarding} d={d} />

      {/* Hero card — identity + CTA live inside one framed, glass-morphism surface instead of
          floating directly on the page background. HeroGlow gives it real depth (a felt light
          source, not just a flat panel) — this is the structural fix for "looks flat/plain,"
          not another spacing tweak. */}
      <motion.section
        className="relative mt-8 overflow-hidden rounded-[28px] border px-6 py-10 text-center backdrop-blur-xl sm:px-12 sm:py-14"
        initial={reduce ? undefined : { opacity: 0, y: 18 }}
        animate={reduce ? undefined : { opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE_OUT }}
        style={{
          // Previous values (28% border, background blended toward near-black) were nearly
          // the same tone as the page itself — the card had no real contrast against its own
          // background, so it read as a formless dark blob instead of a surface (confirmed via
          // a real screenshot: "se ve todo bugueado" — no visible edge at all). Border opacity
          // and background lightness both raised substantially so the card actually separates
          // from the page instead of blending into it.
          borderColor: "rgba(162, 129, 255, 0.55)",
          background: "linear-gradient(180deg, rgba(34,23,51,0.92), rgba(20,14,32,0.94))",
          boxShadow:
            "0 40px 100px -35px rgba(139,124,255,0.55), 0 0 0 1px rgba(162,129,255,0.15), inset 0 1px 0 rgba(255,255,255,0.09)",
        }}
      >
        <HeroGlow reduce={!!reduce} />

        {/* Header — identity comes before the ask. A visitor should learn what this page IS
            (Wall of Guardians) before being invited to go DO something (try the demo); leading
            with the CTA put the action ahead of the introduction, which is what read as "off." */}
        <header className="relative z-10">
          <div
            className="eyebrow inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5"
            style={{ borderColor: "var(--line-violet)", background: "rgba(139,124,255,0.08)" }}
          >
            {bundle.source === "live" ? d.eyebrowLive : d.eyebrowPreview}
            {staleConnection && (
              <span className="font-mono-num normal-case tracking-normal" role="status">
                ·{" "}
                <button
                  type="button"
                  onClick={() => void retryNow()}
                  disabled={retrying}
                  className="underline decoration-dotted underline-offset-2 disabled:opacity-60"
                  style={{ color: "var(--ash-dim)" }}
                >
                  {retrying ? d.retrying : `${d.reconnecting} · ${d.retryNow}`}
                </button>
              </span>
            )}
          </div>
          <h1
            className="font-serif-display mx-auto mt-5 max-w-[16ch] text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl"
            style={{ textWrap: "balance" }}
          >
            {d.titlePre}{" "}
            <span style={{ color: "var(--ember)", fontStyle: "italic" }}>{d.titleEm}</span>
          </h1>
          <p className="mx-auto mt-4 max-w-md text-[15px]" style={{ color: "var(--ash)" }}>
            {d.subtitle}
          </p>
          <RotatingTagline items={d.taglines} reduce={!!reduce} />
        </header>

        {/* Play CTA — the natural next beat after the introduction, not competing with it. */}
        <motion.div
          initial={reduce ? undefined : { opacity: 0, y: -6 }}
          animate={reduce ? undefined : { opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE_OUT, delay: reduce ? 0 : 0.15 }}
          className="relative z-10 mx-auto mt-8 max-w-sm"
        >
          <Link href="/demo" className="block">
            <motion.div
              whileHover={reduce ? undefined : { scale: 1.015 }}
              whileTap={reduce ? undefined : { scale: 0.985 }}
              animate={
                reduce
                  ? undefined
                  : { boxShadow: ["0 10px 26px -14px rgba(255,150,60,0.65)", "0 10px 34px -10px rgba(255,180,80,0.85)", "0 10px 26px -14px rgba(255,150,60,0.65)"] }
              }
              transition={{ boxShadow: { duration: 2, repeat: Infinity, ease: "easeInOut" }, default: { type: "spring", stiffness: 400, damping: 22 } }}
              className="flex items-center justify-center gap-2.5 rounded-2xl px-5 py-4 text-center"
              style={{ background: "linear-gradient(90deg, var(--ember), var(--spark))", color: "#1a0d04" }}
            >
              <FlickerFlame reduce={!!reduce} />
              <span className="text-[15px] font-bold sm:text-[16px]">{d.cta.demo}</span>
            </motion.div>
          </Link>
        </motion.div>
      </motion.section>

      {/* Controls: filters + search */}
      <div className="relative z-10 mt-9 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Filters d={d} tf={tf} setTf={setTf} reduce={!!reduce} />
        <SearchBox d={d} q={q} setQ={setQ} entries={entries} inputRef={searchInputRef} />
      </div>

      <ErrorBoundary fallback={<LeaderboardFallback d={d} />}>
      {empty ? (
        <EmptyState d={d} reduce={!!reduce} />
      ) : (
        <>
      {/* Podium */}
      <motion.section
        key={`podium-${tf}`}
        className="relative mt-8 grid grid-cols-3 items-end gap-3 sm:gap-4"
        {...anim(container)}
      >
        {podiumOrder.map((g) => {
          const rank = entries.indexOf(g);
          return (
            <PodiumCard
              key={g.displayName}
              guardian={g}
              rank={rank}
              reduce={!!reduce}
              d={d}
              match={!!query && g.displayName.toLowerCase().includes(query)}
              newRecord={rank === 0 && recordPulse}
            />
          );
        })}
      </motion.section>

      {/* The rest — reorders with layout animation on filter change; 2 columns on large screens */}
      <motion.ol
        className="relative z-10 mt-3 flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:gap-3"
        layout={!reduce}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {rest.map((g) => {
            const rank = entries.indexOf(g);
            const match = !!query && g.displayName.toLowerCase().includes(query);
            const isOpen = expanded === g.displayName;
            return (
              <motion.li
                key={g.displayName}
                layout={!reduce}
                variants={reduce ? undefined : rowItem}
                initial={reduce ? undefined : { opacity: 0, y: 14 }}
                animate={reduce ? undefined : { opacity: query && !match ? 0.4 : 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -10 }}
                transition={{ type: "spring", stiffness: 400, damping: 30 }}
                className="overflow-hidden rounded-xl border"
                style={{
                  borderColor: match ? "var(--line-violet)" : "var(--line)",
                  background: match
                    ? "linear-gradient(180deg, rgba(162,129,255,0.10), var(--ground-2))"
                    : "linear-gradient(180deg, var(--surface), var(--ground-2))",
                }}
              >
                <div className="flex items-center">
                  <Link
                    href={guardianHref(g.displayName)}
                    className="flex min-w-0 flex-1 items-center gap-4 px-4 py-3.5"
                    style={{ color: "inherit", textDecoration: "none" }}
                  >
                    <span className="flex w-7 shrink-0 items-center justify-center gap-0.5">
                      <span className="font-mono-num text-center text-sm" style={{ color: "var(--ash-dim)" }}>
                        {rank + 1}
                      </span>
                      <RankChangeArrow delta={rankDelta[g.displayName]} />
                    </span>
                    <GuardianDot />
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="truncate text-[15px]" style={{ color: "var(--warm-white)" }}>
                        {g.displayName}
                      </span>
                      <Badge brasas={g.brasas} d={d} />
                    </span>
                    <Brasas value={g.brasas} reduce={!!reduce} />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => (prev === g.displayName ? null : g.displayName))}
                    aria-expanded={isOpen}
                    aria-label={d.profile.roundsPlayed}
                    className="flex min-w-11 shrink-0 items-center justify-center self-stretch px-3 transition-colors hover:text-[var(--warm-white)]"
                    style={{ color: "var(--ash-dim)", background: "transparent", border: "none", cursor: "pointer" }}
                  >
                    <motion.span
                      style={{ display: "inline-flex" }}
                      animate={{ rotate: isOpen ? 180 : 0 }}
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                    >
                      <ChevronDown size={16} />
                    </motion.span>
                  </button>
                </div>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={reduce ? undefined : { opacity: 0, height: 0 }}
                      animate={reduce ? undefined : { opacity: 1, height: "auto" }}
                      exit={reduce ? undefined : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                    >
                      <div
                        className="flex items-center justify-between border-t px-4 py-3"
                        style={{ borderColor: "var(--line)" }}
                      >
                        <span className="text-[13px]" style={{ color: "var(--ash)" }}>
                          {typeof g.gamesPlayed === "number" ? `${g.gamesPlayed} ${d.rounds}` : d.profile.roundsPlayed}
                        </span>
                        <Link
                          href={guardianHref(g.displayName)}
                          className="inline-flex items-center gap-1 text-[13px] font-medium transition-colors hover:text-[var(--spark)]"
                          style={{ color: "var(--amber)" }}
                        >
                          {d.profile.viewFull}
                          <ArrowUpRight size={13} />
                        </Link>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </motion.ol>

      {query && !anyMatch && (
        <p className="relative z-10 mt-4 text-center text-[14px]" style={{ color: "var(--ash-dim)" }}>
          {d.noResults}
        </p>
      )}

      {entries.length > 10 && (
        <div className="relative z-10 mt-5 flex justify-center">
          <Link
            href="/guardians"
            className="inline-flex min-h-11 items-center gap-1 text-[13px] font-medium transition-colors hover:text-[var(--spark)]"
            style={{ color: "var(--amber)" }}
          >
            {d.viewAllGuardians}
            <ArrowUpRight size={13} />
          </Link>
        </div>
      )}

      {/* Screen-reader table: the leaderboard as structured data (visuals alone aren't
          screen-reader friendly — WCAG). Hidden visually, announced to assistive tech. */}
      <table className="sr-only">
        <caption>{`${d.titlePre} ${d.titleEm} — ${d.filters[tf]}`}</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">{d.titleEm}</th>
            <th scope="col">{d.brasas}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((g, i) => (
            <tr key={g.displayName}>
              <td>{i + 1}</td>
              <td>{g.displayName}</td>
              <td>{g.brasas}</td>
            </tr>
          ))}
        </tbody>
      </table>
        </>
      )}
      </ErrorBoundary>

      <ActivityFeed items={activity} title={d.activityFeed.title} reduce={!!reduce} />

      <HowItWorks d={d} reduce={!!reduce} />

      {/* Footer — brand, live stats, and links as three real columns instead of one stacked
          line; gives the page a floor instead of just trailing off after the last card. */}
      <motion.footer
        className="relative z-10 mt-16 border-t pt-10"
        style={{ borderColor: "var(--line)" }}
        initial={reduce ? undefined : { opacity: 0 }}
        whileInView={reduce ? undefined : { opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6 }}
      >
        <div className="grid grid-cols-1 gap-8 text-center sm:grid-cols-3 sm:text-left">
          <div className="flex flex-col items-center sm:items-start">
            <div className="flex items-center gap-2">
              <span aria-hidden style={{ fontSize: 17 }}>🔥</span>
              <span className="font-serif-display text-[15px] font-semibold" style={{ color: "var(--warm-white)" }}>
                Refugio
              </span>
            </div>
            <p className="mt-2 max-w-[220px] text-[12.5px]" style={{ color: "var(--ash-dim)" }}>
              {bundle.source === "live" ? d.footerLive : d.footerPreview}
            </p>
          </div>

          <Link href="/stats" className="flex flex-col items-center gap-2 sm:items-start" style={{ color: "inherit", textDecoration: "none" }}>
            <FooterStat label={d.footerStats.guardians} value={entries.length} reduce={!!reduce} />
            <FooterStat label={d.footerStats.totalBrasas} value={totalBrasas} reduce={!!reduce} />
          </Link>

          <div className="flex flex-wrap justify-center gap-2.5 sm:justify-start">
            <FooterLink label={d.cta.sceneSoon} disabled />
            <FooterLink href="/demo" label={d.cta.demo} />
            <FooterLink href="https://github.com/ALFA117/Refugio" label={d.cta.github} external />
            <WallShareButton d={d} />
          </div>
        </div>
        <div className="mt-10 text-center font-mono-num text-[11px] tracking-widest" style={{ color: "var(--ash-dim)" }}>
          REFUGIO · 🔥 · BUILT ON DECENTRALAND
        </div>
      </motion.footer>
    </main>
  );
}

/* --------------------------------------------------- Sticky leader + empty */

// When the podium scrolls out of view, a slim bar keeps the current #1 in sight.
function LeaderBar({
  leader,
  d,
  reduce,
  newRecord,
}: {
  leader: Guardian;
  d: Dict;
  reduce: boolean;
  newRecord: boolean;
}) {
  const { scrollY } = useScroll();
  const [shown, setShown] = useState(false);
  useMotionValueEvent(scrollY, "change", (v) => setShown(v > 360));
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          initial={reduce ? { opacity: 0 } : { y: -60, opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { y: 0, opacity: 1 }}
          exit={reduce ? { opacity: 0 } : { y: -60, opacity: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 30 }}
          className="fixed inset-x-0 top-0 z-40"
        >
          <div className="mx-auto max-w-3xl px-5 pt-3">
            <Link
              href={guardianHref(leader.displayName)}
              className="flex min-h-11 items-center gap-3 rounded-full border px-4 backdrop-blur"
              style={{
                borderColor: "var(--line-violet)",
                background: "linear-gradient(90deg, rgba(25,17,40,0.92), rgba(20,14,32,0.92))",
                color: "inherit",
                textDecoration: "none",
                boxShadow: "0 12px 40px -20px rgba(0,0,0,0.8)",
              }}
            >
              <span style={{ position: "relative", display: "inline-flex" }}>
                <Crown size={16} strokeWidth={1.7} style={{ color: "var(--gold)" }} />
                <RecordBurst active={newRecord && !reduce} />
              </span>
              <span className="font-mono-num text-[11px] uppercase tracking-widest" style={{ color: "var(--violet)" }}>
                {d.leading}
              </span>
              <span className="min-w-0 flex-1 truncate text-[14px]" style={{ color: "var(--warm-white)" }}>
                {leader.displayName}
              </span>
              <span className="flex items-center gap-1.5" style={{ color: "var(--spark)" }}>
                <Flame size={14} strokeWidth={1.8} />
                <span className="font-mono-num text-[13px] font-medium">{leader.brasas.toLocaleString()}</span>
              </span>
            </Link>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Shown when there are no guardians yet (e.g. KV is live but the scene hasn't pushed a round).
// A handful of "X just happened" lines synthesized from live-poll diffs (see pollLeaderboard).
// Naturally empty in sample mode (no polling happens), so it renders nothing there rather than
// showing a permanently-empty "Just happened" box with nothing under it.
function ActivityFeed({ items, title, reduce }: { items: { id: string; text: string }[]; title: string; reduce: boolean }) {
  if (items.length === 0) return null;
  return (
    <div className="card relative z-10 mt-6 p-4">
      <div className="eyebrow">{title}</div>
      <ul className="mt-2.5 flex flex-col gap-1.5">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.li
              key={item.id}
              layout={!reduce}
              initial={reduce ? undefined : { opacity: 0, x: -8 }}
              animate={reduce ? undefined : { opacity: 1, x: 0 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
              className="text-[13px]"
              style={{ color: "var(--ash)" }}
            >
              {item.text}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}

// Shown if the podium/rows section throws — points at the full roster instead of leaving a
// blank gap where the leaderboard should be, so the rest of the page (header, CTA, footer)
// stays usable even if this specific section crashes.
function LeaderboardFallback({ d }: { d: Dict }) {
  return (
    <div className="relative z-10 mt-10 flex flex-col items-center gap-3 text-center">
      <p className="text-[14px]" style={{ color: "var(--ash-dim)" }}>
        {d.leaderboardError}
      </p>
      <Link
        href="/guardians"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 text-[13px] font-medium transition-colors hover:border-[var(--amber)]"
        style={{ borderColor: "var(--line-strong)", color: "var(--warm-white)" }}
      >
        {d.viewAllGuardians}
        <ArrowUpRight size={13} />
      </Link>
    </div>
  );
}

function EmptyState({ d, reduce }: { d: Dict; reduce: boolean }) {
  return (
    <div className="relative z-10 mt-20 flex flex-col items-center text-center">
      <div
        className="flex items-center justify-center rounded-full"
        style={{
          width: 72,
          height: 72,
          background: "radial-gradient(circle at 35% 30%, rgba(255,214,107,0.22), rgba(255,122,45,0.06) 72%)",
          border: "1px solid var(--line)",
        }}
      >
        <svg width="30" height="34" viewBox="0 0 24 28" aria-hidden>
          <motion.g
            style={{ transformOrigin: "50% 100%" }}
            animate={reduce ? undefined : { scaleY: [1, 1.05, 0.96, 1.03, 1], rotate: [0, -2, 1.5, -1, 0] }}
            transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
          >
            <path
              d="M12 2C12 2 4 12 4 18C4 22.4 7.6 26 12 26C16.4 26 20 22.4 20 18C20 12 12 2 12 2Z"
              fill="var(--ember)"
              opacity={0.4}
            />
            <path
              d="M12 12C12 12 8.5 17 8.5 20C8.5 22.2 10.1 24 12 24C13.9 24 15.5 22.2 15.5 20C15.5 17 12 12 12 12Z"
              fill="var(--spark)"
              opacity={0.7}
            />
          </motion.g>
        </svg>
      </div>
      <p className="mt-5 max-w-xs text-[15px]" style={{ color: "var(--ash)" }}>
        {d.emptyState}
      </p>
    </div>
  );
}

// Rotates through a short set of one-line taglines beneath the subtitle. Frozen on the
// first line when reduced-motion is requested — purely decorative motion, not information.
function RotatingTagline({ items, reduce }: { items: string[]; reduce: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce || items.length <= 1) return;
    const id = setInterval(() => setI((p) => (p + 1) % items.length), 4200);
    return () => clearInterval(id);
  }, [items.length, reduce]);

  if (reduce) {
    return (
      <div className="mt-3 font-mono-num text-[12px] tracking-wide" style={{ color: "var(--violet)" }}>
        {items[0]}
      </div>
    );
  }
  return (
    <div className="relative z-10 mt-3 flex h-5 items-center justify-center">
      <AnimatePresence mode="wait">
        <motion.span
          key={i}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.4, ease: EASE_OUT }}
          className="font-mono-num text-[12px] tracking-wide"
          style={{ color: "var(--violet)" }}
        >
          {items[i]}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

// A few concentric rings burst outward from an icon-sized parent when a new record lands.
// Purely additive visual feedback — the number itself already updates regardless.
function RecordBurst({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="absolute inset-0 rounded-full"
          style={{ border: "2px solid var(--spark)" }}
          initial={{ scale: 0.6, opacity: 0.85 }}
          animate={{ scale: 1.9, opacity: 0 }}
          transition={{ duration: 1.1, delay: i * 0.18, ease: "easeOut" }}
        />
      ))}
    </span>
  );
}

// Hidden easter egg payoff: a burst of embers flying outward from the center of the screen.
function EasterEggBurst({ active }: { active: boolean }) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {Array.from({ length: 14 }).map((_, i) => {
            const angle = (i / 14) * Math.PI * 2;
            const dist = 140 + (i % 3) * 40;
            return (
              <motion.span
                key={i}
                className="absolute rounded-full"
                style={{
                  width: 8,
                  height: 8,
                  background: i % 2 === 0 ? "var(--spark)" : "var(--ember)",
                  boxShadow: "0 0 12px rgba(255,150,60,0.8)",
                }}
                initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                animate={{ x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, opacity: 0, scale: 0.3 }}
                transition={{ duration: 1.1, ease: "easeOut" }}
              />
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------------------------------------------------------- Controls */

function Filters({
  d,
  tf,
  setTf,
  reduce,
}: {
  d: Dict;
  tf: Timeframe;
  setTf: (t: Timeframe) => void;
  reduce: boolean;
}) {
  const opts: { key: Timeframe; label: string }[] = [
    { key: "all", label: d.filters.all },
    { key: "week", label: d.filters.week },
    { key: "today", label: d.filters.today },
  ];
  return (
    <div
      className="inline-flex rounded-full border p-1"
      style={{ borderColor: "var(--line)", background: "var(--surface)" }}
      role="tablist"
    >
      {opts.map((o) => {
        const active = tf === o.key;
        return (
          <button
            key={o.key}
            role="tab"
            aria-selected={active}
            onClick={() => setTf(o.key)}
            className="relative flex min-h-11 items-center justify-center rounded-full px-3.5 text-[13px] font-medium transition-colors"
            style={{ color: active ? "#1a0d04" : "var(--ash)" }}
          >
            {active && (
              <motion.span
                layoutId={reduce ? undefined : "filter-pill"}
                className="absolute inset-0 rounded-full"
                style={{ background: "linear-gradient(90deg, var(--ember), var(--amber))" }}
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
              />
            )}
            <span className="relative z-10">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function SearchBox({
  d,
  q,
  setQ,
  entries,
  inputRef,
}: {
  d: Dict;
  q: string;
  setQ: (s: string) => void;
  entries: Guardian[];
  inputRef?: RefObject<HTMLInputElement>;
}) {
  const router = useRouter();
  const [focused, setFocused] = useState(false);
  const query = q.trim().toLowerCase();
  const suggestions = query ? entries.filter((e) => e.displayName.toLowerCase().includes(query)).slice(0, 5) : [];

  return (
    <div className="relative">
      <label
        className="inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5"
        style={{ borderColor: "var(--line)", background: "var(--surface)" }}
      >
        <Search size={15} style={{ color: "var(--ash-dim)" }} />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          placeholder={d.searchPlaceholder}
          className="w-40 bg-transparent text-[14px] outline-none placeholder:text-[var(--ash-dim)]"
          style={{ color: "var(--warm-white)" }}
          aria-label={d.searchPlaceholder}
        />
      </label>
      <AnimatePresence>
        {focused && suggestions.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute left-0 right-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl border"
            style={{ borderColor: "var(--line-strong)", background: "var(--ground-2)" }}
          >
            {suggestions.map((s) => (
              <li key={s.displayName}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => router.push(guardianHref(s.displayName))}
                  className="flex min-h-11 w-full items-center gap-2 px-3.5 text-left text-[13px] transition-colors hover:bg-[var(--surface-2)]"
                  style={{ color: "var(--warm-white)" }}
                >
                  <GuardianDot />
                  <span className="truncate">{s.displayName}</span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

// A real, minimal shortcuts reference — "/" and "?" are the only two that exist, so this
// lists exactly two rows rather than padding out a longer list of things the site doesn't do.
function ShortcutsHelp({ open, onClose, d }: { open: boolean; onClose: () => void; d: Dict }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-5"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <div className="absolute inset-0" style={{ background: "rgba(8,5,14,0.72)" }} aria-hidden />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={d.shortcuts.title}
            className="card relative z-10 w-full max-w-xs p-5"
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-serif-display text-[17px] font-semibold" style={{ color: "var(--warm-white)" }}>
              {d.shortcuts.title}
            </h2>
            <div className="mt-4 flex flex-col gap-2.5">
              <ShortcutRow keyLabel="/" label={d.shortcuts.search} />
              <ShortcutRow keyLabel="?" label={d.shortcuts.toggleHelp} />
              <ShortcutRow keyLabel="Esc" label={d.shortcuts.close} />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 min-h-11 w-full rounded-lg border text-[13px] font-medium transition-colors hover:text-[var(--warm-white)]"
              style={{ borderColor: "var(--line-strong)", color: "var(--ash)" }}
            >
              {d.shortcuts.close}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ShortcutRow({ keyLabel, label }: { keyLabel: string; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px]" style={{ color: "var(--ash)" }}>
        {label}
      </span>
      <kbd
        className="font-mono-num rounded-md border px-2 py-1 text-[12px]"
        style={{ borderColor: "var(--line-strong)", color: "var(--warm-white)", background: "var(--surface-2)" }}
      >
        {keyLabel}
      </kbd>
    </div>
  );
}

function OnboardingTour({
  step,
  onNext,
  onDismiss,
  d,
}: {
  step: number | null;
  onNext: () => void;
  onDismiss: () => void;
  d: Dict;
}) {
  const steps = d.onboarding.steps;
  const open = step !== null && step < steps.length;
  const current = open ? steps[step as number] : null;
  const isLast = step === steps.length - 1;

  return (
    <AnimatePresence>
      {open && current && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center p-5 sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0" style={{ background: "rgba(8,5,14,0.72)" }} aria-hidden />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={current.title}
            className="card relative z-10 w-full max-w-sm p-6 text-center"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
          >
            <div className="flex items-center justify-center gap-1.5">
              {steps.map((_, i) => (
                <span
                  key={i}
                  className="h-1.5 rounded-full transition-all"
                  style={{ width: i === step ? 18 : 6, background: i === step ? "var(--ember)" : "var(--line)" }}
                />
              ))}
            </div>
            <h2 className="font-serif-display mt-4 text-[19px] font-semibold" style={{ color: "var(--warm-white)" }}>
              {current.title}
            </h2>
            <p className="mt-2 text-[14px]" style={{ color: "var(--ash)" }}>
              {current.body}
            </p>
            <div className="mt-6 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onDismiss}
                className="min-h-11 flex-1 rounded-lg border text-[13px] font-medium transition-colors hover:text-[var(--warm-white)]"
                style={{ borderColor: "var(--line-strong)", color: "var(--ash)" }}
              >
                {d.onboarding.skip}
              </button>
              <button
                type="button"
                onClick={isLast ? onDismiss : onNext}
                className="min-h-11 flex-1 rounded-lg text-[13px] font-bold"
                style={{ background: "linear-gradient(90deg, var(--ember), var(--spark))", color: "#1a0d04" }}
              >
                {isLast ? d.onboarding.done : d.onboarding.next}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ Podium */

function PodiumCard({
  guardian,
  rank,
  reduce,
  d,
  match,
  newRecord,
}: {
  guardian: Guardian;
  rank: number;
  reduce: boolean;
  d: Dict;
  match: boolean;
  newRecord: boolean;
}) {
  const isFirst = rank === 0;
  // Every rank gets a shadow tinted to its medal color, not just #1 — subtle depth cue that
  // reads as "this card sits at a different height" instead of one lit card and two flat ones.
  const glow =
    rank === 0
      ? "0 26px 60px -32px rgba(255,122,45,0.75)"
      : rank === 1
      ? "0 18px 42px -28px rgba(200,205,220,0.4)"
      : "0 18px 42px -28px rgba(205,145,95,0.35)";

  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const tiltX = useSpring(rotateX, { stiffness: 300, damping: 22 });
  const tiltY = useSpring(rotateY, { stiffness: 300, damping: 22 });
  function handleMove(e: MouseEvent<HTMLDivElement>) {
    if (reduce) return;
    const rect = e.currentTarget.getBoundingClientRect();
    rotateY.set(((e.clientX - rect.left) / rect.width - 0.5) * 8);
    rotateX.set(-((e.clientY - rect.top) / rect.height - 0.5) * 8);
  }
  function handleLeave() {
    rotateX.set(0);
    rotateY.set(0);
  }

  return (
    <motion.div
      variants={reduce ? undefined : podiumItem}
      whileHover={reduce ? undefined : { y: -5 }}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      transition={{ type: "spring", stiffness: 400, damping: 26 }}
      className="flex flex-col items-center rounded-2xl border px-2 pb-4"
      style={{
        borderColor: match ? "var(--line-violet)" : isFirst ? "var(--line-strong)" : "var(--line)",
        background: isFirst
          ? "linear-gradient(180deg, rgba(255,122,45,0.12), var(--surface))"
          : "linear-gradient(180deg, var(--surface), var(--ground-2))",
        paddingTop: isFirst ? 20 : 34,
        marginBottom: isFirst ? 10 : 0,
        boxShadow: glow,
        rotateX: reduce ? 0 : tiltX,
        rotateY: reduce ? 0 : tiltY,
        transformPerspective: 700,
      }}
    >
      <Link
        href={guardianHref(guardian.displayName)}
        className="group flex w-full flex-col items-center"
        style={{ color: "inherit", textDecoration: "none" }}
      >
      {isFirst && (
        <motion.div
          animate={reduce ? undefined : { y: [0, -3, 0] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
          className="relative mb-1.5"
        >
          <Crown size={20} strokeWidth={1.6} style={{ color: "var(--gold)" }} />
          <RecordBurst active={newRecord && !reduce} />
        </motion.div>
      )}
      <div className="relative">
        <GuardianDot big={isFirst} />
        <span
          className="font-mono-num absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px]"
          style={{ background: "var(--ground)", color: MEDAL[rank], border: `1px solid ${MEDAL[rank]}` }}
        >
          {rank + 1}
        </span>
      </div>
      <span
        className="mt-3 max-w-full truncate px-1 text-center text-[13px] sm:text-[14px]"
        style={{ color: "var(--warm-white)" }}
        title={guardian.displayName}
      >
        {guardian.displayName}
      </span>
      <div className="mt-1.5">
        <Brasas value={guardian.brasas} reduce={reduce} accent={isFirst} />
      </div>
      <div className="mt-2">
        <Badge brasas={guardian.brasas} d={d} />
      </div>
      {typeof guardian.gamesPlayed === "number" && (
        <span
          className="max-h-0 overflow-hidden text-[11px] opacity-0 transition-all duration-300 group-hover:mt-1.5 group-hover:max-h-4 group-hover:opacity-100"
          style={{ color: "var(--ash-dim)" }}
        >
          {guardian.gamesPlayed} {d.rounds}
        </span>
      )}
      </Link>
    </motion.div>
  );
}

// Shows briefly after a live poll reorders the list — "this row moved" instead of a row just
// silently sliding to a new spot via layout animation with no explanation why.
function RankChangeArrow({ delta }: { delta?: number }) {
  if (!delta) return null;
  const up = delta > 0;
  return (
    <motion.span
      initial={{ opacity: 0, y: up ? 3 : -3 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      aria-hidden
      style={{ color: up ? "var(--spark)" : "#ff8a7a" }}
    >
      {up ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
    </motion.span>
  );
}

/* ------------------------------------------------------------- How it works */

// A connected, numbered sequence instead of a flat card grid — the 7 systems are steps in one
// chain (fogata → seats → minigame → brasas → HUD → invites → anti-cheat), so the layout now
// says that: a spine that fills in as you scroll past it, with each system as a lit node on it.
function HowItWorks({ d, reduce }: { d: Dict; reduce: boolean }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: trackRef, offset: ["start 0.85", "end 0.6"] });
  const fill = useTransform(scrollYProgress, [0, 1], ["0%", "100%"]);

  return (
    <section className="relative z-10 mt-20">
      <div className="mb-8 text-center">
        <div className="eyebrow">{d.howEyebrow}</div>
        <h2 className="font-serif-display mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          {d.howTitle}
        </h2>
      </div>
      <div ref={trackRef} className="relative">
        <div
          aria-hidden
          className="absolute left-[19px] top-2 bottom-2 w-px sm:left-5"
          style={{ background: "var(--line)" }}
        />
        {!reduce && (
          <motion.div
            aria-hidden
            className="absolute left-[19px] top-2 w-px sm:left-5"
            style={{
              height: fill,
              background: "linear-gradient(180deg, var(--ember), var(--violet))",
              boxShadow: "0 0 12px rgba(255,150,60,0.5)",
            }}
          />
        )}
        <div className="flex flex-col gap-4">
          {d.systems.map((s, i) => (
            <motion.div
              key={s.name}
              className="relative flex items-start gap-4"
              initial={reduce ? undefined : { opacity: 0, x: -12 }}
              whileInView={reduce ? undefined : { opacity: 1, x: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.5, ease: EASE_OUT, delay: Math.min(i * 0.04, 0.24) }}
            >
              <span
                className="font-mono-num relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-[13px]"
                style={{ background: "var(--ground)", borderColor: "var(--line-strong)", color: "var(--ember)" }}
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="card flex-1 p-4">
                <h3 className="text-[15px] font-semibold" style={{ color: "var(--warm-white)" }}>
                  {s.name}
                </h3>
                <p className="mt-1 text-[13.5px]" style={{ color: "var(--ash)" }}>
                  {s.blurb}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- Primitives */

export function GuardianDot({ big = false }: { big?: boolean }) {
  const s = big ? 40 : 22;
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full"
      style={{
        width: s,
        height: s,
        background: "radial-gradient(circle at 35% 30%, var(--spark), var(--ember) 72%)",
        boxShadow: "0 0 14px rgba(255,150,60,0.5)",
      }}
    />
  );
}

export function Badge({ brasas, d }: { brasas: number; d: Dict }) {
  const b = badgeForBrasas(brasas, d);
  if (!b) return null;
  return (
    <span
      className="font-mono-num shrink-0 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wider"
      style={{ color: b.color, border: `1px solid ${b.color}`, opacity: 0.85 }}
    >
      {b.label}
    </span>
  );
}

export function Brasas({ value, reduce, accent = false }: { value: number; reduce: boolean; accent?: boolean }) {
  return (
    <span className="flex items-center gap-1.5" style={{ color: accent ? "var(--spark)" : "var(--amber)" }}>
      <Flame size={accent ? 16 : 14} strokeWidth={1.8} />
      <TickerNumber value={value} reduce={reduce} className="font-mono-num text-[14px] font-medium" />
    </span>
  );
}

function FooterStat({ label, value, reduce }: { label: string; value: number; reduce: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <TickerNumber value={value} reduce={reduce} className="font-mono-num text-[18px] font-semibold" />
      <span className="text-[12px]" style={{ color: "var(--ash-dim)" }}>
        {label}
      </span>
    </div>
  );
}

function FooterLink({
  href,
  label,
  external = false,
  disabled = false,
}: {
  href?: string;
  label: string;
  external?: boolean;
  disabled?: boolean;
}) {
  // A disabled entry is a real, honest state (e.g. the DCL scene isn't published yet) rather
  // than a live-looking link pointing at "#" that does nothing when clicked — an <a> without
  // an href is also naturally out of the tab order, so it doesn't masquerade as interactive.
  if (disabled) {
    return (
      <span
        className="inline-flex min-h-11 cursor-default items-center gap-1.5 rounded-lg border border-dashed px-4 font-mono-num text-[13px]"
        style={{ borderColor: "var(--line-violet)", color: "var(--ash-dim)" }}
      >
        {label}
      </span>
    );
  }
  return (
    <motion.a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      whileTap={TAP_PRESS}
      transition={SNAPPY}
      className="group inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 font-mono-num text-[13px] transition-colors hover:border-[var(--amber)]"
      style={{ borderColor: "var(--line-strong)", color: "var(--warm-white)" }}
    >
      {label}
      <ArrowUpRight
        size={14}
        className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
        style={{ color: "var(--amber)" }}
      />
    </motion.a>
  );
}

function WallShareButton({ d }: { d: Dict }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const title = `${d.titlePre} ${d.titleEm}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        /* fall through to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <motion.button
      type="button"
      onClick={share}
      whileTap={TAP_PRESS}
      transition={SNAPPY}
      className="group inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 font-mono-num text-[13px] transition-colors hover:border-[var(--amber)]"
      style={{ borderColor: "var(--line-strong)", color: "var(--warm-white)" }}
    >
      {copied ? d.cta.copied : d.cta.share}
      {copied ? (
        <Check size={14} style={{ color: "var(--gold)" }} />
      ) : (
        <Share2 size={14} className="transition-transform group-hover:scale-110" style={{ color: "var(--amber)" }} />
      )}
    </motion.button>
  );
}

/* ---------------------------------------------------- Ambient ember canvas */

// A tiny living flame inside the CTA — cheap (one icon, no canvas) stand-in for "there's a
// real fire in there," reinforcing the button is a portal into the actual mechanic.
function FlickerFlame({ reduce }: { reduce: boolean }) {
  return (
    <motion.span
      className="inline-flex"
      animate={reduce ? undefined : { scale: [1, 1.12, 0.96, 1.05, 1], rotate: [0, -3, 2, -1, 0] }}
      transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
    >
      <Flame size={18} fill="#1a0d04" style={{ color: "#1a0d04" }} />
    </motion.span>
  );
}

// Localized glow behind the hero card — slow-drifting warm radial blobs, distinct from the
// page-wide AmbientEmbers (which is faint/decorative everywhere). This one is meant to be
// felt: it's what gives the hero card weight instead of it reading as flat text on black.
function HeroGlow({ reduce }: { reduce: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);

    const blobs = [
      { baseX: 0.22, baseY: 0.15, r: 0.55, hue: "rgba(255,150,60,", speed: 0.0003, phase: 0, ampX: 0.1, ampY: 0.06 },
      { baseX: 0.82, baseY: 0.1, r: 0.42, hue: "rgba(139,124,255,", speed: 0.00036, phase: 2.1, ampX: 0.08, ampY: 0.07 },
      { baseX: 0.55, baseY: 0.9, r: 0.5, hue: "rgba(255,196,102,", speed: 0.00026, phase: 4.3, ampX: 0.09, ampY: 0.05 },
    ];

    // Reduced motion: one static frame instead of animating.
    const paintStatic = () => {
      const w = canvas.width, h = canvas.height;
      for (const b of blobs) {
        const cx = b.baseX * w, cy = b.baseY * h, r = b.r * Math.max(w, h);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, b.hue + "0.16)");
        g.addColorStop(1, b.hue + "0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    };

    const size = () => {
      canvas.width = parent.clientWidth * DPR;
      canvas.height = parent.clientHeight * DPR;
      // Resizing clears the canvas. The animated loop repaints on its next frame, but the
      // static frame has to be repainted here — the ResizeObserver's first callback (fired
      // right after observe()) was wiping it, leaving reduced-motion visitors with no glow.
      if (reduce) paintStatic();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(parent);

    if (reduce) return () => ro.disconnect();

    let raf = 0;
    // Pause while the hero card is scrolled out of view, not just while the tab is hidden.
    let onScreen = true;
    const frame = (t: number) => {
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const b of blobs) {
        const cx = (b.baseX + Math.sin(t * b.speed + b.phase) * b.ampX) * w;
        const cy = (b.baseY + Math.cos(t * b.speed * 0.8 + b.phase) * b.ampY) * h;
        const r = b.r * Math.max(w, h);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, b.hue + "0.14)");
        g.addColorStop(1, b.hue + "0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.globalCompositeOperation = "source-over";
      if (document.hidden || !onScreen) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    const resume = () => {
      if (!document.hidden && onScreen && !raf) raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver((entries) => {
      // Several entries can arrive in one callback (fast scroll out and back in): the last
      // one is the current state.
      onScreen = entries[entries.length - 1].isIntersecting;
      resume();
    });
    io.observe(parent);
    document.addEventListener("visibilitychange", resume);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", resume);
    };
  }, [reduce]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}

// How far the ember layer drifts down as the page scrolls (subtle parallax).
const EMBER_PARALLAX = 140;

export function AmbientEmbers({ reduce }: { reduce: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 800], [0, EMBER_PARALLAX]);

  useEffect(() => {
    if (reduce) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    let last = 0;
    let spawnDebt = 0;
    // Embers per second and the live cap scale with the viewport area: a phone gets about a
    // third of a laptop's embers instead of the same count packed into a smaller screen.
    let rate = 0;
    let cap = 0;
    const parts: { x: number; y: number; vy: number; life: number; decay: number; size: number; hue: number; ph: number }[] = [];

    // The layer is EMBER_PARALLAX px taller than the viewport and starts that far above it,
    // so the parallax shift never uncovers a band of the screen. Embers are born just below
    // the visible bottom edge (which moves up the canvas as the layer shifts down).
    const size = () => {
      canvas.width = window.innerWidth * DPR;
      canvas.height = (window.innerHeight + EMBER_PARALLAX) * DPR;
      const area = Math.min(Math.max((window.innerWidth * window.innerHeight) / (1280 * 800), 0.3), 1.6);
      rate = 34 * area;
      cap = Math.round(380 * area);
    };
    size();
    window.addEventListener("resize", size);

    const frame = (t: number) => {
      // Time-based so a 120 Hz screen gets the same motion and density as a 60 Hz one.
      const dt = last ? Math.min((t - last) / 1000, 0.05) : 1 / 60;
      last = t;
      const w = canvas.width, h = canvas.height;
      const bottom = (window.innerHeight + EMBER_PARALLAX - y.get()) * DPR;
      ctx.clearRect(0, 0, w, h);
      spawnDebt += rate * dt;
      while (spawnDebt >= 1 && parts.length < cap) {
        spawnDebt -= 1;
        parts.push({
          x: Math.random() * w,
          y: bottom + 10 * DPR,
          vy: -(18 + Math.random() * 52),
          life: 1,
          decay: 1 / (7 + Math.random() * 6),
          size: 0.6 + Math.random() * 1.9,
          hue: 20 + Math.random() * 26,
          ph: Math.random() * 6.28,
        });
      }
      if (spawnDebt > 1) spawnDebt = 1;
      ctx.globalCompositeOperation = "lighter";
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.y += p.vy * DPR * dt;
        p.x += Math.sin(p.y * 0.01 + p.ph) * 30 * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0 || p.y < -20) { parts.splice(i, 1); continue; }
        // Quick fade-in at birth, then a slow fade as it cools on the way up.
        const a = Math.min(1, (1 - p.life) * 10) * Math.sqrt(p.life) * 0.62;
        const r = p.size * DPR;
        ctx.fillStyle = `hsl(${p.hue},100%,62%)`;
        // Soft halo on the bigger embers so they read as glowing, not as flat dots.
        if (p.size > 1.6) {
          ctx.globalAlpha = a * 0.16;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 3.2, 0, 6.28);
          ctx.fill();
        }
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, 6.28);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      // Stop scheduling while the tab is hidden — a background tab burning CPU/battery on a
      // purely decorative animation nobody can see is wasted work, browser throttling aside.
      if (document.hidden) {
        raf = 0;
        last = 0;
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    const resume = () => {
      if (!document.hidden && !raf) raf = requestAnimationFrame(frame);
    };
    document.addEventListener("visibilitychange", resume);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [reduce, y]);

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 bottom-0 -z-10"
      style={{ top: -EMBER_PARALLAX, y: reduce ? 0 : y }}
    >
      <canvas ref={canvasRef} className="h-full w-full opacity-70" />
    </motion.div>
  );
}
