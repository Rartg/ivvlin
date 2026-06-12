"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { adminPipelineBucketHref } from "@/lib/dashboard/admin-tenant-links";
import {
  PIPELINE_BUCKET_HREF,
  PIPELINE_BUCKET_STYLE,
  stageLabelToBucket,
  type PipelineBucket,
} from "@/lib/dashboard/pipeline-buckets";
import { cn } from "@/lib/utils";

type Stage = {
  stage: string;
  count: number;
  isActive: boolean;
};

type Props = {
  pipeline: Stage[];
  conversionRate?: number;
  conversionTrend?: string;
  delay?: number;
  adminClientId?: string | null;
};

export default function LeadPipeline({
  pipeline,
  conversionRate = 0,
  conversionTrend = "Last 30 days",
  delay = 0,
  adminClientId,
}: Props) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut", delay }}
      className="overflow-hidden rounded-xl border border-[#1A1A1A] bg-[#0D0D0D] p-4 sm:p-7"
    >
      <div className="flex items-center justify-between">
        <p className="text-[13px] text-white">Lead Pipeline</p>
        <p className="text-[11px] text-[#555]">Last 30 days</p>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 sm:mt-5 sm:grid-cols-6">
        {pipeline.map((item, index) => {
          const bucket = stageLabelToBucket(item.stage) ?? ("new" as PipelineBucket);
          const style = PIPELINE_BUCKET_STYLE[bucket];
          const href = adminClientId
            ? adminPipelineBucketHref(adminClientId, bucket)
            : PIPELINE_BUCKET_HREF[bucket];
          const disabled = item.count === 0;

          const boxClassName = cn(
            "flex h-[72px] w-full items-center justify-center rounded-lg border border-[#1A1A1A] bg-[#1A1A1A] px-2 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-all duration-200 sm:h-[88px]",
            !disabled && style.bg,
            !disabled && style.hoverBorder,
            item.isActive && !disabled && "border-[#FF6B35]/40",
          );

          const countEl = (
            <p
              className={cn(
                "text-center text-[28px] leading-none font-light transition-colors duration-200 sm:text-[40px]",
                item.isActive && !disabled ? "text-[#FF6B35]" : "text-white",
                !disabled && style.text,
              )}
            >
              {item.count}
            </p>
          );

          return (
            <div key={item.stage} className="flex flex-col items-stretch gap-2">
              {disabled ? (
                <div
                  className={cn(
                    "block w-full rounded-lg opacity-45",
                    boxClassName,
                  )}
                >
                  {countEl}
                </div>
              ) : (
                <Link
                  href={href}
                  prefetch
                  className={cn(
                    "group relative z-10 block w-full rounded-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50",
                    style.glow,
                  )}
                >
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.8, ease: "easeOut", delay: delay + 0.15 + index * 0.04 }}
                    className={boxClassName}
                  >
                    {countEl}
                  </motion.div>
                </Link>
              )}
              <p className="text-center text-[11px] text-[#555]">{item.stage}</p>
            </div>
          );
        })}
      </div>

      <div className="mt-6 border-t border-[#1A1A1A] pt-4">
        <p className="text-[11px] text-[#555]">Visit conversion rate</p>
        <div className="mt-1 flex items-end gap-3">
          <p className="text-[20px] font-light text-white">{conversionRate.toFixed(2)}%</p>
          <p className="text-[11px] text-[#10B981]">{conversionTrend}</p>
        </div>
      </div>
    </motion.section>
  );
}
