const SIGNATURES = new Map([
  [".jpg", (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff],
  [".jpeg", (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff],
  [".png", (bytes) => bytes.length >= 8 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  [".gif", (bytes) => bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(Buffer.from(bytes.subarray(0, 6)).toString("ascii"))],
  [".webp", (bytes) => bytes.length >= 12 && Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP"],
  [".ico", (bytes) => bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0],
  [".woff", (bytes) => bytes.length >= 4 && Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "wOFF"],
  [".woff2", (bytes) => bytes.length >= 4 && Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "wOF2"],
]);

export function estExtensionMediaStatique(path) {
  if (typeof path !== "string" || !path.startsWith("public/")) return false;
  return SIGNATURES.has(path.slice(path.lastIndexOf(".")).toLowerCase());
}

export function estMediaStatiqueBinaire(path, bytes) {
  if (!estExtensionMediaStatique(path) || !(bytes instanceof Uint8Array)) return false;
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase();
  return SIGNATURES.get(extension)?.(bytes) === true;
}
