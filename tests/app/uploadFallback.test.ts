import { expect, it } from "vitest";
import { UPLOAD_FALLBACK } from "../../app/features/library-upload/model/useUploadQueue";
import { SETTINGS_GROUPS } from "../../platform/settings";

it("the built-in numbers used before the settings are read equal the seeds of the admin groups", () => {
  const { prepare, library } = SETTINGS_GROUPS;
  for (const key of Object.keys(UPLOAD_FALLBACK.prepare) as (keyof typeof UPLOAD_FALLBACK.prepare)[]) {
    expect(UPLOAD_FALLBACK.prepare[key], `prepare.${key}`).toBe(prepare.defaults[key]);
  }
  expect(UPLOAD_FALLBACK.batch).toBe(library.defaults.maxFilesPerRequest);
  expect(UPLOAD_FALLBACK.maxTagLength).toBe(library.defaults.maxTagLength);
  expect(UPLOAD_FALLBACK.importLimits).toEqual({
    maxFileBytes: library.defaults.maxImportFileBytes,
    maxEntries: library.defaults.maxImportEntries,
    maxTracksPerChange: SETTINGS_GROUPS.playlists.defaults.maxTracksPerChange,
    maxNameLength: SETTINGS_GROUPS.playlists.defaults.maxNameLength,
  });
  expect(UPLOAD_FALLBACK.requestSeconds).toBe(library.defaults.uploadRequestSeconds);
  expect(UPLOAD_FALLBACK.stallSeconds).toBe(library.defaults.uploadStallSeconds);
});
