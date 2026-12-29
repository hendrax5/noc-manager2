"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";

const SCOPE_GROUPS = [
  {
    title: "Tiket & Laporan",
    items: [
      { key: "tickets:read", label: "Baca tiket" },
      { key: "tickets:write", label: "Buat & ubah tiket" },
      { key: "reports:read", label: "Baca laporan & SLA" },
      { key: "dashboard:read", label: "Baca ringkasan dashboard" },
    ],
  },
  {
    title: "Aset & Unggahan",
    items: [
      { key: "assets:read", label: "Baca aset" },
      { key: "assets:write", label: "Ubah aset" },
      { key: "uploads:write", label: "Unggah lampiran" },
    ],
  },
  {
    title: "Otomasi & Jadwal",
    items: [
      { key: "workflows:read", label: "Baca workflow" },
      { key: "workflows:write", label: "Jalankan & ubah workflow" },
      { key: "schedules:read", label: "Baca jadwal shift" },
      { key: "schedules:write", label: "Ubah jadwal shift" },
    ],
  },
  {
    title: "Meeting & Pengetahuan",
    items: [
      { key: "meetings:read", label: "Baca meeting" },
      { key: "meetings:write", label: "Buat & ubah meeting" },
      { key: "knowledge:read", label: "Baca knowledge base" },
      { key: "knowledge:write", label: "Buat & ubah knowledge base" },
    ],
  },
];

const STATUS_META = {
  active: {
    label: "Aktif",
    background: "var(--ui-success-bg)",
    color: "var(--ui-success)",
    border: "1px solid var(--ui-success)",
  },
  revoked: {
    label: "Dicabut",
    background: "var(--ui-danger-bg)",
    color: "var(--ui-danger)",
    border: "1px solid var(--ui-danger)",
  },
  expired: {
    label: "Kedaluwarsa",
    background: "var(--ui-warning-bg)",
    color: "var(--ui-warning)",
    border: "1px solid var(--ui-warning)",
  },
};

