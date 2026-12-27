/** The Appearance page with the designs this version has. A widget, so the feature does not reach into modules. */
import { CLIENT_MODULES } from "../../../modules/client";
import { designsIn } from "../../../modules/registry";
import { AppearanceScreen } from "../../features/look-settings/ui/appearance-screen";

const DESIGNS = designsIn(CLIENT_MODULES);

export function AppearancePage() {
  return <AppearanceScreen designs={DESIGNS} />;
}
