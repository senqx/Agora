# Security in Agora

## Report a vulnerability

[Send a private report to the maintainers](https://github.com/senqx/Agora/security/advisories/new). Please keep exploit details, private projects and credentials out of public issues and pull requests.

Include the affected revision, the smallest steps that reproduce the issue in a disposable workspace, the expected boundary and what crossed it. Use synthetic data. If a real credential has been exposed, revoke or rotate it at its source.

Examples worth reporting include a website issuing commands to the local service, an agent reading files outside its allowed workspace, or generated code escaping browser checks.

## Trust boundaries

- **Local service.** Run Agora in a writable directory on a trusted, single-user machine. Keep it on loopback. The workspace identifier helps route commands to the correct instance. It does not authenticate users.
- **Models and plugins.** A provider may receive prompts, source files and review evidence. A communication plugin may forward messages. Review the destination and handling of that data before connecting either. Only run adapters you trust.
- **Browser checks.** Each test case runs in a sandboxed frame with no network access. The test harness shares that frame with the generated page, so it keeps private copies of the browser functions it uses and never exposes the steps or expected values to page code. Report any page that can read them or forge a result.
- **Generated files.** Inspect source before opening an artifact. Review and browser checks can miss dangerous behavior. Use an isolated environment for unfamiliar code.
- **Local records.** The journal can contain private ballots, model responses and operator messages. Store backups privately. When reporting problems, share a small sanitized reproduction.

See [provider authentication](docs/operator-guide.md#authentication), [storage and recovery](docs/operator-guide.md#storage-and-operational-recovery) and [communication plugins](docs/operator-guide.md#communication-plugins).
