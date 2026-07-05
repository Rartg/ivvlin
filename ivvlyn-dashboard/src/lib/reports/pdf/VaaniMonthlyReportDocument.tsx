import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { VaaniMonthlyReportPayload } from "@/lib/reports/vaani-monthly-types";
import {
  BarChartPdf,
  BodyText,
  CoverLogo,
  DonutLegend,
  FunnelStep,
  GoldRule,
  InsightList,
  KpiCard,
  PageFooter,
  SectionTitle,
  SimpleTable,
} from "@/lib/reports/pdf/primitives";
import { styles, theme } from "@/lib/reports/pdf/theme";

type Props = { data: VaaniMonthlyReportPayload; logoUrl: string };

function pct(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

export function VaaniMonthlyReportDocument({ data, logoUrl }: Props) {
  const s = data.summary;
  const t = data.temperature;
  const total = s.totalLeads || 1;
  const isWeekly = data.periodType === "weekly";
  const reportTitle = isWeekly ? "Vaani Weekly Performance Report" : "Vaani Monthly Performance Report";

  const tempLegend = [
    { label: "Hot", value: t.hot, pct: pct(t.hot, total), color: "#0A0A0A" },
    { label: "Warm", value: t.warm, pct: pct(t.warm, total), color: "#888888" },
    { label: "Cold", value: t.cold, pct: pct(t.cold, total), color: "#BBBBBB" },
    { label: "New", value: t.newLeads, pct: pct(t.newLeads, total), color: "#E8E8E8" },
  ];

  return (
    <Document title={`${reportTitle} — ${data.clientName} — ${data.monthLabel}`}>
      <Page size="A4" style={styles.coverPage}>
        <View style={styles.coverHeader}>
          <CoverLogo logoUrl={logoUrl} />
          <Text style={styles.coverBrand}>IVVLIN · VAANI</Text>
        </View>
        <View style={styles.coverBody}>
          <GoldRule />
          <Text style={styles.h1}>{reportTitle}</Text>
          <Text style={{ fontSize: 13, color: theme.muted, marginBottom: 24 }}>
            AI Sales Employee Performance Summary
          </Text>
          <Text style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>{data.clientName}</Text>
          <Text style={{ fontSize: 12, color: theme.muted, marginBottom: 4 }}>{data.monthLabel}</Text>
          <Text style={styles.muted}>Generated {data.generatedAt}</Text>
          <View style={{ marginTop: 32, paddingTop: 16, borderTopWidth: 1, borderColor: theme.border }}>
            <BodyText>Not software. Not chatbots. AI employees.</BodyText>
          </View>
        </View>
        <PageFooter />
      </Page>

      {data.empty ? (
        <Page size="A4" style={styles.page}>
          <SectionTitle>No data for this period</SectionTitle>
          <BodyText>
            No lead data available for {data.monthLabel}. Continue campaigns and export again{" "}
            {isWeekly ? "next week" : "next month"}.
          </BodyText>
          <PageFooter />
        </Page>
      ) : (
        <>
          <Page size="A4" style={styles.page}>
            <SectionTitle>Executive Summary</SectionTitle>
            <View style={styles.kpiGrid}>
              <KpiCard label="Total leads" value={s.totalLeads} />
              <KpiCard label="Hot" value={s.hot} />
              <KpiCard label="Warm" value={s.warm} />
              <KpiCard label="Cold" value={s.cold} />
              <KpiCard label="Engaged" value={s.engaged} />
              <KpiCard label="Qualified" value={s.qualified} />
              <KpiCard label="Site visits" value={s.siteVisits} />
              <KpiCard label="Conversion" value={`${s.conversionPct}%`} />
              <KpiCard label="Credits used" value={`${s.creditsUsed}/${s.creditsLimit}`} />
              <KpiCard label="Credits left" value={s.creditsLeft} />
              <KpiCard label="Overbilled" value={s.overbilled} />
            </View>
            <Text style={[styles.h3, { marginTop: 8 }]}>Key insights</Text>
            <InsightList items={data.insights.slice(0, 4)} />
            <Text style={[styles.h3, { marginTop: 14 }]}>Lead temperature</Text>
            <BodyText>
              Hot: strong buying intent. Warm: exploring. Cold: low intent or unresponsive.
            </BodyText>
            <DonutLegend items={tempLegend} />
            <SimpleTable
              headers={["Category", "Count", "%"]}
              flex={[2, 1, 1]}
              rows={tempLegend.map((x) => [x.label, x.value, `${x.pct}%`])}
            />
            <PageFooter />
          </Page>

          <Page size="A4" style={styles.page}>
            <SectionTitle>Lead Source Performance</SectionTitle>
            {data.bestSource ? (
              <Text style={styles.muted}>
                Best: {data.bestSource} · Weakest: {data.weakestSource ?? "—"}
              </Text>
            ) : null}
            <View style={styles.cardGrey}>
              <BarChartPdf
                title="Leads by source"
                height={170}
                data={data.sources.map((r) => ({ label: r.source, value: r.leads }))}
              />
            </View>
            <SimpleTable
              headers={["Source", "Leads", "Engaged", "Qualified", "Visits", "Conv."]}
              rows={data.sources.map((r) => [
                r.source,
                r.leads,
                r.engaged,
                r.qualified,
                r.siteVisits,
                `${r.conversionPct}%`,
              ])}
            />
            <PageFooter />
          </Page>

          <Page size="A4" style={styles.page}>
            <SectionTitle>Project-Wise Lead Report</SectionTitle>
            {data.topProject ? <Text style={styles.muted}>Most demand: {data.topProject}</Text> : null}
            <View style={styles.cardGrey}>
              <BarChartPdf
                title="Leads by project"
                height={170}
                data={data.projects.slice(0, 8).map((p) => ({
                  label: p.project.length > 14 ? `${p.project.slice(0, 12)}…` : p.project,
                  value: p.leads,
                }))}
              />
            </View>
            <SimpleTable
              headers={["Project", "Leads", "Hot", "Warm", "Qual.", "Visits", "Conv."]}
              flex={[2, 1, 1, 1, 1, 1, 1]}
              rows={data.projects.slice(0, 14).map((p) => [
                p.project,
                p.leads,
                p.hot,
                p.warm,
                p.qualified,
                p.siteVisits,
                `${p.conversionPct}%`,
              ])}
            />
            <PageFooter />
          </Page>

          <Page size="A4" style={styles.page}>
            <SectionTitle>Engagement, Conversion & Billing</SectionTitle>
            <View style={styles.kpiGrid}>
              <KpiCard label="Engagement rate" value={`${s.engagementPct}%`} />
              <KpiCard label="Qualification rate" value={`${s.qualificationPct}%`} />
              <KpiCard label="Site visits" value={s.siteVisits} />
              <KpiCard label="Conversion" value={`${s.conversionPct}%`} />
            </View>
            <BarChartPdf
              title="Engagement vs qualification"
              height={120}
              data={[
                { label: "Engaged", value: s.engaged },
                { label: "Not engaged", value: s.totalLeads - s.engaged },
                { label: "Qualified", value: s.qualified },
                { label: "Unqualified", value: s.totalLeads - s.qualified },
              ]}
            />
            <Text style={[styles.h3, { marginTop: 6 }]}>Conversion funnel</Text>
            <FunnelStep label="Total leads" value={s.totalLeads} widthPct={100} />
            <FunnelStep label="Engaged" value={s.engaged} widthPct={pct(s.engaged, s.totalLeads)} />
            <FunnelStep label="Qualified" value={s.qualified} widthPct={pct(s.qualified, s.totalLeads)} />
            <FunnelStep label="Site visits" value={s.siteVisits} widthPct={pct(s.siteVisits, s.totalLeads)} />
            <View style={{ marginTop: 12, ...styles.kpiGrid }}>
              <KpiCard label="Credits allocated" value={s.creditsLimit} />
              <KpiCard label="Consumed" value={s.creditsUsed} />
              <KpiCard label="Remaining" value={s.creditsLeft} />
              <KpiCard label="Overbilled" value={s.overbilled} />
            </View>
            <View style={s.overbilled > 0 ? styles.alertWarn : styles.alertOk}>
              <Text style={{ fontSize: 10 }}>
                {s.overbilled > 0
                  ? `Overbilling Alert: ${s.overbilled} leads exceeded allocated credits.`
                  : "Lead usage is within the allocated plan."}
              </Text>
            </View>
            <PageFooter />
          </Page>

          <Page size="A4" style={styles.page}>
            <SectionTitle>Time-Based Lead Analysis</SectionTitle>
            <View style={styles.kpiGrid}>
              <KpiCard label="Office hours (10–7)" value={data.officeHourLeads} />
              <KpiCard label="After hours" value={data.afterOfficeHourLeads} />
              <KpiCard label="After-hours %" value={`${data.afterOfficeHourPct}%`} />
              <KpiCard label="Peak hour" value={data.bestHour} />
            </View>
            <Text style={styles.muted}>
              Morning {data.timeOfDay.morning} · Afternoon {data.timeOfDay.afternoon} · Evening{" "}
              {data.timeOfDay.evening} · Night {data.timeOfDay.night}
            </Text>
            <View style={styles.cardGrey}>
              <BarChartPdf
                title="Hourly distribution"
                height={130}
                data={data.hourDistribution.map((h) => ({ label: h.label, value: h.count }))}
              />
            </View>
            <Text style={[styles.h3, { marginTop: 10 }]}>
              {isWeekly ? "Daily trend (this week)" : "Daily trend (this month)"}
            </Text>
            <Text style={styles.muted}>
              Peak: {data.peakDay ?? "—"} · Lowest: {data.lowDay ?? "—"}
            </Text>
            <View style={styles.cardGrey}>
              <BarChartPdf
                title="Leads per day"
                height={130}
                data={data.dailyTrend.map((d) => ({ label: d.label, value: d.count }))}
              />
            </View>
            <PageFooter />
          </Page>

          <Page size="A4" style={styles.page}>
            <SectionTitle>Response, Handover & Recommendations</SectionTitle>
            {data.followUp.dataAvailable ? (
              <View style={styles.kpiGrid}>
                <KpiCard label="Auto replies" value={data.followUp.automatedReplies} />
                <KpiCard label="Outbound msgs" value={data.followUp.followUpsSent} />
                <KpiCard label="Leads replied" value={data.followUp.leadsReplied} />
                <KpiCard label="Reply rate" value={`${data.followUp.replyRatePct}%`} />
              </View>
            ) : (
              <BodyText>Follow-up message data unavailable for this period.</BodyText>
            )}
            <SimpleTable
              headers={["Handover metric", "Count"]}
              flex={[3, 1]}
              rows={[
                ["Leads assigned to sales", data.handover.assignedToSales],
                ["Hot leads pending follow-up", data.handover.hotPending],
                ["Qualified not yet assigned", data.handover.qualifiedNotContacted],
                ["Site visit pending confirmation", data.handover.siteVisitPending],
              ]}
            />
            <Text style={[styles.h3, { marginTop: 12 }]}>Key insights</Text>
            <InsightList items={data.insights} />
            <Text style={[styles.h3, { marginTop: 10 }]}>Recommended actions</Text>
            <InsightList items={data.recommendations} />
            <View style={{ marginTop: 14, ...styles.card }}>
              <Text style={styles.h3}>Business impact summary</Text>
              <BodyText>
                Vaani captured {s.totalLeads} leads, generated {s.siteVisits} site visits, and saved{" "}
                {data.afterOfficeHourLeads} after-hours opportunities for {data.clientName} in {data.monthLabel}.
                {data.bestSource ? ` Top source: ${data.bestSource}.` : ""}
                {data.topProject ? ` Top project: ${data.topProject}.` : ""}
              </BodyText>
            </View>
            <PageFooter />
          </Page>
        </>
      )}
    </Document>
  );
}
