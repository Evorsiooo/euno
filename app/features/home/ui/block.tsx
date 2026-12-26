import type { ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Group } from "../../../shared/ui/group";
import { ErrorState } from "../../../shared/ui/states";
import type { Read } from "../model/useVisibleRead";

/** One block of the Home with its own loading and error state, so one failed read does not hide the rest. */
export function Block<T>({ title, action, read, retry, children }: { title: string; action?: ReactNode; read: Read<T>; retry: () => void; children: (value: T) => ReactNode }) {
  return (
    <Group title={title} action={action}>
      {read.status === "loading" ? (
        <div role="status" aria-label={`Loading ${title}`} className="flex flex-col gap-2">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : read.status === "error" ? (
        <ErrorState compact title="Could not load this." action={<Button onClick={retry}>Try again</Button>}>
          Try again.
        </ErrorState>
      ) : (
        children(read.value)
      )}
    </Group>
  );
}
