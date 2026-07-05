/** Dark strings are frozen — light mode uses cream premium palette via CSS vars + utility classes. */

const LIGHT_SHELL =
  "dash-light-shell min-h-screen text-[var(--text-primary)] bg-[linear-gradient(160deg,#f8f2e8_0%,#fffaf1_45%,#f3e7d3_100%)]";

const LIGHT_SHELL_FULL =
  "dash-light-shell h-screen overflow-hidden text-[var(--text-primary)] bg-[linear-gradient(160deg,#f8f2e8_0%,#fffaf1_45%,#f3e7d3_100%)]";

const LIGHT_GLASS_CARD =
  "dash-glass-card rounded-2xl border backdrop-blur-2xl shadow-[var(--shadow-medium)] [border-color:var(--glass-border)] bg-[var(--glass-bg)]";

const LIGHT_PANEL =
  "dash-glass-card rounded-xl border backdrop-blur-2xl [border-color:var(--glass-border)] bg-[var(--surface-primary)] shadow-[var(--shadow-soft)]";

const LIGHT_STAT =
  "dash-liquid-glass block w-full min-w-0 rounded-xl border p-4 text-left transition-colors duration-150 hover:shadow-[var(--shadow-medium)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(184,135,70,0.35)] sm:p-6 [border-color:var(--glass-border)]";

export function dashShellBg(isLight: boolean) {
  if (!isLight) return "min-h-screen bg-black text-white";
  return LIGHT_SHELL;
}

export function dashShellBgFull(isLight: boolean) {
  if (!isLight) return "h-screen overflow-hidden bg-black text-white";
  return LIGHT_SHELL_FULL;
}

export function dashCard(isLight: boolean) {
  if (!isLight) {
    return "rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#161616] via-[#101010] to-[#0a0a0a] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]";
  }
  return `${LIGHT_GLASS_CARD} p-0`;
}

export function dashPanel(isLight: boolean) {
  if (!isLight) return "rounded-xl border border-[#1A1A1A] bg-[#0D0D0D]";
  return LIGHT_PANEL;
}

export function dashStatCard(isLight: boolean) {
  if (!isLight) {
    return "block w-full min-w-0 rounded-xl border border-[#252525] bg-gradient-to-b from-[#111] to-[#0c0c0c] p-4 text-left shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-150 hover:border-[#444] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50 sm:p-6";
  }
  return LIGHT_STAT;
}

export function dashMuted(isLight: boolean) {
  return isLight ? "text-[#8a745e]" : "text-[#737373]";
}

export function dashText(isLight: boolean) {
  return isLight ? "text-[#1f1710]" : "text-[#fafafa]";
}

export function dashTextWhite(isLight: boolean) {
  return isLight ? "text-[#1f1710]" : "text-white";
}

export function dashSubtext(isLight: boolean) {
  return isLight ? "text-[#5f4b38]" : "text-[#a3a3a3]";
}

export function dashFaint(isLight: boolean) {
  return isLight ? "text-[#8a745e]" : "text-[#555]";
}

export function dashLabel(isLight: boolean) {
  return isLight
    ? "text-[10px] uppercase tracking-[0.12em] text-[#8a745e]"
    : "text-[10px] uppercase tracking-[0.12em] text-[#6b6b6b]";
}

export function dashBorder(isLight: boolean) {
  return isLight ? "border-[rgba(80,55,35,0.14)]" : "border-[#1A1A1A]";
}

export function dashDivider(isLight: boolean) {
  return isLight ? "border-[rgba(80,55,35,0.14)]" : "border-[#1A1A1A]";
}

export function dashRowHover(isLight: boolean) {
  return isLight ? "hover:bg-[rgba(255,255,255,0.65)]" : "hover:bg-[#0F0F0F]";
}

export function dashRowBorder(isLight: boolean) {
  return isLight ? "border-[rgba(80,55,35,0.12)]" : "border-[#111111]";
}

export function dashAvatarBg(isLight: boolean) {
  return isLight ? "bg-[rgba(184,135,70,0.12)] text-[#1f1710]" : "bg-[#111111] text-white";
}

