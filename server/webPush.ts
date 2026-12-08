import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
} from "node:crypto";

/** Where one browser receives notifications, and its keys for encrypting them. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The app's notification keys (raw, in base64url) and who to contact about them. */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** "gone" means the browser stopped listening, so it shouldn't be tried again. */
export type PushResult = "sent" | "gone" | "failed";

const RECORD_SIZE = 4096;
/** A phone that's off still gets the notification if it comes back within this time. */
const TTL_SECONDS = 6 * 60 * 60;
const TIMEOUT_MS = 10_000;
const TOKEN_LIFETIME_SECONDS = 60 * 60;

/**
 * The push services of Safari, Chrome, Firefox, and Edge. A signed-in person's
 * browser supplies its endpoint, so only these are ever contacted, and the
 * server can't be made to post to other websites.
 */
const PUSH_SERVICE_HOSTS = [
  /(^|\.)push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /(^|\.)google\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      PUSH_SERVICE_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

function hkdf(
  key: Buffer,
  salt: Buffer,
  info: Buffer | string,
  length: number,
): Buffer {
  return Buffer.from(hkdfSync("sha256", key, salt, info, length));
}

/**
 * Encrypts a notification so only that browser can read it, as RFC 8291 lays
 * out. The push service in between only ever sees scrambled bytes. `senderKey`
 * and `salt` are random in real use; tests fix them to check the RFC's example.
 */
export function encryptPayload(
  payload: string,
  target: Pick<PushTarget, "p256dh" | "auth">,
  {
    senderKey,
    salt = randomBytes(16),
  }: { senderKey?: Buffer; salt?: Buffer } = {},
): Buffer {
  const browserKey = Buffer.from(target.p256dh, "base64url");
  const authSecret = Buffer.from(target.auth, "base64url");

  const sender = createECDH("prime256v1");
  if (senderKey) {
    sender.setPrivateKey(senderKey);
  } else {
    sender.generateKeys();
  }
  const senderPublicKey = sender.getPublicKey();

  const inputKey = hkdf(
    sender.computeSecret(browserKey),
    authSecret,
    Buffer.concat([
      Buffer.from("WebPush: info\0"),
      browserKey,
      senderPublicKey,
    ]),
    32,
  );
  const contentKey = hkdf(inputKey, salt, "Content-Encoding: aes128gcm\0", 16);
  const nonce = hkdf(inputKey, salt, "Content-Encoding: nonce\0", 12);

  const cipher = createCipheriv("aes-128-gcm", contentKey, nonce);
  // The 2 marks the last (and here the only) piece of the message.
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(payload, "utf8")),
    cipher.update(Buffer.of(2)),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = senderPublicKey.length;
  return Buffer.concat([header, senderPublicKey, encrypted]);
}

/** Proves to the push service that this message comes from this app (RFC 8292). */
export function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  now = Date.now(),
): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = [
    encode({ typ: "JWT", alg: "ES256" }),
    encode({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + TOKEN_LIFETIME_SECONDS,
      sub: keys.subject,
    }),
  ].join(".");

  const publicKey = Buffer.from(keys.publicKey, "base64url");
  const privateKey = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey,
      x: publicKey.subarray(1, 33).toString("base64url"),
      y: publicKey.subarray(33).toString("base64url"),
    },
  });
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `vapid t=${unsigned}.${signature}, k=${keys.publicKey}`;
}

/** Sends one notification. The endpoint is never logged: it works like an address. */
export async function sendWebPush(
  target: PushTarget,
  payload: string,
  keys: VapidKeys,
  fetchFn: typeof fetch = fetch,
): Promise<PushResult> {
  if (!isPushEndpoint(target.endpoint)) {
    return "gone";
  }
  try {
    const response = await fetchFn(target.endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: vapidAuthorization(target.endpoint, keys),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "high",
      },
      body: new Uint8Array(encryptPayload(payload, target)),
    });
    if (response.status === 404 || response.status === 410) {
      return "gone";
    }
    if (!response.ok) {
      console.error(`Push service answered ${response.status}`);
      return "failed";
    }
    return "sent";
  } catch {
    console.error("Couldn't reach the push service");
    return "failed";
  }
}
