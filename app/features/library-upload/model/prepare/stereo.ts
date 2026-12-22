/**
 * At most two channels, the browser's own way: surround is mixed down, so the centre channel is kept; for layouts it has
 * no mix for, only the first two channels remain.
 */
export async function toStereo(source: AudioBuffer): Promise<AudioBuffer> {
  if (source.numberOfChannels <= 2) return source;
  const mix = new OfflineAudioContext(2, source.length, source.sampleRate);
  const player = mix.createBufferSource();
  player.buffer = source;
  player.connect(mix.destination);
  player.start();
  return mix.startRendering();
}
