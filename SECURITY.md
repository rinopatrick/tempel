# Security policy

Please do not open a public issue for a suspected vulnerability in Tempel.
The service exists to protect sensitive one-time secrets, so details should
remain private until they have been assessed and fixed.

## Reporting

Use GitHub Private Vulnerability Reporting for this repository:

1. Open the repository's **Security** tab.
2. Choose **Advisories**.
3. Choose **Report a vulnerability**.

Include the affected commit or deployment, reproduction steps, impact, and
whether plaintext, fragment keys, ciphertext, rate limiting, deployment
configuration, or browser behavior is affected. Do not include a real Secret
value in the report.

The maintainer uses the private advisory thread to coordinate investigation,
fix validation, disclosure timing, and credit.

## Scope notes

Tempel's zero-server-knowledge claim applies to the unmodified deployed
application: the server is designed never to receive plaintext or the fragment
key. A compromised server or supply chain that maliciously changes the served
JavaScript is outside what client-side encryption alone can prevent; reports
about reducing that supply-chain or deployment risk are still welcome.

Operational mistakes that expose plaintext, fragment keys, full secret-bearing
URLs, or deployment credentials are security incidents and should be reported
privately as well.
