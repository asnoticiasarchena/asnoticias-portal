interface BreakingNewsBadgeProps {
  compact?: boolean;
  className?: string;
}

export default function BreakingNewsBadge({ compact = false, className = '' }: BreakingNewsBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-red-600 bg-red-600 font-bold tracking-wide text-white ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      } ${className}`}
    >
      <i className="ri-flashlight-fill text-[0.9em]" />
      Última hora
    </span>
  );
}
