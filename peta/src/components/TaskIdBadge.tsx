import { resolveTaskCode, type TaskCodeInput } from '../lib/taskCode';

export function TaskIdBadge({
  task,
  showLabel = false,
  className = '',
}: {
  task: TaskCodeInput | null | undefined;
  showLabel?: boolean;
  className?: string;
}) {
  const code = resolveTaskCode(task);
  if (!code) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-[10px] font-bold tracking-tight px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 ring-1 ring-slate-200 select-all ${className}`.trim()}
      title={`Task ID: ${code}`}
    >
      {showLabel ? (
        <>
          <span className="font-sans font-semibold text-slate-500">Task ID:</span>
          <span>{code}</span>
        </>
      ) : (
        code
      )}
    </span>
  );
}
