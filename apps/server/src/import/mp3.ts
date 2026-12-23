export const MP3 = { ext: "mp3", mime: "audio/mpeg" };

const high = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const low = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

// ID3 by itself is not audio. Require consecutive complete MPEG Layer III frames,
// accepting variable bitrates, MPEG-1/2/2.5 and optional trailing metadata.
export function isMp3(bytes: Buffer): boolean {
  let at = 0;
  if (bytes.toString("ascii", 0, 3) === "ID3") {
    if (bytes.length < 10 || bytes[3] < 2 || bytes[3] > 4) return false;
    for (const byte of bytes.subarray(6, 10)) {
      if (byte > 127) return false;
      at = at * 128 + byte;
    }
    at += 10 + (bytes[3] === 4 && (bytes[5] & 16) ? 10 : 0);
  }
  let frames = 0, sampleRate = 0;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 255 || (bytes[at + 1] & 0xe6) !== 0xe2) break;
    const version = (bytes[at + 1] >> 3) & 3;
    const header = bytes[at + 2];
    const rate = [44100, 48000, 32000][(header >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const kbps = (version === 3 ? high : low)[header >> 4];
    if (version === 1 || !kbps || !rate || (sampleRate && rate !== sampleRate)) return false;
    sampleRate = rate;
    at += Math.floor((version === 3 ? 144000 : 72000) * kbps / rate) + ((header >> 1) & 1);
    if (at > bytes.length) return false;
    // Players open files with a cut last frame or unknown trailing tags.
    if (++frames === 8) return true;
  }
  return frames >= 2 && (at === bytes.length || bytes.toString("ascii", at, at + 3) === "TAG" ||
    bytes.toString("ascii", at, at + 8) === "APETAGEX" || bytes.subarray(at).every(byte => byte === 0));
}
