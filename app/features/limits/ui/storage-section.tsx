import { sizeText } from "../../../entities/storage/size";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { ProgressBar } from "../../../shared/ui/progress";
import { Section } from "../../../shared/ui/section";
import { useStorageUse } from "../model/useStorageUse";

/** Storage against its cap, next to the counted limits. */
export function StorageSection() {
  const { use, reload } = useStorageUse();
  return (
    <Section title="Storage" description="Uploads stop when storage is full. Change the number on the Storage page.">
      {use.status === "loading" ? <Skeleton className="h-touch" /> : null}
      {use.status === "error" ? (
        <>
          <Notice tone="error">Could not load storage.</Notice>
          <Button onClick={reload} className="self-start">
            Try again
          </Button>
        </>
      ) : null}
      {use.status === "ready" && use.targets.length === 0 ? <p className="text-fg-muted">No storage is set up.</p> : null}
      {use.status === "ready"
        ? use.targets.map((target) => (
            <div key={target.id} className="flex min-w-0 flex-col gap-2">
              <p className="break-anywhere">
                {sizeText(target.usedBytes)} used of {sizeText(target.softCapBytes)}, estimated by Euno.
              </p>
              <ProgressBar label="Storage used" value={target.softCapBytes > 0 ? Math.min(100, Math.round((target.usedBytes / target.softCapBytes) * 100)) : 100} />
            </div>
          ))
        : null}
    </Section>
  );
}
