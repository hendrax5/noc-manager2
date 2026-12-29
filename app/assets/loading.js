import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";

export default function AssetsLoading() {
  return (
    <main className="container" aria-busy="true" aria-label="Memuat Assets & Services">
      <div style={{ marginBottom: "1rem" }}>
        <Skeleton height={28} width={240} />
        <Skeleton height={16} width={360} style={{ marginTop: 8 }} />
      </div>
      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1rem" }}>
        {[0, 1, 2, 3].map((idx) => (
          <Skeleton key={idx} height={36} width={130} />
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} style={{ padding: "1rem", borderRadius: 10, border: "1px solid var(--ui-line, #e2e8f0)" }}>
            <Skeleton height={14} width="60%" />
            <Skeleton height={28} width="40%" style={{ marginTop: 8 }} />
          </div>
        ))}
      </div>
      <Skeleton count={6} height={44} style={{ marginBottom: 8 }} />
    </main>
  );
}
