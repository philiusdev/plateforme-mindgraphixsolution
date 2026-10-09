export function signerDemandeSnapshot(value: {
  secret: string;
  requestId: string;
  timestamp: string;
  nonce: string;
}): string;

export function verifierDemandeSnapshot(value: {
  secret: string;
  requestId: string;
  timestamp: string;
  nonce: string;
  signature: string;
  now?: number;
}): boolean;
