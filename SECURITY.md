# Security Policy

Only the latest release is supported.

Please report vulnerabilities privately through GitHub's **Report a vulnerability** button on this repository's [Security tab](../../security/advisories/new), not in a public issue. Include the steps to reproduce and the version you tested. You should get a first reply within a week.

GearMaster makes no network requests of its own and reads only the clipboard and the game's `Client.txt` log, so the most relevant reports concern parsing untrusted item text, the Tauri command surface, and the installer.
