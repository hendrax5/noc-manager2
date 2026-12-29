"use client";
import { useEffect, useState } from "react";
import { formatDuration, formatWorkTime } from "@/lib/tickets/board";
import { normalizeStatus, statusStyle } from "@/lib/tickets/status";
import styles from "./dashboard.module.css";

const WARN_MS = 90 * 60000;
const CRIT_MS = 180 * 60000;
const ALL_CATEGORIES = "Semua";

const memberLabel = member => member.name || member.email || `Tim #${member.id}`;
const memberDept = member => member.department?.name || "Tanpa departemen";

function durationTone(ms, styleMap) {
  if (ms >= CRIT_MS) return styleMap.teamDurCrit;
  if (ms >= WARN_MS) return styleMap.teamDurWarn;
  return styleMap.teamDurOk;
}

function loadBarColor(count) {
  if (count >= 5) return "var(--ui-danger)";
  if (count >= 3) return "var(--ui-warning)";
  return "var(--ui-success)";
}

/** Isolated ticking leaf so elapsed updates never re-render the full queue panel. */
function ElapsedTimer({ startedAt, initialNow, className = "" }) {
  const [now, setNow] = useState(initialNow || 0);
  useEffect(() => {
    const tick = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        setNow(Date.now());
      }
    };
    tick();
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, [startedAt]);

  if (!now) return null;
  const elapsed = Math.max(0, now - startedAt);
  return <span className={`${className} ${durationTone(elapsed, styles)}`}>{formatDuration(elapsed)}</span>;
}

