import { BackupsScreen } from "../../features/backups/ui/backups-screen";
import { StorageScreen } from "../../features/storage/ui/storage-screen";

/** Storage, and behind its "Backups" button the backups of the whole station. */
export function StoragePage({ search, onNavigate }: { search: string; onNavigate: (to: string) => void }) {
  if (new URLSearchParams(search).get("view") === "backups") return <BackupsScreen onBack={() => onNavigate("/admin/settings/storage")} />;
  return <StorageScreen onBackups={() => onNavigate("/admin/settings/storage?view=backups")} />;
}
