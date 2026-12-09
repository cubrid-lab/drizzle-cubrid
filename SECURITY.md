# Security Policy

## Supported Versions

| Version | Status |
|---------|--------|
| 1.x     | Supported once 1.0.0 is released (not released yet) |
| 0.4.x   | ✅ Supported |
| < 0.4   | ❌ Not supported |

Decided by the maintainer on 2026-12-08. Whether 0.4.x stays supported after
1.0.0 is released has not been decided.

## Reporting a Vulnerability

We take security vulnerabilities seriously. If you discover a security issue in drizzle-cubrid, please report it responsibly by emailing:

**Email:** paikend@gmail.com

**Do not** open a public GitHub issue for security vulnerabilities. Responsible disclosure allows us to address the issue before public disclosure.

### Response Timeline

- **48 hours:** Initial acknowledgment of your report
- **7 days:** Security assessment and initial response with remediation plan
- **Ongoing:** Regular updates on progress until resolution

## What Qualifies as a Security Issue

A security issue is any vulnerability that could:

- Allow unauthorized access to data
- Permit SQL injection or other code execution attacks
- Expose sensitive information (credentials, tokens, private data)
- Compromise confidentiality, integrity, or availability of the system

Examples include:
- SQL injection vulnerabilities in query construction
- ORM-level data leaks or access control bypasses
- Insecure credential handling
- Type system bypasses leading to unsafe queries

## Security Best Practices for Users

When using drizzle-cubrid, follow these security best practices:

- Always use Drizzle's typed query builder to prevent SQL injection
- Keep drizzle-cubrid and drizzle-orm updated to the latest versions
- Use secure connection parameters when connecting to CUBRID databases
- Follow the principle of least privilege for database credentials
- Never hardcode credentials in your application code
- Use environment variables or secure credential management systems

### Logged statements include their values

drizzle-cubrid logs nothing unless you pass `logger` to `drizzle()`. With
`logger: true` (drizzle-orm's `DefaultLogger`, which prints with
`console.log`) or a custom `Logger`, every statement is logged **with its
bound values, unredacted**: a password, token or personal data in a query
reaches the log as it is. There is no redaction option. Where statements can
carry such values, do not use `logger: true` in an environment whose output
is kept or shared; pass a logger that drops or masks `params`. What is and is
not logged is listed in [Logging](docs/NATIVE_API.md#logging).

## Disclosure Policy

Once a security vulnerability is fixed:

1. A security patch will be released
2. The vulnerability will be disclosed in release notes
3. Credit will be given to the reporter (if requested)

We appreciate your responsible disclosure and help in keeping drizzle-cubrid secure.
