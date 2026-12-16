"use client";
import { useEffect, useState } from "react";
import { formatDuration, formatWorkTime } from "@/lib/tickets/board";
import { normalizeStatus, statusStyle } from "@/lib/tickets/status";
import styles from "./dashboard.module.css";

export default function TeamQueuePanel() {
  const [state, setState] = useState({ status: "loading", members: [], total: 0, overflow: false, fetchedAt: null });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState({});
  const [now, setNow] = useState(0);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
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
    return () => {
      clearInterval(interval);
      controller.abort();
    };
  }, [generation]);

  const search = query.trim().toLowerCase();
  const matchesTicket = ticket => !search || [ticket.customer, ticket.title, ticket.category].some(value => (value || "").toLowerCase().includes(search));
  const visible = state.members.map(member => ({ ...member,
    queues: (member.queues || []).map(ticket => ({ ...ticket }))
      .filter(ticket => (member.name || "").toLowerCase().includes(search) || matchesTicket(ticket)),
  }));
  const total = visible.flatMap(member => member.queues).filter(ticket => ticket.active).length;

  return (
    <section className={`${styles.panel} ${styles.teamSection}`} aria-labelledby="team-queue-heading">
      <div className={styles.panelHeader}>
        <div>
          <h2 id="team-queue-heading" className={styles.panelTitle}>Antrean Tim</h2>
          <p className={styles.panelDesc}>Kasus yang sedang ditangani, waktu mulai penugasan, dan jadwal shift hari ini.</p>
        </div>
        {state.fetchedAt && <span className={styles.teamNote} role="status">{state.status === "refreshing" ? "Memperbarui..." : now ? `Diperbarui ${formatWorkTime(state.fetchedAt)} WIB` : ""}</span>}
      </div>
      {state.status === "loading" ? <div className={styles.emptyState} role="status">Memuat antrean tim...</div>
        : state.status === "error" ? <div className={styles.teamError} role="alert">Gagal memuat antrean tim. {state.error} <button type="button" className={styles.textActionBtn} onClick={() => setGeneration(value => value + 1)}>Coba lagi</button></div>
        : <p className={`${styles.panelDesc} ${styles.teamCount}`} role="status">{total} antrean aktif{state.overflow ? " (sebagian dari daftar)" : ""}</p>}
      {state.members.length > 0 && <>
        <div className={styles.teamToolbar}>
          <label htmlFor="team-queue-filter" className="sr-only">Cari tim, tiket, customer, atau kategori</label>
          <input id="team-queue-filter" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari tim, tiket, customer, kategori..." className={styles.teamSearch} />
        </div>
        {!visible.some(member => member.queues.length > 0) ? <div className={styles.emptyState}>
          {search ? <>Tidak ada antrean yang cocok dengan pencarian. <button type="button" className={styles.textActionBtn} onClick={() => setQuery("")}>Hapus pencarian</button></> : "Belum ada tiket tercatat pada antrean hari ini."}
        </div> : visible.map(member => {
          const queues = member.queues;
          if (!queues.length) return null;
          const active = queues.filter(ticket => ticket.active).length;
          const expanded = !!open[member.id];
          const name = member.name || member.email || `Tim #${member.id}`;
          const done = queues.filter(ticket => ticket.status === "Resolved" || ticket.status === "Closed").length;
          return <article key={member.id} className={styles.teamMember}>
            <header className={styles.teamMemberHead}>
              <div className={styles.teamMemberMeta}>
                <h3 className={styles.teamName}>{name}</h3>
                <span className={styles.teamDept}>{member.department?.name || "Tanpa departemen"}</span>
                {member.shift && <span className={styles.teamShift}>{member.shift.name || "Shift"}{member.shift.startTime && ` ${member.shift.startTime}${member.shift.endTime ? `–${member.shift.endTime}` : ""}`}, {member.shift.date}</span>}
              </div>
              <span className={styles.teamCount}>{active} antrean aktif{done ? ` · ${done} selesai` : ""}</span>
            </header>
            {!member.shift && <p className={styles.teamNote}>{member.shiftDayOff ? "Tidak bertugas (hari libur). Kasus tetap ditampilkan." : "Belum ada jadwal shift hari ini. Kasus tetap ditampilkan."}</p>}
            <button type="button" className={`${styles.textActionBtn} ${styles.teamToggle}`} aria-expanded={expanded} aria-controls={`team-member-${member.id}`} onClick={() => setOpen(previous => ({ ...previous, [member.id]: !previous[member.id] }))}>{expanded ? "Sembunyikan antrean" : "Lihat antrean"}</button>
            {expanded && <ul id={`team-member-${member.id}`} className={styles.teamList}>
              {queues.map(ticket => <li key={ticket.id} className={styles.teamItem}>
                <div className={styles.teamMemberMeta}>
                  <a href={`/tickets/${ticket.id}`} className={styles.trackingCode}>{ticket.trackingId || `#${ticket.id}`}</a>
                  <span className={styles.pill} style={{ ...statusStyle(ticket.status), border: "1px solid" }}>{normalizeStatus(ticket.status)}</span>
                  {ticket.category && <span className={styles.pill}>{ticket.category}</span>}
                </div>
                <a href={`/tickets/${ticket.id}`} className={styles.queueTitle}>{ticket.title}</a>
                {ticket.customer !== "-" && <p className={styles.teamNote}>{ticket.customer}</p>}
                <div className={styles.teamWhen}>
                  <span>Mulai <strong className={styles.workTime}>{formatWorkTime(ticket.startedAt)} WIB</strong></span>
                  {ticket.endedAt && !ticket.active ? <span>Selesai <strong className={styles.workTime}>{formatWorkTime(ticket.endedAt)} WIB</strong></span>
                    : ticket.active && now ? <span>Durasi <strong className={styles.workTime}>{formatDuration(now - ticket.startedAt)}</strong></span> : null}
                </div>
              </li>)}
            </ul>}
          </article>;
        })}
      </>}
    </section>
  );
}
