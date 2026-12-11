import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const requestProofHeader = 'x-local-mcp-request-proof';
export const responseProofHeader = 'x-local-mcp-response-proof';
const validityMs = 60000;

function signature(key, ...fields) {
  return createHmac('sha256', key).update(JSON.stringify(fields)).digest('hex');
}

export function requestProof(key, method, path, body = '') {
  const timestamp = Date.now();
  const nonce = randomBytes(16).toString('hex');
  return `${timestamp}.${nonce}.${signature(key, 'request', timestamp, nonce, method, path, body)}`;
}

export function responseProof(key, proof) {
  return signature(key, 'response', proof);
}

export function matchesProof(provided, expected) {
  return typeof provided === 'string' && /^[a-f0-9]{64}$/.test(provided)
    && timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'));
}

export function createControlVerifier(key) {
  const used = new Map();
  return (proof, method, path, body) => {
    const match = typeof proof === 'string' && /^(\d{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(proof);
    if (!match) return null;
    const [, timestamp, nonce, received] = match;
    const now = Date.now();
    const sent = Number(timestamp);
    if (Math.abs(now - sent) > validityMs || !matchesProof(received, signature(key, 'request', sent, nonce, method, path, body))) return null;
    for (const [seenNonce, expiry] of used) {
      if (expiry < now) used.delete(seenNonce);
    }
    if (used.has(nonce)) return null;
    used.set(nonce, sent + validityMs);
    return responseProof(key, proof);
  };
}
