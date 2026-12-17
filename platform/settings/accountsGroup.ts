import { defineGroup, int } from "./fields";

/**
 * Accounts and recovery (group 17): what a username and password must look like, and how long a
 * recovery code lives. All are UNVALIDATED starting values. They apply to new accounts and new
 * passwords only; an existing password is never checked against them at sign-in.
 */
export const ACCOUNTS_GROUP = defineGroup(
  "accounts",
  "admin",
  {
    usernameMinLength: int(3, 1, 64),
    usernameMaxLength: int(64, 1, 256),
    passwordMinLength: int(10, 1, 256),
    /** Also the longest password sign-in will hash, so a huge value cannot be used to burn CPU. */
    passwordMaxLength: int(128, 8, 1_024),
    resetCodeLifetimeSeconds: int(3_600, 60, 604_800),
    /** How many accounts one page of the DJs and users table holds. */
    listPageSize: int(50, 1, 500),
  },
  (v) => v.usernameMinLength <= v.usernameMaxLength && v.passwordMinLength <= v.passwordMaxLength,
);
