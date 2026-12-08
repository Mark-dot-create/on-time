import { createECDH, createPublicKey, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  encryptPayload,
  isPushEndpoint,
  sendWebPush,
  vapidAuthorization,
} from "./webPush";

const keyPair = createECDH("prime256v1");
keyPair.generateKeys();
const KEYS = {
  publicKey: keyPair.getPublicKey().toString("base64url"),
  privateKey: keyPair.getPrivateKey().toString("base64url"),
  subject: "https://on-time.example",
};

const TARGET = {
  endpoint: "https://web.push.apple.com/some-device",
  p256dh:
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};

describe("encrypting a notification", () => {
  it("matches the worked example in the web push standard (RFC 8291)", () => {
    const body = encryptPayload(
      "When I grow up, I want to be a watermelon",
      TARGET,
      {
        senderKey: Buffer.from(
          "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
          "base64url",
        ),
        salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"),
      },
    );
    expect(body.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("scrambles every message differently", () => {
    const first = encryptPayload("Problem set 7", TARGET);
    const second = encryptPayload("Problem set 7", TARGET);
    expect(first.equals(second)).toBe(false);
    expect(first.toString("latin1")).not.toContain("Problem set 7");
  });
});

describe("proving a notification comes from this app", () => {
  it("signs a token for that push service with the app's key", () => {
    const now = Date.UTC(2026, 10, 6, 12);
    const header = vapidAuthorization(TARGET.endpoint, KEYS, now);
    const [, token, publicKey] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(publicKey).toBe(KEYS.publicKey);

    const [head, claims, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toEqual({
      aud: "https://web.push.apple.com",
      exp: now / 1000 + 3600,
      sub: KEYS.subject,
    });
    const raw = keyPair.getPublicKey();
    const verifyKey = createPublicKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        x: raw.subarray(1, 33).toString("base64url"),
        y: raw.subarray(33).toString("base64url"),
      },
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: verifyKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });
});

describe("sending", () => {
  const answering = (status: number) =>
    vi.fn<typeof fetch>(async () => new Response(null, { status }));

  it("posts the encrypted message with the headers push services need", async () => {
    const fetchFn = answering(201);
    await expect(sendWebPush(TARGET, "Hello", KEYS, fetchFn)).resolves.toBe(
      "sent",
    );
    const [url, init] = fetchFn.mock.calls[0];
    const headers = init!.headers as Record<string, string>;
    expect(url).toBe(TARGET.endpoint);
    expect(init!.method).toBe("POST");
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.Authorization).toMatch(/^vapid t=/);
    expect(Number(headers.TTL)).toBeGreaterThan(0);
  });

  it("says when a browser has stopped listening", async () => {
    await expect(
      sendWebPush(TARGET, "Hello", KEYS, answering(410)),
    ).resolves.toBe("gone");
    await expect(
      sendWebPush(TARGET, "Hello", KEYS, answering(404)),
    ).resolves.toBe("gone");
  });

  it("calls anything else a failure to try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      sendWebPush(TARGET, "Hello", KEYS, answering(503)),
    ).resolves.toBe("failed");
    const unreachable = vi.fn<typeof fetch>(async () => {
      throw new Error("offline");
    });
    await expect(sendWebPush(TARGET, "Hello", KEYS, unreachable)).resolves.toBe(
      "failed",
    );
  });

  it("never posts to a website that isn't a push service", async () => {
    const fetchFn = answering(201);
    await expect(
      sendWebPush(
        { ...TARGET, endpoint: "https://example.com/steal" },
        "Hello",
        KEYS,
        fetchFn,
      ),
    ).resolves.toBe("gone");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("recognizes each browser's push service and nothing else", () => {
    for (const endpoint of [
      "https://web.push.apple.com/abc",
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushEndpoint(endpoint)).toBe(true);
    }
    for (const endpoint of [
      "http://web.push.apple.com/abc",
      "https://push.apple.com.example.com/abc",
      "https://notpush.apple.com/abc",
      "http://localhost:5173/abc",
      "not a url",
    ]) {
      expect(isPushEndpoint(endpoint)).toBe(false);
    }
  });
});
