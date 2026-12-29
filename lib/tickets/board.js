const isCustomerService = user => user?.department?.includes("CS") || user?.department?.toLowerCase().includes("customer");

export function liveBoardAccess(user, config = {}) {
  const departmentConfig = config?.dashboardDeptConfig?.[user?.department || "General"] || {};
  const permissions = user?.permissions || [];
  const global = ["Admin", "Manager"].includes(user?.role) || isCustomerService(user) || permissions.some(p => ["view_reports", "view_all_tickets", "view_live_ops"].includes(p));
  const scopes = ["me"];
  if (global || departmentConfig.defaultScope === "all") scopes.push("all");
  if (global || departmentConfig.defaultScope === "dept" || user?.departmentId) scopes.push("dept");
  return {
    global, departmentConfig, scopes,
    canMonitor: ["Admin", "Manager"].includes(user?.role) || permissions.includes("view_team_queue"),
    defaultScope: scopes.includes(departmentConfig.defaultScope) && config?.dashboardDeptConfig ? departmentConfig.defaultScope : (global ? "all" : "me"),
  };
}

export function formatWorkTime(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }) : "";
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const mins = Math.floor(ms / 60000);
  return `${Math.floor(mins / 60)}j ${String(mins % 60).padStart(2, "0")}m`;
}
