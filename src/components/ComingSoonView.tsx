import type {ReactNode} from 'react';
import {Clock} from 'lucide-react';

interface ComingSoonViewProps {
  title: string;
  stageLabel: string;
  description: string;
  action?: ReactNode;
}

export function ComingSoonView({
  title,
  stageLabel,
  description,
  action,
}: ComingSoonViewProps) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-ink">{title}</h1>
        <p className="mt-1 text-[14px] text-muted">{stageLabel}</p>
      </div>
      <div className="ndf-card p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-plum-soft text-plum">
          <Clock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-[18px] font-bold text-ink">Coming soon</h2>
        <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted">{description}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}