export function dashPill(isLight: boolean) {
  return isLight
    ? "rounded-md border border-[rgba(120,83,45,0.14)] bg-[rgba(255,250,241,0.72)] px-3 py-1.5 text-[10px] text-[#5f4b38] shadow-[inset_0_1px_0_rgba(255,255,255,0.78)]"
    : "rounded-md border border-[#1A1A1A] bg-[#0D0D0D] px-3 py-1.5 text-[10px] text-[#888]";
}

export function dashPipelineBox(isLight: boolean) {
  return isLight
    ? "flex h-[72px] w-full items-center justify-center rounded-lg border border-[rgba(80,55,35,0.14)] bg-[rgba(255,250,241,0.65)] px-2 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.78)] transition-all duration-200 sm:h-[88px]"
    : "flex h-[72px] w-full items-center justify-center rounded-lg border border-[#1A1A1A] bg-[#1A1A1A] px-2 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-all duration-200 sm:h-[88px]";
}

export function dashChartBg(isLight: boolean) {
  return isLight
    ? "rounded-xl border border-[rgba(80,55,35,0.12)] bg-[rgba(255,250,241,0.55)] backdrop-blur-md p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.78)]"
    : "rounded-xl bg-[#0a0a0a] p-2";
}

export function dashTableHead(isLight: boolean) {
  return isLight
    ? "border-b border-[rgba(80,55,35,0.14)] bg-[rgba(255,250,241,0.9)] text-[10px] uppercase tracking-[0.12em] text-[#8a745e]"
    : "border-b border-white/[0.08] bg-[#0d0d0d] text-[10px] uppercase tracking-[0.12em] text-[#737373]";
}

export function dashTableBody(isLight: boolean) {
  return isLight ? "bg-[rgba(255,250,241,0.55)]" : "bg-[#111111]";
}

export function dashTableRow(isLight: boolean) {
  return isLight ? "border-b border-[rgba(80,55,35,0.1)] last:border-0" : "border-b border-white/[0.05] last:border-0";
}

export function dashTableCell(isLight: boolean) {
  return isLight ? "px-4 py-3 tabular-nums text-[#3d2f22]" : "px-4 py-3 tabular-nums text-[#d4d4d4]";
}

export function dashTableCellFirst(isLight: boolean) {
  return isLight ? "font-medium text-[#1f1710]" : "font-medium text-[#fafafa]";
}

export function dashSelect(isLight: boolean) {
  return isLight
    ? "rounded-lg border border-[rgba(120,83,45,0.18)] bg-[rgba(255,250,241,0.78)] px-3 py-2 text-[13px] text-[#1f1710] outline-none shadow-[inset_0_1px_2px_rgba(80,55,35,0.04)]"
    : "rounded-lg border border-white/15 bg-[#1a1a1a] px-3 py-2 text-[13px] text-[#fafafa] outline-none";
}

export function dashExportBtn(isLight: boolean) {
  return isLight
    ? "dash-premium-button inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium disabled:opacity-60"
    : "inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#fafafa] px-4 py-2 text-[13px] font-medium text-[#0a0a0a] hover:bg-white disabled:opacity-60";
}

export function dashPrimaryBtn(isLight: boolean) {
  return isLight
    ? "dash-premium-button inline-flex h-9 items-center rounded-md px-4 text-[12px] font-medium transition-colors"
    : "inline-flex h-9 items-center rounded-md border border-[#6C5CE7] bg-transparent px-4 text-[12px] text-white transition-colors hover:bg-[#6C5CE7]";
}

export function dashTrendText(isLight: boolean, trendUp: boolean) {
  if (isLight) return trendUp ? "text-[#2f7d4f]" : "text-[#b64242]";
  return trendUp ? "text-[#6ee7b7]" : "text-[#fca5a5]";
}

export function dashLightSidebar(isLight: boolean) {
  return isLight ? "dash-light-sidebar" : "";
}

export function dashLightTopbar(isLight: boolean) {
  return isLight ? "dash-light-topbar" : "";
}
