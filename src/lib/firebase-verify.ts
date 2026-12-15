import crypto from "crypto";

const CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

interface CertCache {
  at: number;
  certs: Record<string, string>;
}

let cache: CertCache = { at: 0, certs: {} };

async function getCerts(): Promise<Record<string, string>> {
  if (Date.now() - cache.at < 60 * 60 * 1000 && Object.keys(cache.certs).length > 0) {
    return cache.certs;
  }
  const res = await fetch(CERTS_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("Unable to fetch Google signing certs");
  const certs = (await res.json()) as Record<string, string>;
  cache = { at: Date.now(), certs };
  return certs;
}

function b64urlToBuf(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export interface FirebaseTokenInfo {
  uid: string;
  email?: string;
}

/**
 * Verifies a Firebase ID token without firebase-admin.
 * Checks RS256 signature against Google's published certs, plus iss/aud/exp/sub.
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<FirebaseTokenInfo> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed token");

  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(b64urlToBuf(headerB64).toString("utf8")) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported token algorithm");
  }

  const certs = await getCerts();
  const cert = certs[header.kid];
  if (!cert) throw new Error("Unknown signing key");

  const verified = crypto
    .createVerify("RSA-SHA256")
    .update(`${headerB64}.${payloadB64}`)
    .verify(cert, b64urlToBuf(sigB64));

  if (!verified) throw new Error("Invalid token signature");

  const payload = JSON.parse(b64urlToBuf(payloadB64).toString("utf8")) as {
    aud?: string;
    iss?: string;
    exp?: number;
    sub?: string;
    email?: string;
  };

  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now) throw new Error("Token expired");
  if (payload.aud !== projectId) throw new Error("Wrong token audience");
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Wrong token issuer");
  }
  if (!payload.sub) throw new Error("Token has no subject");

  return { uid: payload.sub, email: payload.email };
}
