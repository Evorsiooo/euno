import type { StorageTargetId } from "./objectStorage";

/** A storage an admin added, as it is kept. The secret key is sealed; only the server can open it. */
export interface AddedStorageTarget {
  readonly id: StorageTargetId;
  readonly name: string;
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucket: string;
  readonly publicBaseUrl: string;
  readonly accessKeyId: string;
  readonly secretSealed: string;
  readonly softCapBytes: number;
  readonly priority: number;
  readonly enabled: boolean;
}

/** What an admin may change later. Left out means unchanged. */
export interface StorageTargetChange {
  readonly name?: string;
  readonly publicBaseUrl?: string;
  readonly softCapBytes?: number;
  readonly priority?: number;
  readonly enabled?: boolean;
  readonly accessKeyId?: string;
  readonly secretSealed?: string;
}

export interface StorageTargetStore {
  /** Oldest first. */
  list(): Promise<readonly AddedStorageTarget[]>;
  add(target: AddedStorageTarget, nowUtcMs: number): Promise<void>;
  /** `false` when there is no such storage. */
  change(id: StorageTargetId, change: StorageTargetChange): Promise<boolean>;
  /** Removes it only while no file or upload is on it. */
  remove(id: StorageTargetId): Promise<"removed" | "in_use" | "not_found">;
}
