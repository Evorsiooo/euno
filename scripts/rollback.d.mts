export const INSTALL_DIR: string;
export function paths(root: string): { stage: string; rollback: string; record: string; rolledBack: string };
export function pending(root: string): boolean;
export function restore(root: string): void;
export function confirm(root: string): void;
