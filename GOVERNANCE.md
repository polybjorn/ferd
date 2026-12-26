# Governance

Ferd has one maintainer, Bjørn A. Andersen, who decides what goes in. Everyone else takes part through issues and changes on [CodeFloe](https://codefloe.com/polybjorn/ferd) or GitHub.

## Roles

- **Maintainer** (Bjørn A. Andersen): reviews and applies changes, decides on issues, signs and publishes releases, answers vulnerability reports as [SECURITY.md](SECURITY.md) describes, and keeps the docs in step with the code.
- **Contributors**: anyone who opens an issue, or sends a change or a translation. [CONTRIBUTING.md](CONTRIBUTING.md) has what a change needs.
- **Admins**: people who run Ferd on their own server. They decide who gets an account there and when to update. The project has no access to their server or data.

## How decisions are made

A decision on an issue or a pull request is written there, with the reason. A change is accepted when it passes CI and the maintainer applies it to `main`. Anything a user or admin would notice is named in [CHANGELOG.md](CHANGELOG.md). The [roadmap](docs/roadmap.md) says what is planned and what Ferd will not do.

## Access

The maintainer alone can push to the repository, read or change the CI secrets, and use the release key and the Android signing key. The maintainer's accounts on CodeFloe and GitHub use two-factor authentication.

Anyone given more than a contributor's rights later gets them only after the maintainer has reviewed a record of their merged changes, with two-factor authentication on their account. They get the least access the work needs, and the change of rights is recorded in an issue.

## Continuity

With one maintainer, nobody else can publish a release under the same keys. The source is public on two hosts under the GPL, so anyone can fork it and carry on. An installed Ferd keeps working without the project, but gets no new releases. Every user can export their places and routes as a zip file from Settings.
