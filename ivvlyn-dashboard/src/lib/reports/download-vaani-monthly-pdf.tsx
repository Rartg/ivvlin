"use client";

import { pdf } from "@react-pdf/renderer";
import { VaaniMonthlyReportDocument } from "@/lib/reports/pdf/VaaniMonthlyReportDocument";
import type { VaaniMonthlyReportPayload } from "@/lib/reports/vaani-monthly-types";

function safeFilename(name: string) {
  return name.replace(/[^\w\-]+/g, "-").replace(/-+/g, "-");
}

export async function downloadVaaniMonthlyPdf(data: VaaniMonthlyReportPayload): Promise<void> {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const logoUrl = `${origin}/assets/ivvlyn-logo.png`;
  const blob = await pdf(<VaaniMonthlyReportDocument data={data} logoUrl={logoUrl} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Vaani-${data.periodType === "weekly" ? "Weekly" : "Monthly"}-Report-${safeFilename(data.clientName)}-${safeFilename(data.monthLabel)}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
