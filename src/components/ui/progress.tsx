import { cn } from "@/lib/utils";

type ProgressProps = {
  value: number;
  className?: string;
};

export function Progress({ value, className }: ProgressProps) {
  const safe = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));

  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-200", className)}>
      <div
        className="h-full rounded-full bg-slate-900 transition-all"
        style={{ width: `${safe}%` }}
      />
    </div>
  );
}
