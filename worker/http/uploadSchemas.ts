import { z } from "zod";
import { SHA256_HEX } from "../../core";

/** The shapes of the two upload requests. The admin's own limits are checked after these outer ones. */
const OUTER_MAX_FILES = 500;
const nullableCue = z.number().int().min(0).nullable();
export const startSchema = z
  .object({
    files: z
      .array(
        z
          .object({
            hash: z.string().regex(SHA256_HEX),
            bytes: z.number().int().min(1),
            kind: z.enum(["mp3", "m4a"]),
          })
          .strict(),
      )
      .min(1)
      .max(OUTER_MAX_FILES),
  })
  .strict();
export const finishSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            uploadId: z.string().regex(/^[0-9a-f-]{36}$/),
            title: z.string().max(5_000),
            artist: z.string().max(5_000),
            album: z.string().max(5_000),
            durationMs: z.number().int(),
            bpm: z.number().nullable(),
            energy: z.number().nullable(),
            camelotKey: z.string().max(8).nullable(),
            beatOffsetMs: z.number().int().nullable(),
            integratedLufs: z.number().nullable(),
            cues: z
              .object({
                startMs: nullableCue,
                introMs: nullableCue,
                outroMs: nullableCue,
                endMs: nullableCue,
              })
              .strict(),
            isJingle: z.boolean(),
            allowLoopMix: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(OUTER_MAX_FILES),
  })
  .strict();
