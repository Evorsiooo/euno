import type { UserRole } from "../../../entities/session/roles";
import type { SelectOption } from "../../../shared/ui/select";

export const ROLE_LABEL: Record<UserRole, string> = { listener: "Listener", dj: "DJ", manager: "Music manager", admin: "Admin" };

export const ROLE_OPTIONS: readonly SelectOption[] = (Object.keys(ROLE_LABEL) as UserRole[]).map((role) => ({ value: role, label: ROLE_LABEL[role] }));
