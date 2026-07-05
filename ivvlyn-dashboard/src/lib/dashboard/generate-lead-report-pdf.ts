import type { LeadReportsData, MonthlyReportRow, WeeklyReportRow } from "@/lib/dashboard/lead-reports";

type AutoTableDoc = import("jspdf").jsPDF & {
  lastAutoTable?: { finalY: number };
};

function pct(n: number, d: number) {
  return d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : "0%";
}

function drawBarChart(
  doc: import("jspdf").jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  values: number[],
  labels: string[],
  title: string,
) {
  const max = Math.max(...values, 1);
  doc.setFontSize(10);
  doc.setTextColor(10, 10, 10);
  doc.text(title, x, y);
  const barW = Math.min(28, (w - 20) / Math.max(values.length, 1));
  const gap = 6;
  let cx = x;
  const baseY = y + h;
  values.forEach((v, i) => {
    const bh = Math.max((v / max) * (h - 16), v > 0 ? 4 : 0);
    doc.setFillColor(i === values.length - 1 ? 10 : 187, i === values.length - 1 ? 10 : 187, i === values.length - 1 ? 10 : 187);
    doc.roundedRect(cx, baseY - bh, barW, bh, 1, 1, "F");
    doc.setFontSize(7);
    doc.setTextColor(136, 136, 136);
    const lbl = (labels[i] ?? "").slice(0, 8);
    doc.text(lbl, cx, baseY + 8, { maxWidth: barW + 4 });
    doc.setFontSize(8);
    doc.setTextColor(10, 10, 10);
    doc.text(String(v), cx, baseY - bh - 3);
    cx += barW + gap;
  });
}

export function downloadMonthlyReportPdf(data: LeadReportsData, businessName: string, row?: MonthlyReportRow) {
  void import("jspdf").then(({ default: jsPDF }) => {
    void import("jspdf-autotable").then((autoTableMod) => {
      const autoTable = autoTableMod.default;
      const period = row ?? data.monthly.find((m) => m.isCurrent) ?? data.monthly[0];
      if (!period) return;

      const doc = new jsPDF({ unit: "pt", format: "a4" }) as AutoTableDoc;
      const margin = 40;
      let y = margin;

      doc.setFillColor(250, 250, 248);
      doc.rect(0, 0, 595, 842, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.setTextColor(10, 10, 10);
      doc.text("Ivvlin Lead Performance Report", margin, y);
      y += 22;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.setTextColor(85, 85, 85);
      doc.text(businessName, margin, y);
      y += 16;
      doc.text(`Billing period: ${period.label}`, margin, y);
      y += 14;
      doc.text(`Generated: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`, margin, y);
      y += 28;

      autoTable(doc, {
        startY: y,
        theme: "plain",
        styles: { fontSize: 10, cellPadding: 6, textColor: [10, 10, 10] },
        headStyles: { fillColor: [244, 244, 242], textColor: [10, 10, 10], fontStyle: "bold" },
        head: [["Metric", "Value", "Notes"]],
        body: [
          ["Total leads", String(period.leads), `${period.leads} / ${data.monthlyLimit} credits`],
          ["Credits remaining", String(period.creditsRemaining), `Resets ${data.nextResetLabel}`],
          ["Extra billable", String(period.extraBillable), period.extraBillable > 0 ? "Over plan quota" : "Within plan"],
          ["Hot leads", String(period.hot), pct(period.hot, period.leads) + " of leads"],
          ["Warm leads", String(period.warm), ""],
          ["Engaged", String(period.engaged), ""],
          ["Vaani qualified", String(period.qualified), "Score 50+ or progressed"],
          ["Site visits", String(period.siteVisits), `${period.conversionPct}% conversion`],
        ],
      });

      y = (doc.lastAutoTable?.finalY ?? y) + 24;
      const history = [...data.monthly].reverse().slice(-6);
      drawBarChart(
        doc,
        margin,
        y,
        515,
        90,
        history.map((r) => r.leads),
        history.map((r) => r.label.split("–")[0]?.trim() ?? r.label),
        "Leads trend (recent billing periods)",
      );

      y += 120;
      drawBarChart(
        doc,
        margin,
        y,
        515,
        90,
        history.map((r) => r.siteVisits),
        history.map((r) => r.label.split("–")[0]?.trim() ?? r.label),
        "Site visits trend",
      );

      y += 120;
      autoTable(doc, {
        startY: y,
        theme: "striped",
        styles: { fontSize: 9, cellPadding: 5 },
        headStyles: { fillColor: [10, 10, 10] },
        head: [["Period", "Leads", "Hot", "Warm", "Qualified", "Visits", "Conv.", "Extra"]],
        body: data.monthly.map((r) => [
          r.label + (r.isCurrent ? " (current)" : ""),
          r.leads,
          r.hot,
          r.warm,
          r.qualified,
          r.siteVisits,
          `${r.conversionPct}%`,
          r.extraBillable > 0 ? r.extraBillable : "—",
        ]),
      });

      doc.save(`ivvlin-monthly-report-${period.periodKey}.pdf`);
    });
  });
}

export function downloadWeeklyReportPdf(data: LeadReportsData, businessName: string) {
  void import("jspdf").then(({ default: jsPDF }) => {
    void import("jspdf-autotable").then((autoTableMod) => {
      const autoTable = autoTableMod.default;
      const doc = new jsPDF({ unit: "pt", format: "a4" }) as AutoTableDoc;
      const margin = 40;
      let y = margin;

      doc.setFillColor(250, 250, 248);
      doc.rect(0, 0, 595, 842, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.setTextColor(10, 10, 10);
      doc.text("Ivvlin Weekly Lead Report", margin, y);
      y += 22;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.setTextColor(85, 85, 85);
      doc.text(businessName, margin, y);
      y += 16;
      doc.text(`Current billing period: ${data.currentPeriodLabel}`, margin, y);
      y += 28;

      const weeks = data.weekly;
      drawBarChart(
        doc,
        margin,
        y,
        515,
        100,
        weeks.map((w) => w.leads),
        weeks.map((w) => w.label.split("–")[0]?.trim() ?? ""),
        "Weekly leads (last 8 weeks)",
      );

      y += 130;
      drawBarChart(
        doc,
        margin,
        y,
        515,
        100,
        weeks.map((w) => w.siteVisits),
        weeks.map((w) => w.label.split("–")[0]?.trim() ?? ""),
        "Weekly site visits",
      );

      y += 130;
      autoTable(doc, {
        startY: y,
        theme: "striped",
        styles: { fontSize: 9, cellPadding: 5 },
        headStyles: { fillColor: [10, 10, 10] },
        head: [["Week", "Leads", "Engaged", "Qualified", "Hot", "Warm", "Cold", "Visits", "Conv."]],
        body: weeks.map((w: WeeklyReportRow) => [
          w.label,
          w.leads,
          w.engaged,
          w.qualified,
          w.hot,
          w.warm,
          w.cold,
          w.siteVisits,
          `${w.conversionPct}%`,
        ]),
      });

      doc.save(`ivvlin-weekly-report-${data.currentPeriodKey}.pdf`);
    });
  });
}
