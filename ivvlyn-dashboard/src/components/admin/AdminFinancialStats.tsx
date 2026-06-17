import type { DashboardStat } from "@/lib/mock-data";
import StatCard from "@/components/dashboard/StatCard";

type Props = {
  stats: DashboardStat[];
};

export default function AdminFinancialStats({ stats }: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map((stat) => (
        <StatCard key={stat.label} stat={stat} />
      ))}
    </div>
  );
}
