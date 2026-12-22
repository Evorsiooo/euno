/** A page whose code is fetched when it is first opened: its title while it comes, and a way on if it cannot. */
import { Component, Suspense, type ReactNode } from "react";
import { Button } from "../shared/ui/button";
import { Skeleton } from "../shared/ui/loading";
import { ErrorState } from "../shared/ui/states";
import { TopBar } from "../shared/ui/top-bar";

type Props = { readonly title: string; readonly children: ReactNode };

export class LaterPage extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    const { title, children } = this.props;
    // A file from before an update is gone from the server: reloading fetches the new page.
    if (this.state.failed) {
      return (
        <>
          <TopBar title={title} />
          <div className="min-w-0 p-4 tablet:p-6">
            <ErrorState title="Could not load this page." action={<Button onClick={() => window.location.reload()}>Reload</Button>}>
              Check your connection.
            </ErrorState>
          </div>
        </>
      );
    }
    return (
      <Suspense
        fallback={
          <>
            <TopBar title={title} />
            <div role="status" aria-label="Loading" className="min-w-0 p-4 tablet:p-6">
              <Skeleton className="h-touch w-full" />
            </div>
          </>
        }
      >
        {children}
      </Suspense>
    );
  }
}
