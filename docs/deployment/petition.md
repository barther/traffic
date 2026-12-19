# Sweetwater petition

Signing stays closed until the Worker has a dedicated D1 database, a secret, a trusted HTTPS origin and a Cloudflare Email Sending binding. The campaign and study still work. No domain, account or real mail is needed to review the flow locally.

## Local test

```sh
npm ci
npm run build
npx wrangler d1 migrations apply PETITION_DB --env local --local
npx wrangler dev --env local --local --ip 127.0.0.1 --port 8787
```

Visit `http://127.0.0.1:8787/petition` and use synthetic information. Copy the local confirmation URL from the terminal into a new tab. Check that only pressing **Confirm my signature** increments the count. Try reloading the original link. The console sink is limited to HTTP loopback in the local environment. Never deploy that environment or share its output. Vite preview alone shows the closed state.

## Prepare for public signing

Only the owner should authorize provisioning and deployment. Check which Wrangler environment actually deploys the site first. Workers Builds currently uses the top-level configuration. The examples below target the named `production` environment and Worker `traffic`. For a top-level deployment, apply the same settings there and omit `--env production` from D1 commands. Keep preview and production data, secrets and senders separate.

1. [Onboard a sending domain](https://developers.cloudflare.com/email-service/get-started/send-emails/) in Cloudflare Email Service. Check the sending DNS records and sender status. Workers Paid is required to email arbitrary residents. Free only reaches verified destinations on the account. Use a domain you control for the campaign URL in email. Inbound routing alone cannot send these links.
2. Create a dedicated database and copy the returned ID. Leave the local binding alone.

```sh
npx wrangler login
npx wrangler whoami
npx wrangler d1 create sweetwater-petition --env production
```

3. Merge the following keys into the active Worker configuration in `wrangler.jsonc`, preserving the existing environment label. Substitute the real database ID, sender and exact origin without a trailing slash. The origin must already serve this Worker.

```jsonc
{
  "d1_databases": [
    {
      "binding": "PETITION_DB",
      "database_name": "sweetwater-petition",
      "database_id": "REPLACE_WITH_D1_ID",
      "migrations_dir": "worker/migrations",
    },
  ],
  "send_email": [{ "name": "PETITION_MAIL", "allowed_sender_addresses": ["confirm@example.org"] }],
  "vars": {
    "ENVIRONMENT": "production",
    "PETITION_FROM_EMAIL": "confirm@example.org",
    "PETITION_ORIGIN": "https://example.org",
  },
  "triggers": { "crons": ["17 6 * * *"] },
}
```

4. Apply the migration. Generate a unique secret in a password manager (at least 32 random bytes, hex encoded) and enter it at the secret prompt. Keep it stable for deduplication. A secret update can publish a new Worker version, so schedule it with the approved release. The native mail binding needs no external API key.

```sh
npx wrangler d1 migrations apply PETITION_DB --remote --env production
npx wrangler secret put PETITION_SECRET --env production
```

5. Test delivery in an isolated preview using the same steps with preview-specific values. Verify the link, sender, junk folder, resend, count and daily cleanup before opening production through the normal release process. Never add test signatures to the public count. Monitor delivery failures and D1/email quotas. To pause signing, remove the sender variable in the next authorized release and leave the cleanup trigger and database in place.

## Privacy and operations

- `GET /api/petition/count` returns only the verified total (private 30-second cache) or `null` when unconfigured. The sign and confirm endpoints require same-origin JSON POSTs. Confirmation links use a URL fragment and an explicit button. Tokens last 48 hours, rotate on resend and are stored only as SHA-256 hashes.
- IP and normalized email keys use keyed hashes. The Worker allows 30 sign attempts and 100 confirmation attempts per IP per hour, and five requests per address per hour, at least 60 seconds apart. A hidden field catches simple bots. Avoid logging bodies, addresses, tokens or provider errors.
- Only update subscribers have an email address stored in D1. Contact only verified subscribers and honor opt-outs by clearing both the address and the flag. The daily job deletes expired pending records, expired rate limits and verified records aged 365 days. Deliver the petition before the first records age out. Restrict access to backups and exports too.
- Only authorized organizers should query D1. For agency delivery use `SELECT first_name, last_name, zip FROM signatures WHERE status='verified' ORDER BY signature_number`. Treat all text as untrusted, preserve ZIPs as text and disable spreadsheet formula evaluation. Never commit exports, share private notes, or combine petition data with research. There is no public signer lookup or export.
