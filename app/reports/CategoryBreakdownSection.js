'use client';
import styles from './kinerja.module.css';
import {fmtMinutes, fmtNumber, fmtPercent, formatDeltaBadge, polarityClass} from './kinerjaFormat';

/**
 * Reusable JobCategory breakdown table with period comparison deltas and
 * interactive drill-down selection (shared between Team and Member views).
 */
export default function CategoryBreakdownSection({
  headingId = 'category-breakdown-heading',
  title = 'Rincian per kategori pekerjaan',
  subtitle,
  rows = [],
  totals = null,
  selectedCategory = 'all',
  onSelectCategory,
  curLabel = '',
  cmpLabel = '',
  unassignedCount = 0,
  emptyActionLabel = 'Reset filter ke semua kategori',
  onResetFilters,
}) {
  const curTotals = totals?.current;

  return (
    <section className={styles.sectionBlock} aria-labelledby={headingId}>
      <div className={styles.sectionHeader}>
        <div>
          <h2 id={headingId}>{title}</h2>
          {subtitle && <p className={styles.sectionNote}>{subtitle}</p>}
        </div>
        {selectedCategory !== 'all' && onSelectCategory && (
          <button
            type="button"
            className="secondary-btn"
            onClick={() => onSelectCategory('all')}
          >
            Semua kategori
          </button>
        )}
      </div>

      {!rows.length ? (
        <div className={styles.emptyPanel}>
          <p>
            Belum ada tiket selesai dengan catatan kategori untuk periode {curLabel}
            {cmpLabel ? ` maupun ${cmpLabel}` : ''} pada filter saat ini.
          </p>
          {onResetFilters && (
            <button type="button" className="secondary-btn" onClick={onResetFilters}>
              {emptyActionLabel}
            </button>
          )}
        </div>
      ) : (
        <div
          className={styles.tableWrap}
          role="region"
          aria-label={`Tabel ${title}`}
          tabIndex={0}
        >
          <table>
            <caption>
              Performa operasional berdasarkan kategori pekerjaan ({curLabel} vs {cmpLabel})
            </caption>
            <thead>
              <tr>
                <th scope="col">Kategori</th>
                <th scope="col">Selesai ({curLabel})</th>
                <th scope="col">Median Respons</th>
                <th scope="col">Median TTR</th>
                <th scope="col">Patuh SLA</th>
                <th scope="col">Poin Tiket</th>
                {onSelectCategory && <th scope="col">Telusuri</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const isSelected = selectedCategory === row.key;
                const dRes = formatDeltaBadge(row.deltas?.resolved, {kind: 'count'});
                const dResp = formatDeltaBadge(row.deltas?.medianResponseMinutes, {kind: 'minutes'});
                const dTtr = formatDeltaBadge(row.deltas?.medianTtrMinutes, {kind: 'minutes'});
                const dSla = formatDeltaBadge(row.deltas?.slaCleanPct, {kind: 'pp'});
                const dPts = formatDeltaBadge(row.deltas?.points, {kind: 'count'});

                return (
                  <tr
                    key={row.key}
                    className={isSelected ? styles.categoryRowActive : undefined}
                  >
                    <th scope="row">
                      <span className={styles.cellMain}>{row.name}</span>
                      <span className={styles.cellSub}>
                        vs {cmpLabel}: {fmtNumber(row.previous?.resolved ?? 0, 0)} tiket
                      </span>
                    </th>
                    <td>
                      <span className={styles.cellMain}>{fmtNumber(row.resolved, 0)}</span>
                      <span className={`${styles.deltaBadge} ${polarityClass(styles, dRes.polarity)}`}>
                        {dRes.text}
                      </span>
                    </td>
                    <td>
                      <span className={styles.cellMain}>{fmtMinutes(row.medianResponseMinutes)}</span>
                      <span className={styles.cellSub}>
                        {row.deltas?.medianResponseMinutes?.status === 'available'
                          ? dResp.text
                          : row.responseSampleCount
                            ? `${row.responseSampleCount} sampel`
                            : 'Belum ada sampel'}
                      </span>
                    </td>
                    <td>
                      <span className={styles.cellMain}>{fmtMinutes(row.medianTtrMinutes)}</span>
                      <span className={styles.cellSub}>
                        {row.medianHandleMinutes != null
                          ? `Penanganan: ${fmtMinutes(row.medianHandleMinutes)}`
                          : row.deltas?.medianTtrMinutes?.status === 'available'
                            ? dTtr.text
                            : 'Belum ada sampel'}
                      </span>
                    </td>
                    <td>
                      <span className={styles.cellMain}>{fmtPercent(row.slaCleanPct)}</span>
                      <span className={styles.cellSub}>
                        {row.resolved > 0
                          ? `${row.slaCleanCount}/${row.resolved} bersih${row.deltas?.slaCleanPct?.status === 'available' ? ` (${dSla.text})` : ''}`
                          : 'Belum ada tiket'}
                      </span>
                    </td>
                    <td>
                      <span className={styles.cellMain}>{fmtNumber(row.points, 0)}</span>
                      <span className={styles.cellSub}>
                        {row.deltas?.points?.status === 'available'
                          ? dPts.text
                          : `vs ${cmpLabel}: ${fmtNumber(row.previous?.points ?? 0, 0)}`}
                      </span>
                    </td>
                    {onSelectCategory && (
                      <td>
                        <button
                          type="button"
                          className={styles.pillBtn}
                          aria-pressed={isSelected}
                          onClick={() => onSelectCategory(isSelected ? 'all' : row.key)}
                        >
                          {isSelected ? 'Terpilih' : 'Detail tiket'}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {curTotals && (
              <tfoot>
                <tr className={styles.categoryFooterRow}>
                  <th scope="row">Total terfilter</th>
                  <td>{fmtNumber(curTotals.resolved, 0)}</td>
                  <td>{fmtMinutes(curTotals.medianResponseMinutes)}</td>
                  <td>{fmtMinutes(curTotals.medianTtrMinutes)}</td>
                  <td>{fmtPercent(curTotals.slaCleanPct)}</td>
                  <td>{fmtNumber(curTotals.points, 0)}</td>
                  {onSelectCategory && (
                    <td>
                      {selectedCategory !== 'all' ? (
                        <button
                          type="button"
                          className={styles.pillBtn}
                          onClick={() => onSelectCategory('all')}
                        >
                          Semua
                        </button>
                      ) : (
                        'Semua'
                      )}
                    </td>
                  )}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {unassignedCount > 0 && (
        <p className={styles.sectionNoteSpaced}>
          Catatan: terdapat {fmtNumber(unassignedCount, 0)} tiket selesai pada bulan {curLabel} yang belum memiliki PIC sehingga tidak masuk ke hitungan anggota.
        </p>
      )}
    </section>
  );
}
