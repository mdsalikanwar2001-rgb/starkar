// Real Web Crypto API utilities for STARKAR Lock Chat (AES-GCM 256 + PBKDF2)
// NOTE: Provides real client-side symmetric encryption using a user-supplied PIN/passphrase.
// Multi-device zero-knowledge E2EE key exchange requires a dedicated audited keyserver.

function bufToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBuf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function hashLockPin(pin: string, uid: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`starkar-pin-v1:${uid}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bufToBase64(digest);
}

async function deriveConversationKey(pin: string, conversationId: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`starkar-lock-${conversationId}`),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptLockMessage(
  plaintext: string,
  pin: string,
  conversationId: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await deriveConversationKey(pin, conversationId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    ciphertext: bufToBase64(encrypted),
    iv: bufToBase64(iv),
  };
}

export async function decryptLockMessage(
  ciphertext: string,
  iv: string,
  pin: string,
  conversationId: string,
): Promise<string | null> {
  try {
    const key = await deriveConversationKey(pin, conversationId);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBuf(iv) },
      key,
      base64ToBuf(ciphertext),
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    return null;
  }
}
