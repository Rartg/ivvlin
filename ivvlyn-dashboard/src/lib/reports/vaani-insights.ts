import type { VaaniMonthlyReportPayload } from "@/lib/reports/vaani-monthly-types";

function pct(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

export function buildVaaniInsights(data: VaaniMonthlyReportPayload): {
  insights: string[];
  recommendations: string[];
} {
  const s = data.summary;
  const insights: string[] = [];
  const recommendations: string[] = [];

  if (data.empty) {
    return {
      insights: ["No lead data available for this period."],
      recommendations: [
        data.periodType === "weekly"
          ? "Continue running campaigns and export again next week."
          : "Continue running campaigns and check back next month.",
      ],
    };
  }

  const periodWord = data.periodType === "weekly" ? "this week" : "this month";

  if (data.bestSource) {
    insights.push(`${data.bestSource} generated the highest number of leads ${periodWord}.`);
  }
  if (data.topProject) {
    insights.push(`${data.topProject} received the highest demand among all projects.`);
  }
  if (data.bestHour) {
    insights.push(`Most leads arrived around ${data.bestHour}.`);
  }
  if (data.afterOfficeHourLeads > 0) {
    insights.push(
      `Vaani captured ${data.afterOfficeHourLeads} leads (${data.afterOfficeHourPct}% of total) after office hours — leads a manual team could miss.`,
    );
  }

  if (s.conversionPct >= 5) {
    insights.push(`Site visit conversion at ${s.conversionPct}% is healthy for real estate engagement.`);
  } else if (s.totalLeads > 0) {
    insights.push(`Site visit conversion at ${s.conversionPct}% has room to improve with warmer follow-up.`);
  }

  if (s.qualificationPct >= 25) {
    insights.push("Lead qualification quality improved — Vaani is filtering serious buyers.");
  } else if (s.totalLeads > 20) {
    insights.push("Qualification rate is moderate — review messaging and project matching.");
  }

  if (data.weakestSource && data.sources.length > 1) {
    insights.push(`${data.weakestSource} underperformed on lead volume ${periodWord}.`);
  }

  if (s.hot > 0) {
    recommendations.push(`${s.hot} hot leads should be immediately assigned to the sales team.`);
  }
  if (s.warm > 0) {
    recommendations.push("Warm leads should be retargeted with project-specific or festive offers.");
  }
  if (s.cold > 0) {
    recommendations.push("Cold leads should move to low-frequency nurture campaigns.");
  }
  if (data.handover.hotPending > 0) {
    recommendations.push(`${data.handover.hotPending} hot leads are pending sales follow-up — prioritize today.`);
  }
  if (s.overbilled > 0) {
    recommendations.push(`Review lead credit plan — ${s.overbilled} leads exceeded allocation.`);
  }

  if (recommendations.length === 0) {
    recommendations.push("Maintain current Vaani scripts and monitor weekly conversion trends.");
  }

  return { insights: insights.slice(0, 8), recommendations: recommendations.slice(0, 6) };
}

export { pct };
