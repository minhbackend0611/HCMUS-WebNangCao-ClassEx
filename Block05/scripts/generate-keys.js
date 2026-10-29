import { generateKeyPair, exportJWK, exportPKCS8 } from 'jose';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const envPath = path.resolve(process.cwd(), '.env');
const keysDir = path.resolve(process.cwd(), 'keys');

async function main() {
  if (!fs.existsSync(keysDir)) {
    fs.mkdirSync(keysDir, { recursive: true });
  }

  console.log('--- Generating ECDSA P-256 (ES256) Key Pair ---');
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });

  const kid = 'wallet-as-key-' + crypto.randomBytes(4).toString('hex');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = kid;
  publicJwk.alg = 'ES256';
  publicJwk.use = 'sig';

  const privatePkcs8 = await exportPKCS8(privateKey);

  // Save private key & JWKS to keys/ directory
  fs.writeFileSync(path.join(keysDir, 'private.pem'), privatePkcs8, 'utf-8');
  fs.writeFileSync(path.join(keysDir, 'jwks.json'), JSON.stringify({ keys: [publicJwk] }, null, 2), 'utf-8');

  // Generate .env file
  const envContent = `# OAuth2 Taxi - Wallet Configuration
AS_PORT=4000
AS_ISSUER=http://localhost:4000

API_PORT=4001
API_AUDIENCE=wallet-api

TAXI_SERVER_PORT=4002
TAXI_APP_PORT=4003

TAXI_CLIENT_ID=taxi-web
TAXI_CLIENT_SECRET=${crypto.randomBytes(32).toString('base64url')}
TAXI_M2M_CLIENT_SECRET=${crypto.randomBytes(32).toString('base64url')}
TAXI_REDIRECT_URI=http://localhost:4002/cb

KEY_ID=${kid}
AS_PRIVATE_KEY_PATH=keys/private.pem
`;

  fs.writeFileSync(envPath, envContent, 'utf-8');
  console.log(`✅ Generated ES256 keys successfully!`);
  console.log(`   - Key ID (kid): ${kid}`);
  console.log(`   - Public JWK saved to: keys/jwks.json`);
  console.log(`   - Private PEM saved to: keys/private.pem`);
  console.log(`   - Environment written to: .env`);
}

main().catch((err) => {
  console.error('Failed to generate keys:', err);
  process.exit(1);
});
