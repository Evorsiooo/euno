import { ConnectionForms } from "../../../entities/connections/connection-forms";
import type { InstallState } from "../../../entities/install/useInstall";
import { reasonText } from "../../../entities/install/words";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import type { InstallReason } from "../../../../core/install/job";

const LINK = "underline underline-offset-4";

/** GitHub fills in the new-key form from the address, apart from which repository it is for. */
const NEW_KEY = "https://github.com/settings/personal-access-tokens/new?name=Euno+installs&contents=write&pull_requests=write&actions=read&statuses=read&expires_in=366";

function Ready({ ready }: { ready: string | null }) {
  if (ready === null) return null;
  if (ready === "ok") return <Notice tone="info">The key works.</Notice>;
  return <Notice tone="error">{reasonText(ready as InstallReason)}</Notice>;
}

/** How installing from Admin is switched on: nothing to do on a server that builds itself. */
export function InstallSetup({ state, onChanged }: { state: InstallState; onChanged: () => void }) {
  if (state.kind === "server") {
    return (
      <Section title="Installing from Admin">
        <p>This server installs updates and modules by itself. No GitHub account or key is needed.</p>
      </Section>
    );
  }
  if (state.kind === "github") {
    return (
      <Section title="Installing from Admin" description="On. This page installs updates and modules into your station's repository.">
        <Ready ready={state.ready} />
        <ConnectionForms ids={["stationRepository"]} onChanged={onChanged} />
      </Section>
    );
  }
  return (
    <Section title="Installing from Admin" description="Off until you add a key. It lets this page install updates and modules into your station's repository.">
      <ol className="flex min-w-0 list-decimal flex-col gap-2 pl-5 break-anywhere">
        <li>
          <a href={NEW_KEY} target="_blank" rel="noopener noreferrer" className={LINK}>
            Make a key on GitHub
          </a>
          . Under Repository access choose Only select repositories and pick your station's. The rest is filled in: Contents and Pull requests (read and write), Actions and Commit statuses (read).
        </li>
        <li>In your repository, open Settings, Actions, General and allow actions. A check runs only when you install something.</li>
        <li>Save the repository and the key here.</li>
      </ol>
      <ConnectionForms ids={["stationRepository"]} onChanged={onChanged} />
    </Section>
  );
}