export default function TeamQueuePanel() {
  const [state, setState] = useState({ status: "loading", members: [], total: 0, overflow: false, fetchedAt: null });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [selectedId, setSelectedId] = useState(null);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      setState(prev => ({ ...prev, status: prev.fetchedAt ? "refreshing" : "loading", error: "" }));
      try {
        const response = await fetch("/api/dashboard/team-queue", { cache: "no-store", signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !Array.isArray(data.members)) throw new Error(data.error || "Gagal memuat antrean tim.");
        if (controller.signal.aborted) return;
        setState({ status: "ready", members: data.members, total: data.total, overflow: data.overflow, fetchedAt: data.fetchedAt });
      } catch (err) {
        if (!controller.signal.aborted) setState(prev => ({ ...prev, status: "error", error: err.message }));
      }
    }
    load();
    const interval = setInterval(load, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      controller.abort();
    };
  }, [generation]);

  const refNow = state.fetchedAt ? new Date(state.fetchedAt).getTime() : 0;
  const search = query.trim().toLowerCase();
  const activeOnlyMembers = state.members
    .map(member => ({
      ...member,
      queues: (member.queues || []).filter(ticket => ticket.active !== false),
    }))
    .filter(member => member.queues.length > 0);

  const categories = [ALL_CATEGORIES, ...new Set(activeOnlyMembers.flatMap(member => member.queues.map(ticket => ticket.category).filter(Boolean)))];
  const activeCategory = categories.includes(category) ? category : ALL_CATEGORIES;

  const visible = activeOnlyMembers
    .map(member => ({
      ...member,
      queues: member.queues.filter(ticket => {
        const catOk = activeCategory === ALL_CATEGORIES || ticket.category === activeCategory;
        const memberMatch = [member.name, member.email, member.department?.name].some(value => (value || "").toLowerCase().includes(search));
        const ticketMatch = !search || [ticket.trackingId, ticket.customer, ticket.title, ticket.category].some(value => (value || "").toLowerCase().includes(search));
        return catOk && (memberMatch || ticketMatch);
      }),
    }))
    .filter(member => member.queues.length > 0)
    .sort((a, b) => b.queues.length - a.queues.length || (Math.min(...a.queues.map(t => t.startedAt)) - Math.min(...b.queues.map(t => t.startedAt))));

  const allTickets = visible.flatMap(member => member.queues);
  const overCrit = refNow ? allTickets.filter(ticket => refNow - ticket.startedAt >= CRIT_MS).length : 0;
  const oldestMs = refNow && allTickets.length ? Math.max(...allTickets.map(ticket => refNow - ticket.startedAt)) : 0;
  const maxLoad = visible.length ? Math.max(...visible.map(member => member.queues.length), 1) : 1;
  const activeMember = visible.find(member => member.id === selectedId) || visible[0] || null;

  return (
    <section className={`${styles.panel} ${styles.teamSection}`} aria-labelledby="team-queue-heading">
      <div className={styles.panelHeader}>
        <div>
          <h2 id="team-queue-heading" className={styles.panelTitle}>Antrean Tim</h2>
          <p className={styles.panelDesc}>Hanya menampilkan personel dan kasus yang masih berjalan saat ini.</p>
        </div>
        {state.fetchedAt && (
          <span className={styles.teamNote} role="status">
            {state.status === "refreshing" ? "Memperbarui..." : `Diperbarui ${formatWorkTime(state.fetchedAt)} WIB`}
          </span>
        )}
      </div>

      {state.status === "loading" ? (
        <div className={styles.emptyState} role="status">Memuat antrean tim...</div>
      ) : state.status === "error" ? (
        <div className={styles.teamError} role="alert">
          Gagal memuat antrean tim. {state.error}{" "}
          <button type="button" className={styles.textActionBtn} onClick={() => setGeneration(value => value + 1)}>Coba lagi</button>
        </div>
      ) : (
        <>
          <div className={styles.teamSummary}>
            <span className={styles.teamStatPill}>
              <span className={`${styles.teamDot} ${styles.teamDotOk}`} aria-hidden="true" />
              {visible.length} personel aktif
            </span>
            <span className={styles.teamStatPill}>
              {allTickets.length} kasus berjalan{state.overflow ? " (sebagian dari daftar)" : ""}
            </span>
            {overCrit > 0 && (
              <span className={styles.teamStatPill}>
                <span className={`${styles.teamDot} ${styles.teamDotCrit}`} aria-hidden="true" />
                {overCrit} kasus &ge; 3 jam
              </span>
            )}
            {oldestMs > 0 && (
              <span className={styles.teamStatPill}>
                Terlama: <span className={styles.workTime}>{formatDuration(oldestMs)}</span>
              </span>
            )}
          </div>

          {activeOnlyMembers.length > 0 && (
            <div className={styles.teamToolbar}>
              <label htmlFor="team-queue-filter" className="sr-only">Cari tim, tiket, customer, atau kategori</label>
              <input
                id="team-queue-filter"
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Cari tim, tiket, customer, kategori..."
                className={styles.teamSearch}
              />
              {categories.length > 2 && (
                <div className={styles.teamChips} role="group" aria-label="Filter kategori">
                  {categories.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      className={`${styles.teamChip} ${activeCategory === cat ? styles.teamChipActive : ""}`}
                      aria-pressed={activeCategory === cat}
                      onClick={() => setCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!visible.length ? (
            <div className={styles.emptyState}>
              {search || activeCategory !== ALL_CATEGORIES ? (
                <>
                  Tidak ada antrean aktif yang cocok dengan filter.{" "}
                  <button
                    type="button"
                    className={styles.textActionBtn}
                    onClick={() => { setQuery(""); setCategory(ALL_CATEGORIES); }}
                  >
                    Reset filter
                  </button>
                </>
              ) : "Tidak ada kasus yang sedang berjalan saat ini."}
            </div>
          ) : (
            <div className={styles.teamSplit}>
              <div className={styles.teamRoster} role="group" aria-label="Daftar personel aktif">
                {visible.map(member => {
                  const name = memberLabel(member);
                  const isSelected = activeMember?.id === member.id;
                  const oldestStart = Math.min(...member.queues.map(ticket => ticket.startedAt));
                  return (
                    <button
                      key={member.id}
                      type="button"
                      aria-pressed={isSelected}
                      className={`${styles.teamRosterItem} ${isSelected ? styles.teamRosterItemActive : ""}`}
                      onClick={() => setSelectedId(member.id)}
                    >
                      <div className={styles.teamRosterTop}>
                        <span className={styles.teamName}>{name}</span>
                        <span className={styles.teamCountBadge}>{member.queues.length} aktif</span>
                      </div>
                      <div className={styles.teamRosterSub}>
                        <span>{memberDept(member)}</span>
                        <ElapsedTimer startedAt={oldestStart} initialNow={refNow} className={styles.workTime} />
                      </div>
                      <div className={styles.teamLoadBar} aria-hidden="true">
                        <div
                          className={styles.teamLoadFill}
                          style={{
                            width: `${(member.queues.length / maxLoad) * 100}%`,
                            background: loadBarColor(member.queues.length),
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeMember && (
                <div className={styles.teamDetail}>
                  <header className={styles.teamDetailHead}>
                    <div>
                      <h3 className={styles.teamDetailName}>
                        {memberLabel(activeMember)}
                      </h3>
                      <p className={styles.teamNote}>
                        {memberDept(activeMember)}
                        {" · "}
                        {activeMember.shift
                          ? `${activeMember.shift.name || "Shift"}${activeMember.shift.startTime ? ` ${activeMember.shift.startTime}${activeMember.shift.endTime ? `–${activeMember.shift.endTime}` : ""}` : ""}`
                          : activeMember.shiftDayOff
                            ? "Tidak bertugas (hari libur)"
                            : "Belum ada jadwal shift hari ini"}
                      </p>
                    </div>
                    <span className={styles.teamStatPill}>{activeMember.queues.length} kasus berjalan</span>
                  </header>

                  <ul className={styles.teamDetailList}>
                    {[...activeMember.queues]
                      .sort((a, b) => a.startedAt - b.startedAt)
                      .map(ticket => (
                        <li key={ticket.id} className={styles.teamCaseCard}>
                          <div className={styles.teamCaseMain}>
                            <div className={styles.teamMemberMeta}>
                              <a href={`/tickets/${ticket.id}`} className={styles.trackingCode}>
                                {ticket.trackingId || `#${ticket.id}`}
                              </a>
                              <span className={styles.pill} style={{ ...statusStyle(ticket.status), border: "1px solid" }}>
                                {normalizeStatus(ticket.status)}
                              </span>
                              {ticket.category && <span className={styles.pill}>{ticket.category}</span>}
                            </div>
                            <a href={`/tickets/${ticket.id}`} className={styles.queueTitle}>{ticket.title}</a>
                            <p className={styles.teamNote}>
                              {ticket.customer !== "-" ? `${ticket.customer} · ` : ""}
                              Mulai <strong className={styles.workTime}>{formatWorkTime(ticket.startedAt)} WIB</strong>
                            </p>
                          </div>
                          <div className={styles.teamCaseTimer}>
                            <div className={styles.teamCaseDuration}>
                              <ElapsedTimer startedAt={ticket.startedAt} initialNow={refNow} />
                            </div>
                            <span className={styles.teamNote}>berjalan</span>
                          </div>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