function formatWibDate(value) {
  if (!value) return "Belum pernah";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(date)} WIB`;
}

function sameScopeSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export default function PersonalTokensSection() {
  const [tokens, setTokens] = useState([]);
  const [availableScopes, setAvailableScopes] = useState([]);
  const [presets, setPresets] = useState([]);
  const [expiryOptions, setExpiryOptions] = useState([30, 90, 365]);
  const [maxActive, setMaxActive] = useState(10);
  const [activeCount, setActiveCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState([]);
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);

  const [revealedToken, setRevealedToken] = useState(null);
  const [copyState, setCopyState] = useState("idle");

  const [confirmRevokeId, setConfirmRevokeId] = useState(null);
  const [revokingId, setRevokingId] = useState(null);

  const revealInputRef = useRef(null);
  const copyTimerRef = useRef(null);

  const loadTokens = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const res = await fetch("/api/profile/tokens", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Gagal memuat token akses pribadi.");
      }
      setTokens(Array.isArray(data.tokens) ? data.tokens : []);
      setActiveCount(typeof data.activeCount === "number" ? data.activeCount : 0);
      setMaxActive(typeof data.maxActive === "number" ? data.maxActive : 10);
      setAvailableScopes(Array.isArray(data.availableScopes) ? data.availableScopes : []);
      setPresets(Array.isArray(data.presets) ? data.presets : []);
      if (Array.isArray(data.expiryOptions) && data.expiryOptions.length > 0) {
        setExpiryOptions(data.expiryOptions);
      }
      if (typeof data.defaultExpiryDays === "number" && !silent) {
        setExpiresInDays(data.defaultExpiryDays);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || "Gagal memuat token akses pribadi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTokens();
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [loadTokens]);

  useEffect(() => {
    if (confirmRevokeId === null) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setConfirmRevokeId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmRevokeId]);

  const groupedScopes = useMemo(() => {
    const allowedSet = new Set(availableScopes);
    const covered = new Set();
    const groups = SCOPE_GROUPS.map((group) => {
      const items = group.items.filter((item) => {
        if (allowedSet.size > 0 && !allowedSet.has(item.key)) return false;
        covered.add(item.key);
        return true;
      });
      return { title: group.title, items };
    }).filter((group) => group.items.length > 0);

    const extras = availableScopes
      .filter((scope) => !covered.has(scope))
      .map((scope) => ({ key: scope, label: scope }));
    if (extras.length > 0) {
      groups.push({ title: "Lainnya", items: extras });
    }
    return groups;
  }, [availableScopes]);

  const quotaReached = activeCount >= maxActive;

  const toggleScope = (scope) => {
    setFormError(null);
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    );
  };

  const applyPreset = (preset) => {
    setFormError(null);
    setSelectedScopes((prev) =>
      sameScopeSet(prev, preset.scopes) ? [] : [...preset.scopes]
    );
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    setFormError(null);
    setActionMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Nama token wajib diisi.");
      return;
    }
    if (selectedScopes.length === 0) {
      setFormError("Pilih minimal satu cakupan (scope) sebelum membuat token.");
      return;
    }
    if (quotaReached) {
      setFormError(`Batas maksimum ${maxActive} token aktif telah tercapai. Cabut token yang tidak dipakai terlebih dahulu.`);
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/profile/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          scopes: selectedScopes,
          expiresInDays: Number(expiresInDays),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.error || "Gagal membuat token baru.");
        return;
      }

      setRevealedToken({
        name: data.name,
        token: data.token,
        keyPrefix: data.keyPrefix,
        expiresAt: data.expiresAt,
      });
      setCopyState("idle");
      setName("");
      setSelectedScopes([]);
      setActionMessage({
        type: "success",
        text: `Token "${data.name}" berhasil dibuat. Salin nilai token sebelum menutup pemberitahuan.`,
      });
      await loadTokens({ silent: true });
    } catch {
      setFormError("Terjadi gangguan jaringan saat membuat token.");
    } finally {
      setCreating(false);
    }
  };

  const handleCopyToken = async () => {
    if (!revealedToken?.token) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(revealedToken.token);
      } else if (revealInputRef.current) {
        revealInputRef.current.select();
        document.execCommand("copy");
      } else {
        throw new Error("Clipboard tidak tersedia");
      }
      setCopyState("copied");
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopyState("idle"), 2500);
    } catch {
      if (revealInputRef.current) {
        revealInputRef.current.select();
      }
      setCopyState("error");
    }
  };

  const handleDismissReveal = () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setRevealedToken(null);
    setCopyState("idle");
  };

  const handleConfirmRevoke = async (tokenId, tokenName) => {
    setRevokingId(tokenId);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/profile/tokens/${tokenId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMessage({
          type: "error",
          text: data.error || "Gagal mencabut token.",
        });
        return;
      }
      setConfirmRevokeId(null);
      setActionMessage({
        type: "success",
        text: data.alreadyRevoked
          ? `Token "${tokenName}" sudah dalam status dicabut.`
          : `Token "${tokenName}" telah dicabut dan tidak dapat digunakan lagi.`,
      });
      await loadTokens({ silent: true });
    } catch {
      setActionMessage({
        type: "error",
        text: "Terjadi gangguan jaringan saat mencabut token.",
      });
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <section
      aria-labelledby="pat-section-heading"
      className="card"
      style={{
        marginTop: "var(--ui-space-8)",
        padding: "var(--ui-space-6)",
        background: "var(--ui-surface)",
        border: "1px solid var(--ui-line)",
        display: "grid",
        gap: "var(--ui-space-6)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "var(--ui-space-4)",
          borderBottom: "1px solid var(--ui-line)",
          paddingBottom: "var(--ui-space-4)",
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 300px" }}>
          <h2
            id="pat-section-heading"
            style={{
              margin: "0 0 var(--ui-space-1)",
              color: "var(--ui-ink)",
              fontSize: "var(--ui-type-subtitle)",
              fontWeight: 650,
            }}
          >
            Token Akses Pribadi
          </h2>
          <p
            style={{
              margin: 0,
              color: "var(--ui-muted)",
              fontSize: "var(--ui-type-body)",
              maxWidth: "70ch",
            }}
          >
            Buat kredensial API pribadi (awalan{" "}
            <code style={{ fontFamily: "var(--ui-mono)" }}>nocu_</code>) untuk skrip atau agen yang
            bertindak atas nama akun Anda. Token tidak pernah melampaui hak peran akun Anda.
          </p>
        </div>

        <div
          aria-live="polite"
          style={{
            padding: "var(--ui-space-2) var(--ui-space-3)",
            borderRadius: "var(--ui-radius)",
            border: `1px solid ${quotaReached ? "var(--ui-warning)" : "var(--ui-line)"}`,
            background: quotaReached ? "var(--ui-warning-bg)" : "var(--ui-subtle)",
            color: quotaReached ? "var(--ui-warning)" : "var(--ui-ink)",
            fontSize: "var(--ui-type-meta)",
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}
        >
          {activeCount} / {maxActive} token aktif
        </div>
      </div>

      {revealedToken && (
        <div
          role="alert"
          aria-live="polite"
          style={{
            padding: "var(--ui-space-5)",
            borderRadius: "var(--ui-radius)",
            border: "1px solid var(--ui-warning)",
            background: "var(--ui-warning-bg)",
            color: "var(--ui-ink)",
            display: "grid",
            gap: "var(--ui-space-3)",
          }}
        >
          <div>
            <strong style={{ display: "block", color: "var(--ui-warning)", marginBottom: "var(--ui-space-1)" }}>
              Peringatan: Token hanya ditampilkan satu kali
            </strong>
            <p style={{ margin: 0, fontSize: "var(--ui-type-body)", color: "var(--ui-ink)" }}>
              Salin token untuk <strong>{revealedToken.name}</strong> sekarang. Setelah pemberitahuan
              ini ditutup, nilai token lengkap tidak dapat dilihat kembali.
            </p>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "var(--ui-space-2)",
              alignItems: "center",
            }}
          >
            <label htmlFor="pat-revealed-secret" className="sr-only">
              Token akses pribadi baru
            </label>
            <input
              id="pat-revealed-secret"
              ref={revealInputRef}
              type="text"
              readOnly
              value={revealedToken.token}
              onFocus={(e) => e.currentTarget.select()}
              style={{
                flex: "1 1 260px",
                minWidth: 0,
                fontFamily: "var(--ui-mono)",
                fontSize: "var(--ui-type-meta)",
                background: "var(--ui-surface)",
                color: "var(--ui-ink)",
                border: "1px solid var(--ui-control-line)",
                borderRadius: "var(--ui-radius)",
                padding: "var(--ui-space-2) var(--ui-space-3)",
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleCopyToken}
            >
              {copyState === "copied" ? "Tersalin" : "Salin Token"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleDismissReveal}
            >
              Tutup & Hapus
            </button>
          </div>

          {copyState === "error" && (
            <p style={{ margin: 0, fontSize: "var(--ui-type-sm)", color: "var(--ui-danger)" }}>
              Tidak dapat menyalin otomatis. Nilai token sudah dipilih, silakan tekan Ctrl+C atau salin manual.
            </p>
          )}
        </div>
      )}

      {actionMessage && (
        <div
          role={actionMessage.type === "error" ? "alert" : "status"}
          style={{
            padding: "var(--ui-space-3) var(--ui-space-4)",
            borderRadius: "var(--ui-radius)",
            border: `1px solid ${actionMessage.type === "success" ? "var(--ui-success)" : "var(--ui-danger)"}`,
            background: actionMessage.type === "success" ? "var(--ui-success-bg)" : "var(--ui-danger-bg)",
            color: actionMessage.type === "success" ? "var(--ui-success)" : "var(--ui-danger)",
            fontSize: "var(--ui-type-body)",
            fontWeight: 500,
          }}
        >
          {actionMessage.type === "success" ? "Berhasil: " : "Gagal: "}
          {actionMessage.text}
        </div>
      )}

      <form
        onSubmit={handleCreate}
        style={{
          display: "grid",
          gap: "var(--ui-space-5)",
          padding: "var(--ui-space-5)",
          background: "var(--ui-subtle)",
          border: "1px solid var(--ui-line)",
          borderRadius: "var(--ui-radius)",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "var(--ui-space-4)",
            alignItems: "end",
          }}
        >
          <div className="form-group" style={{ marginBottom: 0, display: "grid" }}>
            <label htmlFor="pat-name">Nama Token</label>
            <input
              id="pat-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Contoh: Agen SLA EWO2"
              disabled={creating || quotaReached}
              style={{
                width: "100%",
                background: "var(--ui-surface)",
                color: "var(--ui-ink)",
              }}
            />
          </div>

          <div className="form-group" style={{ marginBottom: 0, display: "grid" }}>
            <label htmlFor="pat-expiry">Masa Berlaku</label>
            <select
              id="pat-expiry"
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              disabled={creating || quotaReached}
              style={{
                width: "100%",
                background: "var(--ui-surface)",
                color: "var(--ui-ink)",
              }}
            >
              {expiryOptions.map((days) => (
                <option key={days} value={days}>
                  {days} hari{days === 90 ? " (default)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: "grid", gap: "var(--ui-space-2)" }}>
          <span
            id="pat-preset-label"
            style={{
              fontSize: "var(--ui-type-body)",
              fontWeight: 600,
              color: "var(--ui-ink)",
            }}
          >
            Preset Cepat
          </span>
          <div
            role="group"
            aria-labelledby="pat-preset-label"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "var(--ui-space-2)",
            }}
          >
            {presets.map((preset) => {
              const isSelected = sameScopeSet(selectedScopes, preset.scopes);
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={creating || quotaReached}
                  onClick={() => applyPreset(preset)}
                  style={{
                    background: isSelected ? "var(--ui-tint)" : "var(--ui-surface)",
                    borderColor: isSelected ? "var(--ui-accent)" : "var(--ui-control-line)",
                    color: isSelected ? "var(--ui-accent)" : "var(--ui-ink)",
                    fontWeight: isSelected ? 600 : 500,
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
            {selectedScopes.length > 0 && (
              <button
                type="button"
                disabled={creating || quotaReached}
                onClick={() => {
                  setFormError(null);
                  setSelectedScopes([]);
                }}
                style={{
                  background: "transparent",
                  borderColor: "var(--ui-line)",
                  color: "var(--ui-muted)",
                }}
              >
                Kosongkan Pilihan ({selectedScopes.length})
              </button>
            )}
          </div>
        </div>

        <div style={{ display: "grid", gap: "var(--ui-space-3)" }}>
          <span
            style={{
              fontSize: "var(--ui-type-body)",
              fontWeight: 600,
              color: "var(--ui-ink)",
            }}
          >
            Cakupan (Scope) Domain
          </span>

          {groupedScopes.length === 0 ? (
            <p style={{ margin: 0, color: "var(--ui-muted)", fontSize: "var(--ui-type-meta)" }}>
              Daftar cakupan akan tampil setelah data selesai dimuat.
            </p>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "var(--ui-space-3)",
              }}
            >
              {groupedScopes.map((group) => (
                <fieldset
                  key={group.title}
                  style={{
                    background: "var(--ui-surface)",
                    border: "1px solid var(--ui-line)",
                    borderRadius: "var(--ui-radius)",
                    padding: "var(--ui-space-3)",
                    display: "grid",
                    gap: "var(--ui-space-1)",
                    alignContent: "start",
                  }}
                >
                  <legend
                    style={{
                      fontSize: "var(--ui-type-meta)",
                      fontWeight: 600,
                      color: "var(--ui-ink)",
                      paddingInline: "var(--ui-space-1)",
                    }}
                  >
                    {group.title}
                  </legend>
                  {group.items.map((item) => {
                    const checked = selectedScopes.includes(item.key);
                    return (
                      <label
                        key={item.key}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "var(--ui-space-2)",
                          minHeight: "44px",
                          padding: "var(--ui-space-1) var(--ui-space-2)",
                          borderRadius: "var(--ui-radius)",
                          background: checked ? "var(--ui-tint)" : "transparent",
                          fontWeight: 400,
                          cursor: creating || quotaReached ? "not-allowed" : "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={creating || quotaReached}
                          onChange={() => toggleScope(item.key)}
                          style={{ width: "18px", height: "18px" }}
                        />
                        <span style={{ display: "grid", minWidth: 0, lineHeight: 1.3 }}>
                          <code
                            style={{
                              fontFamily: "var(--ui-mono)",
                              fontSize: "var(--ui-type-sm)",
                              fontWeight: 600,
                              color: "var(--ui-ink)",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {item.key}
                          </code>
                          <span
                            style={{
                              fontSize: "var(--ui-type-xs)",
                              color: "var(--ui-muted)",
                            }}
                          >
                            {item.label}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              ))}
            </div>
          )}
        </div>

        {formError && (
          <p
            role="alert"
            style={{
              margin: 0,
              color: "var(--ui-danger)",
              fontSize: "var(--ui-type-body)",
              fontWeight: 500,
            }}
          >
            {formError}
          </p>
        )}

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "var(--ui-space-3)",
          }}
        >
          <span style={{ fontSize: "var(--ui-type-meta)", color: "var(--ui-muted)" }}>
            {quotaReached
              ? `Batas maksimum ${maxActive} token aktif tercapai. Cabut token lama untuk membuat yang baru.`
              : `${selectedScopes.length} scope dipilih`}
          </span>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={creating || quotaReached}
          >
            {creating ? "Membuat Token..." : "Buat Token"}
          </button>
        </div>
      </form>

      <div style={{ display: "grid", gap: "var(--ui-space-3)" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "var(--ui-space-2)",
          }}
        >
          <h3
            style={{
              margin: 0,
              fontSize: "var(--ui-type-section)",
              fontWeight: 650,
              color: "var(--ui-ink)",
            }}
          >
            Daftar Token
          </h3>
          {!loading && (
            <button
              type="button"
              className="btn"
              onClick={() => loadTokens()}
            >
              Muat Ulang
            </button>
          )}
        </div>

        {loading ? (
          <p style={{ margin: 0, padding: "var(--ui-space-4) 0", color: "var(--ui-muted)" }}>
            Memuat daftar token...
          </p>
        ) : loadError ? (
          <div
            role="alert"
            style={{
              padding: "var(--ui-space-4)",
              borderRadius: "var(--ui-radius)",
              border: "1px solid var(--ui-danger)",
              background: "var(--ui-danger-bg)",
              color: "var(--ui-danger)",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "var(--ui-space-3)",
            }}
          >
            <span>{loadError}</span>
            <button type="button" className="btn btn-danger-ghost" onClick={() => loadTokens()}>
              Coba Lagi
            </button>
          </div>
        ) : tokens.length === 0 ? (
          <div
            style={{
              padding: "var(--ui-space-6)",
              borderRadius: "var(--ui-radius)",
              border: "1px dashed var(--ui-control-line)",
              background: "var(--ui-subtle)",
              color: "var(--ui-muted)",
              textAlign: "center",
            }}
          >
            Belum ada token akses pribadi. Buat token di formulir di atas untuk mulai menggunakan API
            atas nama akun Anda.
          </div>
        ) : (
          <div
            className="table-region"
            tabIndex={0}
            aria-label="Daftar token akses pribadi"
            style={{
              border: "1px solid var(--ui-line)",
              borderRadius: "var(--ui-radius)",
            }}
          >
            <table className="data-table" style={{ width: "100%", minWidth: "780px" }}>
              <thead>
                <tr>
                  <th scope="col">Nama</th>
                  <th scope="col">Awalan</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Status</th>
                  <th scope="col">Dibuat</th>
                  <th scope="col">Terakhir Dipakai</th>
                  <th scope="col">Kedaluwarsa</th>
                  <th scope="col">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((token) => {
                  const statusInfo = STATUS_META[token.status] || STATUS_META.revoked;
                  const isConfirming = confirmRevokeId === token.id;
                  const isRevoking = revokingId === token.id;
                  return (
                    <tr key={token.id}>
                      <td style={{ fontWeight: 600, color: "var(--ui-ink)" }}>{token.name}</td>
                      <td>
                        <code
                          style={{
                            fontFamily: "var(--ui-mono)",
                            fontSize: "var(--ui-type-sm)",
                            color: "var(--ui-text)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {token.keyPrefix}...
                        </code>
                      </td>
                      <td>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "var(--ui-space-1)",
                            maxWidth: "260px",
                          }}
                        >
                          {(token.scopes || []).map((scope) => (
                            <span
                              key={scope}
                              style={{
                                fontFamily: "var(--ui-mono)",
                                fontSize: "var(--ui-type-xs)",
                                padding: "2px 6px",
                                borderRadius: "var(--ui-radius)",
                                border: "1px solid var(--ui-line)",
                                background: "var(--ui-subtle)",
                                color: "var(--ui-text)",
                              }}
                            >
                              {scope}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "2px 8px",
                            borderRadius: "var(--ui-radius)",
                            fontSize: "var(--ui-type-xs)",
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                            background: statusInfo.background,
                            color: statusInfo.color,
                            border: statusInfo.border,
                          }}
                        >
                          {statusInfo.label}
                        </span>
                      </td>
                      <td style={{ fontSize: "var(--ui-type-meta)", color: "var(--ui-text)", whiteSpace: "nowrap" }}>
                        {formatWibDate(token.createdAt)}
                      </td>
                      <td style={{ fontSize: "var(--ui-type-meta)", color: "var(--ui-text)", whiteSpace: "nowrap" }}>
                        {formatWibDate(token.lastUsedAt)}
                      </td>
                      <td style={{ fontSize: "var(--ui-type-meta)", color: "var(--ui-text)", whiteSpace: "nowrap" }}>
                        {formatWibDate(token.expiresAt)}
                      </td>
                      <td>
                        {token.status === "active" ? (
                          isConfirming ? (
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "var(--ui-space-2)",
                                alignItems: "center",
                              }}
                            >
                              <button
                                type="button"
                                className="btn btn-danger"
                                disabled={isRevoking}
                                onClick={() => handleConfirmRevoke(token.id, token.name)}
                                aria-label={`Konfirmasi cabut token ${token.name}`}
                              >
                                {isRevoking ? "Mencabut..." : "Ya, Cabut"}
                              </button>
                              <button
                                type="button"
                                className="btn"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger-ghost"
                              onClick={() => setConfirmRevokeId(token.id)}
                              aria-label={`Cabut token ${token.name}`}
                            >
                              Cabut
                            </button>
                          )
                        ) : (
                          <span style={{ fontSize: "var(--ui-type-meta)", color: "var(--ui-muted)" }}>
                            Tidak aktif
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
