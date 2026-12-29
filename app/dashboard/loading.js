import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import styles from "./dashboard.module.css";

export default function DashboardLoading() {
  return (
    <main className="container ui-static-ce99c5c81b" aria-busy="true" aria-label="Memuat dashboard">
      <div className={styles.panel} style={{ marginBottom: "1rem" }}>
        <Skeleton height={28} width={220} />
        <Skeleton height={16} width={340} style={{ marginTop: 8 }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className={styles.panel}>
            <Skeleton height={14} width="60%" />
            <Skeleton height={30} width="45%" style={{ marginTop: 8 }} />
          </div>
        ))}
      </div>
      <div className={styles.panel}>
        <Skeleton height={22} width={180} style={{ marginBottom: 12 }} />
        <Skeleton count={5} height={42} style={{ marginBottom: 8 }} />
      </div>
    </main>
  );
}
