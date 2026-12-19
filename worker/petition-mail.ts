import type { Env } from './types.ts';

export function delivery(env: Env, url: URL) {
  // Never build emailed links from an arbitrary Host header. The console sink is
  // available only to the named local environment on a loopback development URL.
  if (env.ENVIRONMENT === 'local' && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) {
    return {
      secret: 'local-development-only',
      async send(_to: string, token: string) {
        console.log('Local test only: ' + url.origin + '/petition#confirm=' + token);
      },
    };
  }
  const { PETITION_MAIL: mail, PETITION_FROM_EMAIL: from, PETITION_SECRET: secret, PETITION_ORIGIN: origin } = env;
  if (!mail || !from || !secret || secret.length < 32 || origin !== url.origin || url.protocol !== 'https:')
    return null;
  return {
    secret,
    async send(to: string, token: string, updates: boolean) {
      await mail.send({
        from,
        to,
        subject: 'Confirm your signature for Sweetwater Road',
        text: [
          'Someone used this address to sign the Temple’s Turn petition for a coordinated engineering evaluation in Lithia Springs.',
          'Only continue if you signed it yourself. Your name and ZIP code will go to GDOT, Douglas County and Norfolk Southern.',
          updates ? 'You also requested occasional project updates.' : 'You did not request project updates.',
          'Open this link within 48 hours and choose “Confirm my signature”.',
          origin + '/petition#confirm=' + token,
          'If you did not make this request, ignore this email. Nothing will be counted.',
        ].join('\n\n'),
      });
    },
  };
}
