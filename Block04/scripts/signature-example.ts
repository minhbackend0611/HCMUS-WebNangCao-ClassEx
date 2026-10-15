import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { setup } from './runtime.js';
import { signRequest, verifyRequest, canonical, type SigningState } from '../src/signing.js';
import { sha } from '../src/common.js';
export async function signatureExamples() {
  const keys = await setup();
  const body = Buffer.from(JSON.stringify({ sku: 'A1', quantity: 2 }));
  const examples = [];
  for (const kid of ['hmac-1', 's2s-k1', 's2s-k2']) {
    const hmac = kid === 'hmac-1';
    const signer: SigningState = hmac
      ? { algorithm: 'hmac-sha256', kid, secret: keys.hmac, trusted: [kid] }
      : { algorithm: 'ed25519', kid, privateKeys: keys.privateKeys, trusted: [kid] };
    const verifier: SigningState = hmac
      ? signer
      : { algorithm: 'ed25519', kid, publicKeys: keys.publicKeys, trusted: [kid] };
    const envelope = signRequest(signer, body);
    const valid = verifyRequest(verifier, envelope, body) === null;
    const wrongVerifier = hmac
      ? { ...verifier, secret: randomBytes(32).toString('base64url') }
      : { ...verifier, publicKeys: { [kid]: keys.jwtPublic } };
    const wrongKeyRejected = verifyRequest(wrongVerifier, envelope, body) === 'bad_signature';
    const changedBodyRejected =
      verifyRequest(verifier, envelope, Buffer.from(JSON.stringify({ sku: 'A1', quantity: 3 }))) ===
      'bad_signature';
    assert.ok(valid && wrongKeyRejected && changedBodyRejected);
    examples.push({
      algorithm: signer.algorithm,
      kid,
      method: 'POST',
      path: '/inventory/reservations',
      rawBody: body.toString(),
      bodyHash: sha(body),
      canonical: canonical(envelope, body),
      timestamp: envelope.timestamp,
      nonce: envelope.nonce,
      signature: envelope.signature,
      signatureEncoding: 'base64url',
      valid,
      wrongKeyRejected,
      changedBodyRejected,
      keySource: '.local/lab.json → lab-generated keys; no key value is exported',
      scope: 'Cryptographic example only; no HTTP call or nonce database reservation is performed',
    });
  }
  return examples;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  console.log(JSON.stringify(await signatureExamples(), null, 2));
