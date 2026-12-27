import { sizeText } from "../../../entities/storage/size";
import { Button } from "../../../shared/ui/button";
import { LoadingRows } from "../../../shared/ui/loading";
import { ProgressBar } from "../../../shared/ui/progress";
import { Section } from "../../../shared/ui/section";
import { useStorageUse } from "../model/useStorageUse";
import { ErrorState, EmptyState } from "../../../shared/ui/states";

/** Storage against its cap, next to the counted limits. */
export function StorageSection() {
  const { use, reload } = useStorageUse();
  return (
    <Section title="Storage" description="Uploads stop when storage is full. Change the number on the Storage page.">
      {use.status === "loading" ? <LoadingRows label="Loading storage" rows={1} /> : null}
      {use.status === "error" ? (
        <ErrorState compact title="Could not load storage." action={<Button onClick={reload}>Try again</Button>} />
      ) : null}
      {use.status === "ready" && use.targets.length === 0 ? <EmptyState compact title="No storage is set up." /> : null}
      {use.status === "ready"
        ? use.targets.map((target) => (
            <div key={target.id} className="flex min-w-0 flex-col gap-2">
              <p className="break-anywhere">
                <span className="font-semibold">{target.name ?? "This server"}:</span> {sizeText(target.usedBytes)} used of {sizeText(target.softCapBytes)}, estimated by Euno.
              </p>
              <ProgressBar label={`${target.name ?? "This server"} space used`} value={target.softCapBytes > 0 ? Math.min(100, Math.round((target.usedBytes / target.softCapBytes) * 100)) : 100} />
            </div>
          ))
        : null}
    </Section>
  );
}
