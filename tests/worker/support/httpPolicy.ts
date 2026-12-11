import { SETTINGS_GROUPS } from "../../../platform/settings";

/** The seed `http` policy, for tests that build route dependencies by hand. */
export const TEST_HTTP_POLICY = async () => SETTINGS_GROUPS.http.defaults;
