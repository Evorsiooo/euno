/** What core offers about stored audio files, gathered for `core/index.ts`. */
export {
  AUDIO_CONTENT_TYPES,
  AUDIO_HEAD_BYTES,
  SHA256_HEX,
  audioKindOf,
  isConvertibleAudio,
  audioKindOfContentType,
  audioObjectKey,
  hashOfAudioKey,
  type AudioKind,
} from "./audio";
export { probeAudio, isMp3Frame, hasAudioStructure, type Probe, type ReadAt } from "./probe";
export { id3Length, boxesIn, findBox } from "./boxes";
export { withoutArt } from "./stripArt";
export { baseName, isPlaylistFileName, matchEntries, parsePlaylistFile, playlistNameOf } from "./playlistFile";
export type { AddedFile, ImportMatch, ParsedPlaylist, PlaylistEntry } from "./playlistFile";
export { declaredSeconds } from "./duration";
export { cleanTags, type CleanTags } from "./cleanTags";
export { pickAlbum } from "./catalog";
