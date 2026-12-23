/** True for a Studio or Admin address: the only ones at which staff screens are fetched. */
export const isStaffAddress = (path: string): boolean => /^\/(admin|studio)(\/|$)/.test(path);
